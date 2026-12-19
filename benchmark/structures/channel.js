'use strict';

// Passes n values from one producer to one consumer through a queue that
// holds at most `capacity` values, and measures values per second.
//
// Channel uses `await channel.send()` and `for await`. Channel-try first
// tries trySend() and tryReceive(), and only awaits when they can't proceed,
// which saves a turn of the microtask queue per value. naive is the queue
// people usually write: an array of values plus arrays of waiting resolvers
// for each side, with a new promise for every send() and receive().
// Readable is a stream in objectMode with highWaterMark set to capacity, fed
// with push() and drained with `for await`.

const common = require('../common.js');
const assert = require('node:assert');
const { Readable } = require('node:stream');

const bench = common.createBenchmark(main, {
  impl: ['Channel', 'Channel-try', 'naive', 'Readable'],
  capacity: [1, 16, 1024],
  n: [1e6],
}, {
  flags: ['--experimental-structures', '--no-warnings'],
});

class NaiveChannel {
  constructor(capacity) {
    this.capacity = capacity;
    this.buffer = [];
    this.senders = [];
    this.receivers = [];
    this.closed = false;
  }

  send(value) {
    if (this.receivers.length > 0) {
      this.receivers.shift()({ value, done: false });
      return Promise.resolve();
    }
    if (this.buffer.length < this.capacity) {
      this.buffer.push(value);
      return Promise.resolve();
    }
    return new Promise((resolve) => this.senders.push({ value, resolve }));
  }

  receive() {
    if (this.buffer.length > 0) {
      const value = this.buffer.shift();
      if (this.senders.length > 0) {
        const sender = this.senders.shift();
        this.buffer.push(sender.value);
        sender.resolve();
      }
      return Promise.resolve({ value, done: false });
    }
    if (this.closed) return Promise.resolve({ value: undefined, done: true });
    return new Promise((resolve) => this.receivers.push(resolve));
  }

  close() {
    this.closed = true;
    for (const resolve of this.receivers) {
      resolve({ value: undefined, done: true });
    }
    this.receivers = [];
  }

  [Symbol.asyncIterator]() {
    return { next: () => this.receive() };
  }
}

async function produce(channel, n) {
  for (let i = 0; i < n; i++) await channel.send(i);
  channel.close();
}

async function consume(iterable) {
  let sum = 0;
  for await (const value of iterable) sum += value;
  return sum;
}

async function produceTry(channel, n) {
  for (let i = 0; i < n; i++) {
    if (!channel.trySend(i)) await channel.send(i);
  }
  channel.close();
}

async function consumeTry(channel) {
  let sum = 0;
  for (;;) {
    const result = channel.tryReceive() ?? await channel.receive();
    if (result.done) return sum;
    sum += result.value;
  }
}

function readable(capacity, n) {
  let i = 0;
  return new Readable({
    objectMode: true,
    highWaterMark: capacity,
    read() {
      // Push until the buffer is full, like a producer that waits for room.
      while (i < n) {
        if (!this.push(i++)) return;
      }
      this.push(null);
    },
  });
}

async function main({ impl, capacity, n }) {
  let sum;
  if (impl === 'Readable') {
    const stream = readable(capacity, n);
    bench.start();
    sum = await consume(stream);
  } else {
    let channel;
    if (impl === 'naive') {
      channel = new NaiveChannel(capacity);
    } else {
      const { Channel } = require('node:structures/channel');
      channel = new Channel({ capacity });
    }
    bench.start();
    const results = impl === 'Channel-try' ?
      await Promise.all([produceTry(channel, n), consumeTry(channel)]) :
      await Promise.all([produce(channel, n), consume(channel)]);
    sum = results[1];
  }
  bench.end(n);
  assert.strictEqual(sum, (n * (n - 1)) / 2);
}
