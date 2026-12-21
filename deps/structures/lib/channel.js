'use strict';

const {
  AsyncIteratorPrototype,
  ObjectDefineProperty,
  ObjectSetPrototypeOf,
  PromiseReject,
  PromiseResolve,
  PromiseWithResolvers,
  SymbolAsyncIterator,
  SymbolToStringTag,
} = require('./internal/primordials');

const {
  codes: {
    ERR_INVALID_STATE,
  },
} = require('./internal/errors');
const {
  validateAbortSignal,
  validateInteger,
  validateObject,
} = require('./internal/validators');
const {
  addAbortAlgorithm,
  customInspectSymbol,
  getAbortReason,
  isAborted,
  kEmptyObject,
  removeAbortAlgorithm,
} = require('./internal/util');
const {
  kMaxPowerOfTwo,
  setToStringTag,
} = require('./internal/structures');
const { RingBuffer } = require('./internal/queue');

const kOpen = 0;
const kClosed = 1;
const kDestroyed = 2;

// Returned by send() whenever the value is taken without waiting. A settled
// promise can't be observed to change, so all callers can share it.
const kResolved = PromiseResolve();

function validateCapacity(options) {
  validateObject(options, 'options');
  const { capacity = 0 } = options;
  if (capacity !== Infinity) {
    validateInteger(capacity, 'options.capacity', 0, kMaxPowerOfTwo);
  }
  return capacity;
}

function getSignal(options) {
  if (options === undefined) return undefined;
  validateObject(options, 'options');
  const { signal } = options;
  if (signal !== undefined) validateAbortSignal(signal, 'options.signal');
  return signal;
}

// A queue is compacted only when it holds more aborted waiters than this, so
// that small queues are never copied.
const kMinCompaction = 16;

// A send() or receive() that is waiting. For a sender, value is the value to
// send. The abort algorithm, if any, is removed as soon as the waiter is
// settled, so it can't run after the waiter has left its queue.
class Waiter {
  constructor(value, signal) {
    const { promise, resolve, reject } = PromiseWithResolvers();
    this.promise = promise;
    this.resolve = resolve;
    this.reject = reject;
    this.value = value;
    this.signal = signal;
    this.onAbort = undefined;
    // Whether the waiter was aborted. See WaiterQueue.
    this.cancelled = false;
  }
}

// The waiters of a channel, first come first served. A waiter that is
// aborted while others are ahead of it is marked and left in place, as
// removing it from the middle would take O(n) time, and is skipped when it
// reaches the front. When most of the queue is aborted waiters, it is
// compacted, so that they don't pile up while nothing is taken from it.
class WaiterQueue {
  #ring = new RingBuffer();
  #cancelled = 0;

  // The number of waiters that were not aborted.
  get length() {
    return this.#ring.length - this.#cancelled;
  }

  push(waiter) {
    this.#ring.push(waiter);
  }

  // Removes and returns the first waiter that was not aborted. Must only be
  // called when length > 0.
  shift() {
    const ring = this.#ring;
    let waiter = ring.shift();
    while (waiter.cancelled) {
      this.#cancelled--;
      waiter = ring.shift();
    }
    return waiter;
  }

  cancel(waiter) {
    waiter.cancelled = true;
    const ring = this.#ring;
    if (ring.get(0) === waiter) {
      ring.shift();
      return;
    }
    const cancelled = ++this.#cancelled;
    if (cancelled > kMinCompaction && cancelled * 2 > ring.length) {
      const live = new RingBuffer();
      while (ring.length > 0) {
        const item = ring.shift();
        if (!item.cancelled) live.push(item);
      }
      this.#ring = live;
      this.#cancelled = 0;
    }
  }
}

function resolveWaiter(waiter, result) {
  if (waiter.onAbort !== undefined) {
    removeAbortAlgorithm(waiter.signal, waiter.onAbort);
  }
  waiter.value = undefined;
  waiter.resolve(result);
}

function rejectWaiter(waiter, error) {
  if (waiter.onAbort !== undefined) {
    removeAbortAlgorithm(waiter.signal, waiter.onAbort);
  }
  waiter.value = undefined;
  waiter.reject(error);
}

