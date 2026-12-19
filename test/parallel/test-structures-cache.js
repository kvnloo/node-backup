// Flags: --experimental-structures
'use strict';

const common = require('../common');
const assert = require('node:assert');
const { inspect } = require('node:util');

common.expectWarning(
  'ExperimentalWarning',
  'node:structures/cache is an experimental feature and might change at ' +
  'any time');

const { LRUCache, SieveCache } = require('node:structures/cache');

assert.throws(() => require('structures/cache'),
              { code: 'MODULE_NOT_FOUND' });

// Waits synchronously, so that ttl tests do not depend on timers.
function sleep(ms) {
  const end = performance.now() + ms;
  while (performance.now() < end);
}

function recorder() {
  const log = [];
  const onEvict = (value, key, reason) => log.push([key, value, reason]);
  return { log, onEvict };
}

for (const Cache of [LRUCache, SieveCache]) {
  const name = Cache.name;

  {
    // Basic operations.
    const cache = new Cache({ capacity: 4 });
    assert.strictEqual(cache.size, 0);
    assert.strictEqual(cache.capacity, 4);
    assert.strictEqual(cache.get('a'), undefined);
    assert.strictEqual(cache.peek('a'), undefined);
    assert.strictEqual(cache.has('a'), false);
    assert.strictEqual(cache.delete('a'), false);
    assert.strictEqual(cache.set('a', 1), cache);
    cache.set('b', 2).set('c', undefined);
    assert.strictEqual(cache.size, 3);
    assert.strictEqual(cache.get('a'), 1);
    assert.strictEqual(cache.peek('b'), 2);
    assert.strictEqual(cache.has('c'), true);
    assert.strictEqual(cache.get('c'), undefined);
    cache.set('a', 10);
    assert.strictEqual(cache.get('a'), 10);
    assert.strictEqual(cache.size, 3);
    assert.strictEqual(cache.delete('b'), true);
    assert.strictEqual(cache.has('b'), false);
    assert.strictEqual(cache.size, 2);
    cache.clear();
    assert.strictEqual(cache.size, 0);
    assert.deepStrictEqual([...cache], []);
    cache.clear();
    cache.set('x', 1);
    assert.deepStrictEqual([...cache], [['x', 1]]);
    assert.strictEqual(Object.prototype.toString.call(cache),
                       `[object ${name}]`);
  }

  {
    // Keys are compared with SameValueZero.
    const cache = new Cache({ capacity: 4 });
    const object = {};
    cache.set(NaN, 'nan').set(-0, 'zero').set(object, 'object');
    assert.strictEqual(cache.get(NaN), 'nan');
    assert.strictEqual(cache.get(0), 'zero');
    assert.strictEqual(cache.get(-0), 'zero');
    assert.strictEqual(cache.get({}), undefined);
    assert.strictEqual(cache.get(object), 'object');
    assert.strictEqual(cache.get('0'), undefined);
    // -0 is normalized to +0, as in a Map.
    assert.ok(Object.is([...cache.keys()].find((k) => k === 0), 0));
  }

  {
    // Capacity 1.
    const { log, onEvict } = recorder();
    const cache = new Cache({ capacity: 1, onEvict });
    cache.set('a', 1);
    cache.get('a');
    cache.set('b', 2);
    assert.deepStrictEqual([...cache], [['b', 2]]);
    assert.deepStrictEqual(log, [['a', 1, 'evict']]);
  }

  {
    // Option validation.
    assert.throws(() => new Cache(), { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => new Cache(null), { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => new Cache({}), { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => new Cache({ capacity: 0 }),
                  { code: 'ERR_OUT_OF_RANGE' });
    assert.throws(() => new Cache({ capacity: 1.5 }),
                  { code: 'ERR_OUT_OF_RANGE' });
    assert.throws(() => new Cache({ capacity: Infinity }),
                  { code: 'ERR_OUT_OF_RANGE' });
    assert.throws(() => new Cache({ capacity: 2 ** 30 + 1 }),
                  { code: 'ERR_OUT_OF_RANGE' });
    assert.throws(() => new Cache({ capacity: '1' }),
                  { code: 'ERR_INVALID_ARG_TYPE' });
    for (const ttl of [0, -1, NaN]) {
      assert.throws(() => new Cache({ capacity: 1, ttl }),
                    { code: 'ERR_OUT_OF_RANGE' });
    }
    assert.throws(() => new Cache({ capacity: 1, ttl: '1' }),
                  { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => new Cache({ capacity: 1, onEvict: 1 }),
                  { code: 'ERR_INVALID_ARG_TYPE' });
    const cache = new Cache({ capacity: 1 });
    assert.throws(() => cache.set('a', 1, null),
                  { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => cache.set('a', 1, { ttl: 0 }),
                  { code: 'ERR_OUT_OF_RANGE' });
    assert.throws(() => cache.set('a', 1, { ttl: 'x' }),
                  { code: 'ERR_INVALID_ARG_TYPE' });
    assert.strictEqual(cache.size, 0);
    assert.throws(() => cache.forEach(), { code: 'ERR_INVALID_ARG_TYPE' });
    // Large capacities do not allocate up front.
    new Cache({ capacity: 2 ** 30 }).set(1, 1);
  }

  {
    // onEvict reasons.
    const { log, onEvict } = recorder();
    const cache = new Cache({ capacity: 2, onEvict });
    cache.set('a', 1).set('b', 2);
    cache.set('a', 1);  // Same value: not a replacement.
    cache.set('a', NaN);
    cache.set('a', NaN);
    cache.set('a', 3);
    assert.deepStrictEqual(log, [['a', 1, 'set'], ['a', NaN, 'set']]);
    log.length = 0;
    cache.delete('a');
    cache.delete('a');
    assert.deepStrictEqual(log, [['a', 3, 'delete']]);
    log.length = 0;
    cache.set('c', 4).set('d', 5);
    assert.deepStrictEqual(log, [['b', 2, 'evict']]);
    log.length = 0;
    cache.clear();
    const order = name === 'LRUCache' ? [['d', 5], ['c', 4]] :
      [['c', 4], ['d', 5]];
    assert.deepStrictEqual(log, order.map(([k, v]) => [k, v, 'clear']));
  }

  {
    // onEvict is called after the cache is updated, so it may use the cache.
    const seen = [];
    const cache = new Cache({
      capacity: 2,
      onEvict: common.mustCall(function(value, key, reason) {
        assert.strictEqual(this, undefined);
        seen.push([key, reason, cache.size, cache.has(key), [...cache.keys()]]);
        if (key === 'a') cache.set('again', 0);
      }, 2),
    });
    cache.set('a', 1).set('b', 2).set('c', 3);
    // Evicting 'a' to add 'c' calls onEvict once 'c' is in the cache, and
    // adding 'again' from onEvict evicts another entry.
    assert.strictEqual(seen.length, 2);
    assert.deepStrictEqual(seen[0].slice(0, 4), ['a', 'evict', 2, false]);
    assert.ok(seen[0][4].includes('c'));
    assert.strictEqual(seen[1][1], 'evict');
    assert.strictEqual(cache.size, 2);
    assert.ok(cache.has('again'));

    // An exception from onEvict leaves the cache in a consistent state.
    const throwing = new Cache({
      capacity: 1,
      onEvict() { throw new Error('boom'); },
    });
    throwing.set('a', 1);
    assert.throws(() => throwing.set('b', 2), /boom/);
    assert.deepStrictEqual([...throwing], [['b', 2]]);
    assert.throws(() => throwing.delete('b'), /boom/);
    assert.strictEqual(throwing.size, 0);
  }

  {
    // Iteration does not count as use.
    const { log, onEvict } = recorder();
    const cache = new Cache({ capacity: 2, onEvict });
    cache.set('a', 1).set('b', 2);
    cache.entries().toArray();
    cache.forEach(() => {});
    cache.keys().toArray();
    cache.has('a');
    cache.peek('a');
    cache.set('c', 3);
    assert.deepStrictEqual(log, [['a', 1, 'evict']]);
  }

  {
    // keys(), values(), entries() and forEach().
    const cache = new Cache({ capacity: 4 });
    cache.set('a', 1).set('b', 2).set('c', 3);
    const keys = name === 'LRUCache' ? ['c', 'b', 'a'] : ['a', 'b', 'c'];
    const values = keys.map((k) => cache.peek(k));
    assert.deepStrictEqual([...cache.keys()], keys);
    assert.deepStrictEqual([...cache.values()], values);
    assert.deepStrictEqual([...cache.entries()],
                           keys.map((k, i) => [k, values[i]]));
    assert.strictEqual(cache[Symbol.iterator], cache.entries);
    const iterator = cache.keys();
    assert.strictEqual(Object.prototype.toString.call(iterator),
                       '[object Cache Iterator]');
    assert.strictEqual(iterator[Symbol.iterator](), iterator);
    assert.deepStrictEqual(cache.values().map((x) => x * 10).toArray(),
                           values.map((x) => x * 10));
    const calls = [];
    const thisArg = {};
    cache.forEach(function(value, key, target) {
      assert.strictEqual(this, thisArg);
      assert.strictEqual(target, cache);
      calls.push([key, value]);
    }, thisArg);
    assert.deepStrictEqual(calls, keys.map((k, i) => [k, values[i]]));
    // A done iterator stays done.
    const done = cache.keys();
    done.toArray();
    cache.set('d', 4);
    assert.deepStrictEqual(done.next(), { value: undefined, done: true });
  }

  {
    // Iterators skip entries that are deleted before they reach them, and
    // continue correctly when the current entry is deleted.
    const cache = new Cache({ capacity: 8 });
    for (let i = 0; i < 6; i++) cache.set(i, i);
    const all = [...cache.keys()];
    const iterator = cache.keys();
    assert.strictEqual(iterator.next().value, all[0]);
    cache.delete(all[0]);
    cache.delete(all[1]);
    assert.strictEqual(iterator.next().value, all[2]);
    cache.delete(all[2]);
    cache.delete(all[3]);
    // A deleted slot that is reused by a new entry is not confused with the
    // entry that the iterator saw.
    cache.set(100, 100);
    cache.set(101, 101);
    const rest = [...iterator];
    if (name === 'LRUCache') {
      // New entries are added at the front, which the iterator has passed.
      assert.deepStrictEqual(rest, all.slice(4));
    } else {
      // New entries are added at the end and are visited, as in a Map.
      assert.deepStrictEqual(rest, [...all.slice(4), 100, 101]);
    }

    // Deleting every entry during forEach().
    const visited = [];
    cache.forEach((value, key) => {
      visited.push(key);
      cache.delete(key);
    });
    assert.strictEqual(cache.size, 0);
    assert.strictEqual(visited.length, 4);

    // clear() during iteration.
    for (let i = 0; i < 4; i++) cache.set(i, i);
    const cleared = cache.keys();
    cleared.next();
    cache.clear();
    cache.set('new', 1);
    assert.deepStrictEqual([...cleared],
                           name === 'LRUCache' ? [] : ['new']);
  }

  {
    // inspect()
    const cache = new Cache({ capacity: 4 });
    assert.strictEqual(inspect(cache), `${name}(0) {}`);
    cache.set('a', 1).set('b', { c: 2 });
    const body = name === 'LRUCache' ?
      "'b' => { c: 2 }, 'a' => 1" : "'a' => 1, 'b' => { c: 2 }";
    assert.strictEqual(inspect(cache), `${name}(2) { ${body} }`);
    assert.strictEqual(inspect({ a: { b: cache } }, { depth: 1 }),
                       `{ a: { b: [${name}] } }`);
  }

  {
    // ttl: expired entries are removed when they are accessed.
    const { log, onEvict } = recorder();
    const cache = new Cache({ capacity: 10, ttl: 30, onEvict });
    cache.set('a', 1);
    cache.set('b', 2, { ttl: Infinity });
    cache.set('c', 3, { ttl: 1000 * 60 });
    cache.set('d', 4);
    cache.set('e', 5);
    cache.set('f', 6);
    assert.strictEqual(cache.get('a'), 1);
    sleep(40);
    // Iteration skips expired entries without removing them.
    assert.deepStrictEqual([...cache.keys()].sort(), ['b', 'c']);
    assert.strictEqual(cache.size, 6);
    assert.strictEqual(log.length, 0);
    assert.strictEqual(cache.get('a'), undefined);
    assert.strictEqual(cache.peek('d'), undefined);
    assert.strictEqual(cache.has('e'), false);
    assert.strictEqual(cache.delete('f'), false);
    assert.deepStrictEqual(log, [
      ['a', 1, 'expire'], ['d', 4, 'expire'], ['e', 5, 'expire'],
      ['f', 6, 'expire'],
    ]);
    assert.strictEqual(cache.size, 2);
    assert.strictEqual(cache.get('b'), 2);
    assert.strictEqual(cache.get('c'), 3);

    // set() on an expired entry adds a new entry.
    log.length = 0;
    cache.set('g', 7, { ttl: 1 });
    sleep(5);
    cache.set('g', 8);
    assert.deepStrictEqual(log, [['g', 7, 'expire']]);
    assert.strictEqual(cache.get('g'), 8);

    // set() resets the ttl.
    cache.set('h', 1, { ttl: 1 });
    cache.set('h', 1, { ttl: Infinity });
    sleep(5);
    assert.strictEqual(cache.get('h'), 1);

    // prune() removes all expired entries.
    log.length = 0;
    cache.set('i', 1, { ttl: 1 });
    cache.set('j', 2, { ttl: 1 });
    sleep(5);
    assert.strictEqual(cache.prune(), 2);
    assert.deepStrictEqual(log.map((e) => e[2]), ['expire', 'expire']);
    assert.deepStrictEqual(log.map((e) => e[0]).sort(), ['i', 'j']);
    assert.strictEqual(cache.prune(), 0);
    assert.strictEqual(cache.has('i'), false);
  }

  {
    // A per-entry ttl works in a cache without a default ttl, and an
    // expired entry that is evicted is reported as expired.
    const { log, onEvict } = recorder();
    const cache = new Cache({ capacity: 2, onEvict });
    assert.strictEqual(cache.prune(), 0);
    cache.set('a', 1, { ttl: 1 });
    cache.set('b', 2);
    sleep(5);
    cache.set('c', 3);
    assert.deepStrictEqual(log, [['a', 1, 'expire']]);
    assert.deepStrictEqual([...cache.keys()].sort(), ['b', 'c']);
  }

  {
    // Growth past the initial allocation, eviction and slot reuse.
    const cache = new Cache({ capacity: 100 });
    for (let i = 0; i < 1000; i++) cache.set(i, i * 2);
    assert.strictEqual(cache.size, 100);
    let count = 0;
    for (const [key, value] of cache) {
      assert.strictEqual(value, key * 2);
      count++;
    }
    assert.strictEqual(count, 100);
  }
}

{
  // LRUCache evicts the least recently used entry and iterates from the most
  // to the least recently used.
  const { log, onEvict } = recorder();
  const cache = new LRUCache({ capacity: 3, onEvict });
  cache.set('a', 1).set('b', 2).set('c', 3);
  cache.get('a');
  assert.deepStrictEqual([...cache.keys()], ['a', 'c', 'b']);
  cache.peek('b');
  cache.has('b');
  cache.set('d', 4);
  assert.deepStrictEqual(log, [['b', 2, 'evict']]);
  assert.deepStrictEqual([...cache.keys()], ['d', 'a', 'c']);
  cache.set('c', 30);
  assert.deepStrictEqual([...cache.keys()], ['c', 'd', 'a']);
  cache.set('e', 5);
  assert.deepStrictEqual(log.at(-1), ['a', 1, 'evict']);

  // An entry that is used during iteration moves to the front, which the
  // iterator has passed: it is not visited again (the current entry) or at
  // all (an entry that the iterator has not reached yet).
  const iterated = new LRUCache({ capacity: 10 });
  for (let i = 0; i < 6; i++) iterated.set(i, i);  // Order: 5 4 3 2 1 0
  const visited = [];
  for (const [key] of iterated) {
    visited.push(key);
    iterated.get(key);
    if (key === 4) iterated.get(1);
  }
  assert.deepStrictEqual(visited, [5, 4, 3, 2, 0]);
  // Using every entry in forEach() visits each once.
  const each = [];
  iterated.forEach((value, key) => {
    each.push(key);
    iterated.get(key);
  });
  assert.deepStrictEqual(each, [0, 2, 3, 1, 4, 5]);
  // Using the entry after the current one makes the iterator search for the
  // next entry that it has not visited.
  const skip = [];
  const iterator = iterated.keys();  // Order: 5 4 1 3 2 0
  skip.push(iterator.next().value);
  iterated.get(1);
  iterated.delete(4);
  iterated.get(5);
  skip.push(...iterator);
  assert.deepStrictEqual(skip, [5, 3, 2, 0]);
}

{
  // SieveCache follows the SIEVE algorithm. The queue is shown from the
  // newest entry to the oldest, with * for a set visited bit, and ^ for
  // the hand. A hit only sets the visited bit. An eviction starts at the
  // hand, or at the oldest entry when the hand is not set, clears the bits
  // that are set while moving towards newer entries (wrapping around to
  // the oldest), and evicts the first entry without the bit. The hand then
  // points at the entry newer than the evicted one.
  const { log, onEvict } = recorder();
  const cache = new SieveCache({ capacity: 3, onEvict });
  const evicted = () => log.map((e) => e[0]);
  cache.set('a', 1).set('b', 2).set('c', 3);  // c b a
  cache.get('a');                             // c b a*
  cache.set('d', 4);
  // The hand starts at a, clears its bit and evicts b: d c^ a
  assert.deepStrictEqual(evicted(), ['b']);
  assert.deepStrictEqual([...cache.keys()], ['a', 'c', 'd']);
  cache.set('e', 5);
  // The hand is at c, which is evicted: e d^ a
  assert.deepStrictEqual(evicted(), ['b', 'c']);
  assert.deepStrictEqual([...cache.keys()], ['a', 'd', 'e']);
  cache.get('a');
  cache.get('d');                             // e d*^ a*
  cache.set('f', 6);
  // The hand clears d and evicts e. There is no newer entry, so the hand is
  // not set: f d a*
  assert.deepStrictEqual(evicted(), ['b', 'c', 'e']);
  assert.deepStrictEqual([...cache.keys()], ['a', 'd', 'f']);
  cache.set('g', 7);
  // The hand starts at a, clears it and evicts d: g f^ a
  assert.deepStrictEqual(evicted(), ['b', 'c', 'e', 'd']);
  assert.deepStrictEqual([...cache.keys()], ['a', 'f', 'g']);
  // peek(), has() and iteration do not set the bit, set() does.
  cache.peek('f');
  cache.has('f');
  cache.entries().toArray();
  cache.set('a', 1);                          // g f^ a*
  cache.set('h', 8);
  // f is evicted: h g^ a*
  assert.deepStrictEqual(evicted(), ['b', 'c', 'e', 'd', 'f']);
  // set() on an existing key does not move it.
  assert.deepStrictEqual([...cache.keys()], ['a', 'g', 'h']);

  // When every entry is visited, the hand clears them all, wraps around and
  // evicts the entry it started from.
  const full = new SieveCache({ capacity: 3, onEvict });
  log.length = 0;
  full.set('a', 1).set('b', 2).set('c', 3);
  full.get('a');
  full.get('b');
  full.get('c');
  full.set('d', 4);
  assert.deepStrictEqual(evicted(), ['a']);
  assert.deepStrictEqual([...full.keys()], ['b', 'c', 'd']);
  // The hand is at b, and all bits are clear.
  full.set('e', 5);
  assert.deepStrictEqual(evicted(), ['a', 'b']);

  // Deleting the entry at the hand moves the hand to the next newer entry.
  const moved = new SieveCache({ capacity: 4, onEvict });
  log.length = 0;
  moved.set('a', 1).set('b', 2).set('c', 3).set('d', 4);  // d c b a
  moved.get('a');
  moved.get('c');                                         // d c* b a*
  moved.set('e', 5);              // Evicts b: e d c*^ a
  assert.deepStrictEqual(evicted(), ['b']);
  moved.delete('c');              // e d^ a
  moved.set('x', 0);              // x e d^ a
  moved.get('d');                 // x e d*^ a
  // The hand clears d and evicts e. Had the hand gone back to the oldest
  // entry, it would have evicted a: f x d a
  moved.set('f', 6);
  assert.deepStrictEqual(evicted(), ['b', 'c', 'e']);
  assert.strictEqual(log[1][2], 'delete');
  assert.deepStrictEqual([...moved.keys()], ['a', 'd', 'x', 'f']);

  // clear() resets the hand.
  moved.clear();
  log.length = 0;
  moved.set(1, 1).set(2, 2).set(3, 3).set(4, 4).set(5, 5);
  assert.deepStrictEqual(evicted(), [1]);
}

// Randomized tests against naive implementations.
class NaiveLRU {
  constructor(capacity) {
    this.capacity = capacity;
    this.map = new Map();
    this.log = [];
  }
  get(key) {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }
  peek(key) { return this.map.get(key); }
  has(key) { return this.map.has(key); }
  set(key, value) {
    if (this.map.has(key)) {
      const old = this.map.get(key);
      this.map.delete(key);
      if (!Object.is(old, value)) this.log.push([key, old, 'set']);
    } else if (this.map.size === this.capacity) {
      const [oldest, old] = this.map.entries().next().value;
      this.map.delete(oldest);
      this.log.push([oldest, old, 'evict']);
    }
    this.map.set(key, value);
  }
  delete(key) {
    if (!this.map.has(key)) return false;
    this.log.push([key, this.map.get(key), 'delete']);
    return this.map.delete(key);
  }
  keys() { return [...this.map.keys()].reverse(); }
}

class NaiveSieve {
  constructor(capacity) {
    this.capacity = capacity;
    this.queue = [];  // Oldest first: { key, value, visited }.
    this.hand = -1;   // Index into queue, or -1 for the oldest.
    this.log = [];
  }
  find(key) { return this.queue.findIndex((e) => e.key === key); }
  get(key) {
    const i = this.find(key);
    if (i === -1) return undefined;
    this.queue[i].visited = true;
    return this.queue[i].value;
  }
  peek(key) {
    const i = this.find(key);
    return i === -1 ? undefined : this.queue[i].value;
  }
  has(key) { return this.find(key) !== -1; }
  remove(i) {
    this.queue.splice(i, 1);
    if (this.hand === i) {
      // The hand moves to the next newer entry, which is now at index i.
      if (i === this.queue.length) this.hand = -1;
    } else if (this.hand > i) {
      this.hand--;
    }
  }
  set(key, value) {
    const i = this.find(key);
    if (i !== -1) {
      const old = this.queue[i].value;
      this.queue[i].value = value;
      this.queue[i].visited = true;
      if (!Object.is(old, value)) this.log.push([key, old, 'set']);
      return;
    }
    if (this.queue.length === this.capacity) {
      let h = this.hand === -1 ? 0 : this.hand;
      while (this.queue[h].visited) {
        this.queue[h].visited = false;
        h = (h + 1) % this.queue.length;
      }
      const victim = this.queue[h];
      this.log.push([victim.key, victim.value, 'evict']);
      this.hand = h;
      this.remove(h);
    }
    this.queue.push({ key, value, visited: false });
  }
  delete(key) {
    const i = this.find(key);
    if (i === -1) return false;
    this.log.push([key, this.queue[i].value, 'delete']);
    this.remove(i);
    return true;
  }
  keys() { return this.queue.map((e) => e.key); }
}

{
  // A small deterministic PRNG.
  let seed = 12345;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x80000000;
  };
  for (const [Cache, Naive] of [[LRUCache, NaiveLRU], [SieveCache, NaiveSieve]]) {
    for (const capacity of [1, 3, 17, 64]) {
      const model = new Naive(capacity);
      const { log, onEvict } = recorder();
      const cache = new Cache({ capacity, onEvict });
      const keySpace = capacity * 3;
      for (let i = 0; i < 5000; i++) {
        const key = Math.floor(random() * keySpace);
        const op = random();
        if (op < 0.35) {
          assert.strictEqual(cache.get(key), model.get(key));
        } else if (op < 0.75) {
          const value = Math.floor(random() * 4);
          cache.set(key, value);
          model.set(key, value);
        } else if (op < 0.85) {
          assert.strictEqual(cache.peek(key), model.peek(key));
        } else if (op < 0.92) {
          assert.strictEqual(cache.has(key), model.has(key));
        } else if (op < 0.999) {
          assert.strictEqual(cache.delete(key), model.delete(key));
        } else {
          cache.clear();
          model.log.push(...model.keys().map((k) => [k, model.peek(k), 'clear']));
          if (Naive === NaiveLRU) model.map.clear();
          else { model.queue = []; model.hand = -1; }
        }
        assert.strictEqual(cache.size, model.keys().length);
        if (i % 50 === 0) {
          assert.deepStrictEqual([...cache.keys()], model.keys());
        }
      }
      assert.deepStrictEqual([...cache.keys()], model.keys());
      assert.deepStrictEqual(log, model.log);
    }
  }
}

{
  // Randomized iteration during mutation: every entry that is in the cache
  // for the whole iteration is visited exactly once, entries are visited in
  // the order of the cache, and no removed entry is visited after removal.
  let seed = 999;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x80000000;
  };
  for (const Cache of [LRUCache, SieveCache]) {
    for (let round = 0; round < 200; round++) {
      const cache = new Cache({ capacity: 16 });
      let nextKey = 0;
      for (let i = 0; i < 12; i++) cache.set(nextKey++, 0);
      const stable = new Set(cache.keys());
      const visited = [];
      for (const [key] of cache) {
        assert.ok(cache.has(key));
        assert.ok(!visited.includes(key));
        visited.push(key);
        const op = random();
        const keys = [...cache.keys()];
        const other = keys[Math.floor(random() * keys.length)];
        if (op < 0.3) {
          cache.delete(other);
          stable.delete(other);
        } else if (op < 0.5) {
          cache.set(nextKey++, 0);
          // Evictions remove some other entry.
          for (const k of stable) if (!cache.has(k)) stable.delete(k);
        } else if (op < 0.7 && Cache === SieveCache) {
          cache.get(other);
        } else if (op < 0.8) {
          cache.peek(other);
        }
      }
      for (const key of stable) {
        assert.ok(visited.includes(key), `${Cache.name} missed ${key}`);
      }
      // For SieveCache, the visit order is the insertion order.
      if (Cache === SieveCache) {
        assert.deepStrictEqual(visited, [...visited].sort((a, b) => a - b));
      }
    }
  }
}

{
  // inspect() shows up to maxArrayLength entries.
  for (const Class of [LRUCache, SieveCache]) {
    const cache = new Class({ capacity: 200 });
    for (let i = 0; i < 200; i++) cache.set(i, i);
    const first = Class === LRUCache ? 199 : 0;
    assert.strictEqual(
      inspect(cache, { maxArrayLength: 1 }),
      `${Class.name}(200) { ${first} => ${first}, ... 199 more items }`);
    assert.match(inspect(cache), /, \.\.\. 100 more items }$/);
    assert.match(inspect(cache, { maxArrayLength: 199 }), /, \.\.\. 1 more item }$/);
    assert.strictEqual(inspect(cache, { maxArrayLength: 0 }),
                       `${Class.name}(200) { ... 200 more items }`);
    assert.doesNotMatch(inspect(cache, { maxArrayLength: null }), /more item/);
  }
}
