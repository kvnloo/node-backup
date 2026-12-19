// Flags: --experimental-structures
'use strict';

const common = require('../common');
const assert = require('node:assert');
const { inspect } = require('node:util');

common.expectWarning(
  'ExperimentalWarning',
  'node:structures/channel is an experimental feature and might change at ' +
  'any time');

const { Channel } = require('node:structures/channel');

assert.throws(() => require('structures/channel'),
              { code: 'MODULE_NOT_FOUND' });

const done = { value: undefined, done: true };

async function main() {
  {
    // Defaults and properties.
    const ch = new Channel();
    assert.strictEqual(ch.capacity, 0);
    assert.strictEqual(ch.size, 0);
    assert.strictEqual(ch.closed, false);
    assert.strictEqual(Object.prototype.toString.call(ch), '[object Channel]');
    assert.strictEqual(new Channel({ capacity: Infinity }).capacity, Infinity);
  }

  {
    // Option validation.
    assert.throws(() => new Channel(null), { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => new Channel({ capacity: -1 }),
                  { code: 'ERR_OUT_OF_RANGE' });
    assert.throws(() => new Channel({ capacity: 1.5 }),
                  { code: 'ERR_OUT_OF_RANGE' });
    assert.throws(() => new Channel({ capacity: 2 ** 30 + 1 }),
                  { code: 'ERR_OUT_OF_RANGE' });
    assert.throws(() => new Channel({ capacity: '1' }),
                  { code: 'ERR_INVALID_ARG_TYPE' });
    const ch = new Channel({ capacity: 1 });
    assert.throws(() => ch.send(1, null), { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => ch.send(1, { signal: {} }),
                  { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => ch.receive(1), { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => ch.receive({ signal: 1 }),
                  { code: 'ERR_INVALID_ARG_TYPE' });
  }

  {
    // A buffered channel: sends resolve at once until the buffer is full.
    const ch = new Channel({ capacity: 2 });
    const order = [];
    const p1 = ch.send('a').then(() => order.push('a'));
    const p2 = ch.send('b').then(() => order.push('b'));
    let p3resolved = false;
    const p3 = ch.send('c').then(() => { p3resolved = true; });
    assert.strictEqual(ch.size, 2);
    await p1;
    await p2;
    await new Promise(setImmediate);
    assert.strictEqual(p3resolved, false);
    assert.deepStrictEqual(await ch.receive(), { value: 'a', done: false });
    // Receiving made room for 'c'.
    assert.strictEqual(ch.size, 2);
    await p3;
    assert.strictEqual(p3resolved, true);
    assert.deepStrictEqual(await ch.receive(), { value: 'b', done: false });
    assert.deepStrictEqual(await ch.receive(), { value: 'c', done: false });
    assert.strictEqual(ch.size, 0);
    assert.deepStrictEqual(order, ['a', 'b']);
  }

  {
    // The value undefined is sent like any other value.
    const ch = new Channel({ capacity: 1 });
    assert.strictEqual(ch.trySend(undefined), true);
    assert.deepStrictEqual(ch.tryReceive(), { value: undefined, done: false });
    assert.strictEqual(ch.tryReceive(), null);
  }

  {
    // Capacity 0: a send waits for a receiver, and vice versa.
    const ch = new Channel();
    assert.strictEqual(ch.trySend(1), false);
    assert.strictEqual(ch.tryReceive(), null);
    let sent = false;
    const send = ch.send(1).then(() => { sent = true; });
    await new Promise(setImmediate);
    assert.strictEqual(sent, false);
    assert.strictEqual(ch.size, 0);
    assert.deepStrictEqual(ch.tryReceive(), { value: 1, done: false });
    await send;
    assert.strictEqual(sent, true);

    const receive = ch.receive();
    assert.strictEqual(ch.trySend(2), true);
    assert.deepStrictEqual(await receive, { value: 2, done: false });

    const receive2 = ch.receive();
    await ch.send(3);
    assert.deepStrictEqual(await receive2, { value: 3, done: false });
  }

  {
    // Waiting senders and receivers are served in FIFO order.
    const ch = new Channel({ capacity: 1 });
    const receives = [ch.receive(), ch.receive(), ch.receive()];
    ch.trySend(1);
    ch.trySend(2);
    await ch.send(3);
    assert.deepStrictEqual((await Promise.all(receives)).map((r) => r.value),
                           [1, 2, 3]);
    const sends = [ch.send(4), ch.send(5), ch.send(6)];
    assert.strictEqual(ch.trySend(7), false);
    const got = [];
    for (let i = 0; i < 3; i++) got.push((await ch.receive()).value);
    await Promise.all(sends);
    assert.deepStrictEqual(got, [4, 5, 6]);
  }

  {
    // close(): buffered values drain, then receivers get done. Waiting and
    // later senders are rejected.
    const ch = new Channel({ capacity: 2 });
    ch.trySend(1);
    ch.trySend(2);
    const blocked = ch.send(3);
    ch.close();
    assert.strictEqual(ch.closed, true);
    await assert.rejects(blocked, { code: 'ERR_INVALID_STATE' });
    await assert.rejects(ch.send(4), { code: 'ERR_INVALID_STATE' });
    assert.throws(() => ch.trySend(4), { code: 'ERR_INVALID_STATE' });
    assert.deepStrictEqual(await ch.receive(), { value: 1, done: false });
    assert.deepStrictEqual(ch.tryReceive(), { value: 2, done: false });
    assert.deepStrictEqual(await ch.receive(), done);
    assert.deepStrictEqual(ch.tryReceive(), done);
    // close() is idempotent.
    ch.close();

    const waiting = new Channel();
    const receives = [waiting.receive(), waiting.receive()];
    waiting.close();
    assert.deepStrictEqual(await Promise.all(receives), [done, done]);
  }

  {
    // destroy() discards the buffer.
    const ch = new Channel({ capacity: 2 });
    ch.trySend(1);
    const receiveAfter = () => ch.receive();
    ch.destroy();
    assert.strictEqual(ch.closed, true);
    assert.strictEqual(ch.size, 0);
    assert.deepStrictEqual(await receiveAfter(), done);
    await assert.rejects(ch.send(1), { code: 'ERR_INVALID_STATE' });

    // destroy(error) rejects everyone with error.
    const error = new Error('boom');
    const errored = new Channel();
    const sender = errored.send(1);
    const full = new Channel();
    const receiver = full.receive();
    errored.destroy(error);
    full.destroy(error);
    await assert.rejects(sender, error);
    await assert.rejects(receiver, error);
    await assert.rejects(errored.send(2), error);
    await assert.rejects(errored.receive(), error);
    assert.throws(() => errored.trySend(2), error);
    assert.throws(() => errored.tryReceive(), error);
    // destroy() after destroy() is a no-op.
    errored.destroy(new Error('other'));
    await assert.rejects(errored.receive(), error);
  }

  {
    // AbortSignal support.
    const ch = new Channel();
    const aborted = AbortSignal.abort(new Error('early'));
    await assert.rejects(ch.send(1, { signal: aborted }), { message: 'early' });
    await assert.rejects(ch.receive({ signal: aborted }), { message: 'early' });

    // An aborted sender is removed from the queue; the others keep their
    // order.
    const ac = new AbortController();
    const s1 = ch.send(1);
    const s2 = ch.send(2, { signal: ac.signal });
    const s3 = ch.send(3);
    ac.abort();
    await assert.rejects(s2, { name: 'AbortError' });
    assert.deepStrictEqual(ch.tryReceive(), { value: 1, done: false });
    assert.deepStrictEqual(ch.tryReceive(), { value: 3, done: false });
    assert.strictEqual(ch.tryReceive(), null);
    await Promise.all([s1, s3]);

    // An aborted receiver is removed from the queue.
    const ac2 = new AbortController();
    const r1 = ch.receive({ signal: ac2.signal });
    const r2 = ch.receive();
    ac2.abort();
    await assert.rejects(r1, { name: 'AbortError' });
    ch.trySend('x');
    assert.deepStrictEqual(await r2, { value: 'x', done: false });

    // Aborting after the waiter is settled has no effect.
    const ac3 = new AbortController();
    const r3 = ch.receive({ signal: ac3.signal });
    ch.trySend('y');
    ac3.abort();
    assert.deepStrictEqual(await r3, { value: 'y', done: false });
  }

  {
    // Async iteration ends when the channel is closed.
    const ch = new Channel({ capacity: 4 });
    const producer = (async () => {
      for (let i = 0; i < 100; i++) await ch.send(i);
      ch.close();
    })();
    const got = [];
    for await (const value of ch) got.push(value);
    await producer;
    assert.deepStrictEqual(got, Array.from({ length: 100 }, (_, i) => i));

    // Several consumers share the values.
    const shared = new Channel({ capacity: 1 });
    const consume = async () => {
      const values = [];
      for await (const value of shared) values.push(value);
      return values;
    };
    const consumers = [consume(), consume(), consume()];
    for (let i = 0; i < 30; i++) await shared.send(i);
    shared.close();
    const all = (await Promise.all(consumers)).flat().sort((a, b) => a - b);
    assert.deepStrictEqual(all, Array.from({ length: 30 }, (_, i) => i));

    // Breaking out of the loop does not close the channel.
    const kept = new Channel({ capacity: 3 });
    kept.trySend(1);
    kept.trySend(2);
    for await (const value of kept) {
      assert.strictEqual(value, 1);
      break;
    }
    assert.strictEqual(kept.closed, false);
    assert.deepStrictEqual(kept.tryReceive(), { value: 2, done: false });

    // The iterator inherits from AsyncIterator.prototype, and stays done
    // after return().
    const iterator = kept[Symbol.asyncIterator]();
    assert.strictEqual(iterator[Symbol.asyncIterator](), iterator);
    assert.strictEqual(Object.prototype.toString.call(iterator),
                       '[object Channel Iterator]');
    kept.trySend(3);
    assert.deepStrictEqual(await iterator.return('r'),
                           { value: 'r', done: true });
    assert.deepStrictEqual(await iterator.next(), done);
    assert.strictEqual(kept.size, 1);

    // An error from destroy() is thrown by the loop.
    const failing = new Channel();
    const error = new Error('fail');
    setImmediate(() => failing.destroy(error));
    await assert.rejects(async () => {
      for await (const value of failing) assert.fail(value);
    }, error);
  }

  {
    // Randomized test against a model.
    const ch = new Channel({ capacity: 3 });
    const sent = [];
    const received = [];
    const pending = [];
    let next = 0;
    for (let i = 0; i < 2000; i++) {
      const r = Math.random();
      if (r < 0.3) {
        const value = next++;
        sent.push(value);
        pending.push(ch.send(value));
      } else if (r < 0.5) {
        const value = next;
        if (ch.trySend(value)) {
          next++;
          sent.push(value);
        }
      } else if (r < 0.8) {
        pending.push(ch.receive().then((result) => {
          if (!result.done) received.push(result.value);
        }));
      } else {
        const result = ch.tryReceive();
        if (result !== null) received.push(result.value);
      }
      assert.ok(ch.size <= 3);
      if (i % 50 === 0) await new Promise(setImmediate);
    }
    // Take what is left. Waiting receivers resolve in FIFO order, but their
    // callbacks run later than tryReceive() calls, so compare sorted values.
    for (;;) {
      await new Promise(setImmediate);
      const result = ch.tryReceive();
      if (result !== null) {
        received.push(result.value);
      } else if (received.length === sent.length) {
        break;
      }
    }
    ch.close();
    await Promise.all(pending);
    assert.deepStrictEqual(received.sort((a, b) => a - b), sent);
  }

  {
    // inspect()
    const ch = new Channel({ capacity: 4 });
    ch.trySend(1);
    assert.strictEqual(inspect(ch),
                       'Channel { size: 1, capacity: 4, closed: false }');
    assert.strictEqual(inspect({ a: { b: ch } }, { depth: 1 }),
                       '{ a: { b: [Channel] } }');
  }
}

main().then(common.mustCall());

{
  // Aborting a signal that waiters share removes exactly those waiters, whether
  // or not they are at the front.
  const channel = new Channel();
  const first = new AbortController();
  const second = new AbortController();
  const waiters = [];
  for (let i = 0; i < 6; i++) {
    const { signal } = i % 2 === 0 ? first : second;
    waiters.push(channel.receive({ signal }));
  }
  second.abort();
  const last = channel.receive();
  first.abort();
  assert.strictEqual(channel.trySend('value'), true);
  assert.strictEqual(channel.trySend('other'), false);
  Promise.all([
    ...waiters.map(common.mustCall(
      (promise) => assert.rejects(promise, { name: 'AbortError' }),
      waiters.length)),
    last.then(common.mustCall((result) => {
      assert.deepStrictEqual(result, { value: 'value', done: false });
    })),
  ]).then(common.mustCall());
}

{
  // Waiters that are aborted in any order leave the others waiting in order.
  const channel = new Channel();
  const n = 200;
  const controllers = Array.from({ length: n }, () => new AbortController());
  const received = controllers.map(({ signal }) => channel.receive({ signal }));
  // 7 is prime to 200, so this visits every waiter, out of order.
  for (let k = 0; k < n; k++) {
    const i = (k * 7) % n;
    if (i % 3 !== 0) controllers[i].abort();
  }
  const kept = [...controllers.keys()].filter((i) => i % 3 === 0);
  for (const i of kept) assert.strictEqual(channel.trySend(i), true);
  // The aborted waiters don't count.
  assert.strictEqual(channel.trySend('extra'), false);
  Promise.all(received.map((promise, i) => (i % 3 === 0 ? promise :
    assert.rejects(promise, { name: 'AbortError' }))))
    .then(common.mustCall((results) => {
      assert.deepStrictEqual(results.filter((result, i) => i % 3 === 0),
                             kept.map((value) => ({ value, done: false })));
    }));
}

{
  // The same for senders.
  const channel = new Channel();
  const n = 200;
  const controllers = Array.from({ length: n }, () => new AbortController());
  const sent = controllers.map(({ signal }, i) => channel.send(i, { signal }));
  for (let k = n - 1; k >= 0; k--) {
    const i = (k * 7) % n;
    if (i % 3 !== 0) controllers[i].abort();
  }
  const kept = [...controllers.keys()].filter((i) => i % 3 === 0);
  for (const i of kept) {
    assert.deepStrictEqual(channel.tryReceive(), { value: i, done: false });
  }
  assert.strictEqual(channel.tryReceive(), null);
  Promise.all(sent.map((promise, i) => (i % 3 === 0 ? promise :
    assert.rejects(promise, { name: 'AbortError' })))).then(common.mustCall());
}

{
  // Receivers of an idle channel that are aborted, last first, don't stop it
  // from working.
  const channel = new Channel();
  const rounds = [];
  for (let round = 0; round < 20; round++) {
    const controllers = Array.from({ length: 50 }, () => new AbortController());
    for (const { signal } of controllers) {
      rounds.push(assert.rejects(channel.receive({ signal }),
                                 { name: 'AbortError' }));
    }
    for (let i = controllers.length - 1; i >= 0; i--) controllers[i].abort();
    assert.strictEqual(channel.trySend('none'), false);
  }
  const last = channel.receive();
  assert.strictEqual(channel.trySend('value'), true);
  Promise.all([...rounds, last]).then(common.mustCall((results) => {
    assert.deepStrictEqual(results.at(-1), { value: 'value', done: false });
  }));
}