function enqueueWaiter(queue, waiter) {
  queue.push(waiter);
  const signal = waiter.signal;
  if (signal !== undefined) {
    waiter.onAbort = () => {
      // The waiter is still in its queue, since settling it removes this
      // algorithm.
      queue.cancel(waiter);
      waiter.onAbort = undefined;
      waiter.value = undefined;
      waiter.reject(getAbortReason(signal));
    };
    addAbortAlgorithm(signal, waiter.onAbort);
  }
  return waiter.promise;
}

function closedError() {
  return new ERR_INVALID_STATE('The channel is closed');
}

// Receives from a channel, without going through the public (and
// user-replaceable) receive() method. Set in the static block of Channel.
let receive;

class ChannelIterator {
  #channel;

  constructor(channel) {
    this.#channel = channel;
  }

  next() {
    if (this.#channel === undefined) {
      return PromiseResolve({ value: undefined, done: true });
    }
    return receive(this.#channel);
  }

  return(value) {
    this.#channel = undefined;
    return PromiseResolve({ value, done: true });
  }
}

ObjectSetPrototypeOf(ChannelIterator.prototype, AsyncIteratorPrototype);
ObjectDefineProperty(ChannelIterator.prototype, SymbolToStringTag, {
  __proto__: null,
  value: 'Channel Iterator',
  configurable: true,
  enumerable: false,
  writable: false,
});

/**
 * An asynchronous FIFO queue with backpressure between producers and
 * consumers. Each value is received once.
 */
class Channel {
  // Values that have been sent but not yet received. While receivers are
  // waiting, it is empty. While senders are waiting, it holds capacity items.
  #buffer = new RingBuffer();
  #senders = new WaiterQueue();
  #receivers = new WaiterQueue();
  #capacity = 0;
  #state = kOpen;
  #error = undefined;
  // The value taken by #take().
  #taken = undefined;

  /**
   * @param {{ capacity?: number }} [options]
   */
  constructor(options = kEmptyObject) {
    this.#capacity = validateCapacity(options);
  }

  /**
   * The number of values that can be buffered before send() waits for a
   * receiver. 0 means that every send() waits for a receiver.
   * @type {number}
   */
  get capacity() {
    return this.#capacity;
  }

  /**
   * The number of buffered values.
   * @type {number}
   */
  get size() {
    return this.#buffer.length;
  }

  /**
   * Whether close() or destroy() has been called.
   * @type {boolean}
   */
  get closed() {
    return this.#state !== kOpen;
  }

  #sendError() {
    if (this.#state === kDestroyed && this.#error !== undefined) {
      return this.#error;
    }
    return closedError();
  }

  // Moves the value of the first waiting sender into the buffer, after a
  // value has been taken out of it.
  #refill() {
    if (this.#senders.length > 0) {
      const sender = this.#senders.shift();
      this.#buffer.push(sender.value);
      resolveWaiter(sender, undefined);
    }
  }

  // Returns whether a value was taken without waiting, in which case it is in
  // #taken. This lets receive() and tryReceive() share the logic without
  // allocating.
  #take() {
    const buffer = this.#buffer;
    if (buffer.length > 0) {
      this.#taken = buffer.shift();
      this.#refill();
      return true;
    }
    if (this.#senders.length > 0) {
      const sender = this.#senders.shift();
      this.#taken = sender.value;
      resolveWaiter(sender, undefined);
      return true;
    }
    return false;
  }

  #takeValue() {
    const value = this.#taken;
    this.#taken = undefined;
    return value;
  }

  /**
   * Sends a value. If a receiver is waiting, the value is handed to it.
   * Otherwise, if the buffer has room, the value is buffered. Otherwise the
   * returned promise waits until a receiver makes room.
   * @param {any} value
   * @param {{ signal?: AbortSignal }} [options]
   * @returns {Promise<void>} Fulfills when the value is buffered or received.
   *   Rejects if the channel is closed before then.
   */
  send(value, options) {
    const signal = getSignal(options);
    if (signal !== undefined && isAborted(signal)) {
      return PromiseReject(getAbortReason(signal));
    }
    if (this.#state !== kOpen) return PromiseReject(this.#sendError());
    if (this.#receivers.length > 0) {
      resolveWaiter(this.#receivers.shift(), { value, done: false });
      return kResolved;
    }
    if (this.#buffer.length < this.#capacity) {
      this.#buffer.push(value);
      return kResolved;
    }
    return enqueueWaiter(this.#senders, new Waiter(value, signal));
  }

  /**
   * Sends a value if that can be done without waiting.
   * @param {any} value
   * @returns {boolean} Whether the value was sent.
   */
  trySend(value) {
    if (this.#state !== kOpen) throw this.#sendError();
    if (this.#receivers.length > 0) {
      resolveWaiter(this.#receivers.shift(), { value, done: false });
      return true;
    }
    if (this.#buffer.length < this.#capacity) {
      this.#buffer.push(value);
      return true;
    }
    return false;
  }

  /**
   * Receives the next value, waiting for a sender if there is none.
   * @param {{ signal?: AbortSignal }} [options]
   * @returns {Promise<{ value: any, done: boolean }>} `done` is true once
   *   the channel is closed and every buffered value has been received.
   */
  receive(options) {
    return this.#receive(getSignal(options));
  }

  #receive(signal) {
    if (signal !== undefined && isAborted(signal)) {
      return PromiseReject(getAbortReason(signal));
    }
    if (this.#take()) {
      return PromiseResolve({ value: this.#takeValue(), done: false });
    }
    if (this.#state !== kOpen) {
      if (this.#error !== undefined) return PromiseReject(this.#error);
      return PromiseResolve({ value: undefined, done: true });
    }
    return enqueueWaiter(this.#receivers, new Waiter(undefined, signal));
  }

  /**
   * Receives the next value if that can be done without waiting.
   * @returns {{ value: any, done: boolean } | null} null when the channel is
   *   open but no value is available.
   */
  tryReceive() {
    if (this.#take()) return { value: this.#takeValue(), done: false };
    if (this.#state !== kOpen) {
      if (this.#error !== undefined) throw this.#error;
      return { value: undefined, done: true };
    }
    return null;
  }

  /**
   * Closes the channel. Buffered values can still be received, after which
   * receivers get `done: true`. Waiting and later senders are rejected.
   */
  close() {
    if (this.#state !== kOpen) return;
    this.#state = kClosed;
    const senders = this.#senders;
    while (senders.length > 0) rejectWaiter(senders.shift(), closedError());
    // Receivers only wait while the buffer is empty.
    const receivers = this.#receivers;
    while (receivers.length > 0) {
      resolveWaiter(receivers.shift(), { value: undefined, done: true });
    }
  }

  /**
   * Closes the channel and discards the buffered values. With an error,
   * waiting and later senders and receivers are rejected with it. Without
   * one, receivers get `done: true` and senders are rejected.
   * @param {any} [error]
   */
  destroy(error) {
    if (this.#state === kDestroyed) return;
    this.#state = kDestroyed;
    this.#error = error;
    this.#buffer.clear();
    const senders = this.#senders;
    while (senders.length > 0) {
      rejectWaiter(senders.shift(), this.#sendError());
    }
    const receivers = this.#receivers;
    while (receivers.length > 0) {
      if (error === undefined) {
        resolveWaiter(receivers.shift(), { value: undefined, done: true });
      } else {
        rejectWaiter(receivers.shift(), error);
      }
    }
  }

  /**
   * Returns an async iterator that receives values until the channel is
   * closed. Stopping the iteration early does not close the channel.
   * @returns {AsyncIterator<any>}
   */
  [SymbolAsyncIterator]() {
    return new ChannelIterator(this);
  }

  [customInspectSymbol](depth, options, inspect) {
    if (depth < 0) return options.stylize('[Channel]', 'special');
    const state = {
      size: this.#buffer.length,
      capacity: this.#capacity,
      closed: this.#state !== kOpen,
    };
    return `Channel ${inspect(state, options)}`;
  }

  static {
    receive = (channel) => channel.#receive(undefined);
  }
}

setToStringTag(Channel, 'Channel');

module.exports = {
  Channel,
};
