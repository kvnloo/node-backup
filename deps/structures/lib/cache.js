'use strict';

const {
  ArrayPrototypeJoin,
  ArrayPrototypePush,
  Float64Array,
  FunctionPrototypeCall,
  Int32Array,
  MathMin,
  SafeMap,
  SymbolIterator,
  TypedArrayPrototypeFill,
  TypedArrayPrototypeSet,
  Uint8Array,
} = require('./internal/primordials');

const {
  codes: {
    ERR_INVALID_ARG_TYPE,
    ERR_OUT_OF_RANGE,
  },
} = require('./internal/errors');
const {
  validateFunction,
  validateInteger,
  validateObject,
} = require('./internal/validators');
const {
  customInspectSymbol,
  now,
} = require('./internal/util');
const {
  allocateArray,
  defineMethodAlias,
  kEntries,
  kKeys,
  kMaxPowerOfTwo,
  kValues,
  sameValueZero,
  setToStringTag,
  setupIteratorClass,
} = require('./internal/structures');

// Number of slots allocated up front, including the sentinel slot 0. The
// arrays then double as needed, up to capacity + 1 slots. Typed arrays of up
// to 64 bytes are allocated on the JavaScript heap, and larger ones take
// about 50 times as long to allocate, so the Float64Array of stamps starts
// with 8 slots.
const kInitialSlots = 8;

// Both caches store their entries the same way, as a structure of arrays
// indexed by an integer slot:
//
// - #map maps each key to its slot.
// - #keys and #values hold the key and value of each slot.
// - #next and #prev link the slots into a circular doubly-linked list, with
//   slot 0 as the sentinel: #next[0] is the head (the newest entry, or for
//   LRUCache the most recently used one) and #prev[0] is the tail. Free slots
//   are chained through #next, starting at #free.
// - #stamps holds a number that increases along the list from the tail to
//   the head: an entry gets the next value of #clock when it is added at the
//   head (or, in LRUCache, moved there), and 0 when it is removed. Iterators
//   use it to tell whether a slot still holds the entry they saw, and which
//   entries they have already visited (see CacheIterator).
// - #expires, allocated the first time a ttl is used, holds the time at which
//   each entry expires, or 0 for an entry that does not expire.
// - SieveCache also has a visited bit per slot in #visited.

function validateTtl(ttl, name) {
  if (typeof ttl !== 'number') {
    throw new ERR_INVALID_ARG_TYPE(name, 'number', ttl);
  }
  if (!(ttl > 0)) {
    throw new ERR_OUT_OF_RANGE(name, '> 0', ttl);
  }
}

function validateCacheOptions(options) {
  validateObject(options, 'options');
  const { capacity, ttl = Infinity, onEvict } = options;
  validateInteger(capacity, 'options.capacity', 1, kMaxPowerOfTwo);
  validateTtl(ttl, 'options.ttl');
  if (onEvict !== undefined) validateFunction(onEvict, 'options.onEvict');
  return { capacity, ttl, onEvict };
}

// Returns the ttl given to set(), or the default ttl of the cache.
function resolveTtl(options, ttl) {
  if (options === undefined) return ttl;
  validateObject(options, 'options');
  const entryTtl = options.ttl;
  if (entryTtl === undefined) return ttl;
  validateTtl(entryTtl, 'options.ttl');
  return entryTtl;
}

function callOnEvict(onEvict, keys, values, reason) {
  for (let i = 0; i < keys.length; i++) {
    FunctionPrototypeCall(onEvict, undefined, values[i], keys[i], reason);
  }
}

// Formats the entries that have not expired, up to options.maxArrayLength of
// them, as util.inspect() formats a Map.
function inspectCache(name, size, cache, state, depth, options, inspect) {
  if (depth < 0) return options.stylize(`[${name}]`, 'special');
  const opts = {
    ...options,
    depth: options.depth == null ? null : options.depth - 1,
  };
  const max = options.maxArrayLength ?? 100;
  const output = [];
  const iterator = new CacheIterator(cache, state, kEntries);
  let count = 0;
  let slot;
  while ((slot = iteratorAdvance(iterator)) !== 0) {
    if (count++ >= max) continue;
    const key = inspect(state.key(cache, slot), opts);
    const value = inspect(state.value(cache, slot), opts);
    ArrayPrototypePush(output, `${key} => ${value}`);
  }
  if (count === 0) return `${name}(${size}) {}`;
  if (count > max) {
    const more = count - max;
    ArrayPrototypePush(output, `... ${more} more item${more > 1 ? 's' : ''}`);
  }
  return `${name}(${size}) { ${ArrayPrototypeJoin(output, ', ')} }`;
}

// Iteration follows the rules for Map iterators as far as the order of each
// cache allows. An iterator walks the list in one direction: LRUCache from
// the head (most recently used) to the tail, SieveCache from the tail
// (oldest) to the head. In that direction, stamps decrease (LRUCache) or
// increase (SieveCache), so the entries that the iterator has not visited yet
// are exactly those whose stamp is past the stamp of the entry it returned
// last. `sign` turns both into increasing order.
//
// The iterator remembers the slot it returned last and the slot after it,
// with their stamps. When the next slot still holds the same entry, it is the
// next entry to visit, because entries are only ever added at the head (so
// nothing can be added between the two). Otherwise, when the last slot still
// holds the same entry, the next entry is the one after it. Only when both
// were removed (or moved) does the iterator search for the first entry that
// it has not visited, from the far end of the list, which visits only
// entries that it has not visited yet.
//
// Expired entries are skipped, but not removed: iterating never changes the
// cache.
let iteratorAdvance;

class CacheIterator {
  #cache;
  #state;
  #kind = 0;
  // Slot 0 is the sentinel, whose stamp is always 0, so before the first
  // call to next() the iterator continues after the sentinel.
  #last = 0;
  #lastStamp = 0;
  #ahead = 0;
  #aheadStamp = 0;
  #bound = -Infinity;

  constructor(cache, state, kind) {
    this.#cache = cache;
    this.#state = state;
    this.#kind = kind;
  }

  // Returns the slot of the next entry, or 0 when the iterator is done.
  #advance() {
    const cache = this.#cache;
    if (cache === undefined) return 0;
    const state = this.#state;
    const sign = state.sign;
    for (;;) {
      const stamps = state.stamps(cache);
      const step = state.step(cache);
      const ahead = this.#ahead;
      let slot;
      if (ahead !== 0 && stamps[ahead] === this.#aheadStamp) {
        slot = ahead;
      } else if (stamps[this.#last] === this.#lastStamp) {
        slot = step[this.#last];
      } else {
        const back = state.back(cache);
        const bound = this.#bound;
        slot = 0;
        for (let x = back[0]; x !== 0 && sign * stamps[x] > bound; x = back[x]) {
          slot = x;
        }
      }
      if (slot === 0) {
        this.#cache = undefined;
        return 0;
      }
      const stamp = stamps[slot];
      this.#last = slot;
      this.#lastStamp = stamp;
      this.#bound = sign * stamp;
      const next = step[slot];
      this.#ahead = next;
      this.#aheadStamp = stamps[next];
      if (!state.expired(cache, slot)) return slot;
    }
  }

  /**
   * @returns {{ value: any, done: boolean }}
   */
  next() {
    const slot = this.#advance();
    if (slot === 0) return { value: undefined, done: true };
    const cache = this.#cache;
    const state = this.#state;
    let value;
    if (this.#kind === kKeys) {
      value = state.key(cache, slot);
    } else if (this.#kind === kValues) {
      value = state.value(cache, slot);
    } else {
      value = [state.key(cache, slot), state.value(cache, slot)];
    }
    return { value, done: false };
  }

  static {
    iteratorAdvance = (iterator) => iterator.#advance();
  }
}

setupIteratorClass(CacheIterator, 'Cache Iterator');

// Accessors for the private state of each class, set in their static blocks.
let lruCacheState;
let sieveCacheState;

/**
 * A map with a bounded number of entries. When it is full, adding an entry
 * removes the least recently used one.
 */
class LRUCache {
  #map = new SafeMap();
  #keys;
  #values;
  #next;
  #prev;
  #stamps;
  #expires;
  #clock = 0;
  #free = 0;
  // The highest slot that has been used since the cache was last cleared.
  #used = 0;
  #size = 0;
  #capacity = 0;
  #ttl = 0;
  #onEvict;

  /**
   * @param {{
   *   capacity: number,
   *   ttl?: number,
   *   onEvict?: (value: any, key: any, reason: string) => void,
   * }} options
   */
  constructor(options) {
    const { capacity, ttl, onEvict } = validateCacheOptions(options);
    this.#capacity = capacity;
    this.#ttl = ttl;
    this.#onEvict = onEvict;
    const slots = MathMin(capacity + 1, kInitialSlots);
    this.#keys = allocateArray(slots);
    this.#values = allocateArray(slots);
    this.#next = new Int32Array(slots);
    this.#prev = new Int32Array(slots);
    this.#stamps = new Float64Array(slots);
    if (ttl !== Infinity) this.#expires = new Float64Array(slots);
  }

  /**
   * The number of entries, including expired entries that have not been
   * removed yet.
   * @type {number}
   */
  get size() {
    return this.#size;
  }

  /**
   * The maximum number of entries.
   * @type {number}
   */
  get capacity() {
    return this.#capacity;
  }

  #grow() {
    const length = this.#next.length;
    const slots = MathMin(length * 2, this.#capacity + 1);
    const keys = this.#keys;
    const values = this.#values;
    for (let i = length; i < slots; i++) {
      ArrayPrototypePush(keys, undefined);
      ArrayPrototypePush(values, undefined);
    }
    const next = new Int32Array(slots);
    TypedArrayPrototypeSet(next, this.#next);
    this.#next = next;
    const prev = new Int32Array(slots);
    TypedArrayPrototypeSet(prev, this.#prev);
    this.#prev = prev;
    const stamps = new Float64Array(slots);
    TypedArrayPrototypeSet(stamps, this.#stamps);
    this.#stamps = stamps;
    if (this.#expires !== undefined) {
      const expires = new Float64Array(slots);
      TypedArrayPrototypeSet(expires, this.#expires);
      this.#expires = expires;
    }
  }

  #setExpiry(slot, ttl) {
    let expires = this.#expires;
    if (ttl === Infinity) {
      if (expires !== undefined) expires[slot] = 0;
      return;
    }
    if (expires === undefined) {
      expires = this.#expires = new Float64Array(this.#next.length);
    }
    expires[slot] = now() + ttl;
  }

  #isExpired(slot) {
    const expires = this.#expires;
    if (expires === undefined) return false;
    const time = expires[slot];
    return time !== 0 && time <= now();
  }

  // Unlinks an entry and frees its slot.
  #remove(slot) {
    const keys = this.#keys;
    const values = this.#values;
    const next = this.#next;
    const prev = this.#prev;
    this.#map.delete(keys[slot]);
    const after = next[slot];
    const before = prev[slot];
    next[before] = after;
    prev[after] = before;
    keys[slot] = undefined;
    values[slot] = undefined;
    this.#stamps[slot] = 0;
    if (this.#expires !== undefined) this.#expires[slot] = 0;
    next[slot] = this.#free;
    this.#free = slot;
    this.#size--;
  }

  // Removes an expired entry and calls onEvict.
  #expire(slot) {
    const key = this.#keys[slot];
    const value = this.#values[slot];
    this.#remove(slot);
    if (this.#onEvict !== undefined) {
      FunctionPrototypeCall(this.#onEvict, undefined, value, key, 'expire');
    }
  }

  #moveToFront(slot) {
    const next = this.#next;
    const prev = this.#prev;
    const after = next[slot];
    const before = prev[slot];
    next[before] = after;
    prev[after] = before;
    const head = next[0];
    next[slot] = head;
    prev[head] = slot;
    prev[slot] = 0;
    next[0] = slot;
    this.#stamps[slot] = ++this.#clock;
  }

  /**
   * Returns the value of an entry and marks it as the most recently used.
   * @param {any} key
   * @returns {any} The value, or undefined when there is no such entry.
   */
  get(key) {
    const slot = this.#map.get(key);
    if (slot === undefined) return undefined;
    if (this.#expires !== undefined && this.#isExpired(slot)) {
      this.#expire(slot);
      return undefined;
    }
    if (this.#next[0] !== slot) this.#moveToFront(slot);
    return this.#values[slot];
  }

  /**
   * Returns the value of an entry without marking it as used.
   * @param {any} key
   * @returns {any} The value, or undefined when there is no such entry.
   */
  peek(key) {
    const slot = this.#map.get(key);
    if (slot === undefined) return undefined;
    if (this.#expires !== undefined && this.#isExpired(slot)) {
      this.#expire(slot);
      return undefined;
    }
    return this.#values[slot];
  }

  /**
   * Returns whether the cache has an entry for a key, without marking it as
   * used.
   * @param {any} key
   * @returns {boolean}
   */
  has(key) {
    const slot = this.#map.get(key);
    if (slot === undefined) return false;
    if (this.#expires !== undefined && this.#isExpired(slot)) {
      this.#expire(slot);
      return false;
    }
    return true;
  }

  /**
   * Adds or replaces an entry and marks it as the most recently used. When
   * the cache is full, the least recently used entry is removed first.
   * @param {any} key
   * @param {any} value
   * @param {{ ttl?: number }} [options]
   * @returns {LRUCache}
   */
  set(key, value, options) {
    const ttl = resolveTtl(options, this.#ttl);
    if (key === 0) key = 0;  // Normalize -0, as Map does.
    let slot = this.#map.get(key);
    let evictedKey;
    let evictedValue;
    let reason;
    if (slot !== undefined) {
      if (this.#expires === undefined || !this.#isExpired(slot)) {
        const old = this.#values[slot];
        this.#values[slot] = value;
        this.#setExpiry(slot, ttl);
        if (this.#next[0] !== slot) this.#moveToFront(slot);
        if (this.#onEvict !== undefined && !sameValueZero(old, value)) {
          FunctionPrototypeCall(this.#onEvict, undefined, old, key, 'set');
        }
        return this;
      }
      evictedKey = key;
      evictedValue = this.#values[slot];
      reason = 'expire';
      this.#remove(slot);
    } else if (this.#size === this.#capacity) {
      const tail = this.#prev[0];
      evictedKey = this.#keys[tail];
      evictedValue = this.#values[tail];
      reason = this.#isExpired(tail) ? 'expire' : 'evict';
      this.#remove(tail);
    }
    slot = this.#free;
    if (slot !== 0) {
      this.#free = this.#next[slot];
    } else {
      slot = ++this.#used;
      if (slot === this.#next.length) this.#grow();
    }
    this.#keys[slot] = key;
    this.#values[slot] = value;
    this.#map.set(key, slot);
    const next = this.#next;
    const head = next[0];
    next[slot] = head;
    this.#prev[head] = slot;
    this.#prev[slot] = 0;
    next[0] = slot;
    this.#stamps[slot] = ++this.#clock;
    this.#setExpiry(slot, ttl);
    this.#size++;
    if (reason !== undefined && this.#onEvict !== undefined) {
      FunctionPrototypeCall(this.#onEvict, undefined,
                            evictedValue, evictedKey, reason);
    }
    return this;
  }

  /**
   * Removes an entry.
   * @param {any} key
   * @returns {boolean} Whether an entry that had not expired was removed.
   */
  delete(key) {
    const slot = this.#map.get(key);
    if (slot === undefined) return false;
    if (this.#expires !== undefined && this.#isExpired(slot)) {
      this.#expire(slot);
      return false;
    }
    const value = this.#values[slot];
    key = this.#keys[slot];
    this.#remove(slot);
    if (this.#onEvict !== undefined) {
      FunctionPrototypeCall(this.#onEvict, undefined, value, key, 'delete');
    }
    return true;
  }

  /** Removes all entries. */
  clear() {
    if (this.#size === 0) return;
    const onEvict = this.#onEvict;
    let keys;
    let values;
    if (onEvict !== undefined) {
      keys = [];
      values = [];
      const next = this.#next;
      for (let slot = next[0]; slot !== 0; slot = next[slot]) {
        ArrayPrototypePush(keys, this.#keys[slot]);
        ArrayPrototypePush(values, this.#values[slot]);
      }
    }
    this.#reset();
    if (onEvict !== undefined) callOnEvict(onEvict, keys, values, 'clear');
  }

  #reset() {
    const used = this.#used;
    const keys = this.#keys;
    const values = this.#values;
    for (let slot = 1; slot <= used; slot++) {
      keys[slot] = undefined;
      values[slot] = undefined;
    }
    // Slots after used are still clear.
    TypedArrayPrototypeFill(this.#stamps, 0, 0, used + 1);
    if (this.#expires !== undefined) {
      TypedArrayPrototypeFill(this.#expires, 0, 0, used + 1);
    }
    this.#map.clear();
    this.#next[0] = 0;
    this.#prev[0] = 0;
    this.#free = 0;
    this.#used = 0;
    this.#size = 0;
  }

  /**
   * Removes all expired entries.
   * @returns {number} The number of entries removed.
   */
  prune() {
    const expires = this.#expires;
    if (expires === undefined || this.#size === 0) return 0;
    const time = now();
    const next = this.#next;
    const onEvict = this.#onEvict;
    const keys = [];
    const values = [];
    let count = 0;
    for (let slot = next[0]; slot !== 0;) {
      const after = next[slot];
      const expiry = expires[slot];
      if (expiry !== 0 && expiry <= time) {
        if (onEvict !== undefined) {
          ArrayPrototypePush(keys, this.#keys[slot]);
          ArrayPrototypePush(values, this.#values[slot]);
        }
        this.#remove(slot);
        count++;
      }
      slot = after;
    }
    if (onEvict !== undefined) callOnEvict(onEvict, keys, values, 'expire');
    return count;
  }

  /**
   * Calls callback(value, key, cache) for each entry, from the most to the
   * least recently used. Does not mark the entries as used.
   * @param {Function} callback
   * @param {any} [thisArg]
   */
  forEach(callback, thisArg) {
    validateFunction(callback, 'callback');
    const iterator = new CacheIterator(this, lruCacheState, kEntries);
    let slot;
    while ((slot = iteratorAdvance(iterator)) !== 0) {
      FunctionPrototypeCall(callback, thisArg,
                            this.#values[slot], this.#keys[slot], this);
    }
  }

  /** @returns {Iterator<any>} The keys, from most to least recently used. */
  keys() {
    return new CacheIterator(this, lruCacheState, kKeys);
  }

  /** @returns {Iterator<any>} The values, from most to least recently used. */
  values() {
    return new CacheIterator(this, lruCacheState, kValues);
  }

  /**
   * @returns {Iterator<[any, any]>} [key, value] pairs, from most to least
   *   recently used.
   */
  entries() {
    return new CacheIterator(this, lruCacheState, kEntries);
  }

  [customInspectSymbol](depth, options, inspect) {
    return inspectCache('LRUCache', this.#size, this, lruCacheState,
                        depth, options, inspect);
  }

  static {
    // Not __proto__: null, which would put the object in dictionary mode,
    // where V8 cannot inline the accessors.
    lruCacheState = {
      sign: -1,
      step: (cache) => cache.#next,
      back: (cache) => cache.#prev,
      stamps: (cache) => cache.#stamps,
      key: (cache, slot) => cache.#keys[slot],
      value: (cache, slot) => cache.#values[slot],
      expired: (cache, slot) => cache.#isExpired(slot),
    };
  }
}

defineMethodAlias(LRUCache, SymbolIterator, 'entries');
setToStringTag(LRUCache, 'LRUCache');

/**
 * A map with a bounded number of entries that uses the SIEVE eviction
 * algorithm. Entries are kept in insertion order with a visited bit each. A
 * hit only sets the bit. When the cache is full, a hand moves from the oldest
 * entry towards the newest, clearing set bits, and removes the first entry
 * whose bit is not set. The hand stays where it stopped for the next
 * eviction, and starts again from the oldest entry when it passes the newest.
 */
class SieveCache {
  #map = new SafeMap();
  #keys;
  #values;
  #next;
  #prev;
  #stamps;
  #visited;
  #expires;
  #clock = 0;
  #free = 0;
  #used = 0;
  #size = 0;
  // The next slot that the hand examines, or 0 to start at the tail.
  #hand = 0;
  #capacity = 0;
  #ttl = 0;
  #onEvict;

  /**
   * @param {{
   *   capacity: number,
   *   ttl?: number,
   *   onEvict?: (value: any, key: any, reason: string) => void,
   * }} options
   */
  constructor(options) {
    const { capacity, ttl, onEvict } = validateCacheOptions(options);
    this.#capacity = capacity;
    this.#ttl = ttl;
    this.#onEvict = onEvict;
    const slots = MathMin(capacity + 1, kInitialSlots);
    this.#keys = allocateArray(slots);
    this.#values = allocateArray(slots);
    this.#next = new Int32Array(slots);
    this.#prev = new Int32Array(slots);
    this.#stamps = new Float64Array(slots);
    this.#visited = new Uint8Array(slots);
    if (ttl !== Infinity) this.#expires = new Float64Array(slots);
  }

  /**
   * The number of entries, including expired entries that have not been
   * removed yet.
   * @type {number}
   */
  get size() {
    return this.#size;
  }

  /**
   * The maximum number of entries.
   * @type {number}
   */
  get capacity() {
    return this.#capacity;
  }

  #grow() {
    const length = this.#next.length;
    const slots = MathMin(length * 2, this.#capacity + 1);
    const keys = this.#keys;
    const values = this.#values;
    for (let i = length; i < slots; i++) {
      ArrayPrototypePush(keys, undefined);
      ArrayPrototypePush(values, undefined);
    }
    const next = new Int32Array(slots);
    TypedArrayPrototypeSet(next, this.#next);
    this.#next = next;
    const prev = new Int32Array(slots);
    TypedArrayPrototypeSet(prev, this.#prev);
    this.#prev = prev;
    const stamps = new Float64Array(slots);
    TypedArrayPrototypeSet(stamps, this.#stamps);
    this.#stamps = stamps;
    const visited = new Uint8Array(slots);
    TypedArrayPrototypeSet(visited, this.#visited);
    this.#visited = visited;
    if (this.#expires !== undefined) {
      const expires = new Float64Array(slots);
      TypedArrayPrototypeSet(expires, this.#expires);
      this.#expires = expires;
    }
  }

  #setExpiry(slot, ttl) {
    let expires = this.#expires;
    if (ttl === Infinity) {
      if (expires !== undefined) expires[slot] = 0;
      return;
    }
    if (expires === undefined) {
      expires = this.#expires = new Float64Array(this.#next.length);
    }
    expires[slot] = now() + ttl;
  }

  #isExpired(slot) {
    const expires = this.#expires;
    if (expires === undefined) return false;
    const time = expires[slot];
    return time !== 0 && time <= now();
  }

  #remove(slot) {
    const keys = this.#keys;
    const values = this.#values;
    const next = this.#next;
    const prev = this.#prev;
    this.#map.delete(keys[slot]);
    const after = next[slot];
    const before = prev[slot];
    next[before] = after;
    prev[after] = before;
    // The hand moves on to the next newer entry.
    if (this.#hand === slot) this.#hand = before;
    keys[slot] = undefined;
    values[slot] = undefined;
    this.#stamps[slot] = 0;
    this.#visited[slot] = 0;
    if (this.#expires !== undefined) this.#expires[slot] = 0;
    next[slot] = this.#free;
    this.#free = slot;
    this.#size--;
  }

  #expire(slot) {
    const key = this.#keys[slot];
    const value = this.#values[slot];
    this.#remove(slot);
    if (this.#onEvict !== undefined) {
      FunctionPrototypeCall(this.#onEvict, undefined, value, key, 'expire');
    }
  }

  // Moves the hand to the entry to evict and returns its slot.
  #sieve() {
    const prev = this.#prev;
    const visited = this.#visited;
    let hand = this.#hand;
    if (hand === 0) hand = prev[0];
    while (visited[hand] !== 0) {
      visited[hand] = 0;
      hand = prev[hand];
      if (hand === 0) hand = prev[0];
    }
    this.#hand = hand;
    return hand;
  }

  /**
   * Returns the value of an entry and marks it as visited.
   * @param {any} key
   * @returns {any} The value, or undefined when there is no such entry.
   */
  get(key) {
    const slot = this.#map.get(key);
    if (slot === undefined) return undefined;
    if (this.#expires !== undefined && this.#isExpired(slot)) {
      this.#expire(slot);
      return undefined;
    }
    this.#visited[slot] = 1;
    return this.#values[slot];
  }

  /**
   * Returns the value of an entry without marking it as visited.
   * @param {any} key
   * @returns {any} The value, or undefined when there is no such entry.
   */
  peek(key) {
    const slot = this.#map.get(key);
    if (slot === undefined) return undefined;
    if (this.#expires !== undefined && this.#isExpired(slot)) {
      this.#expire(slot);
      return undefined;
    }
    return this.#values[slot];
  }

  /**
   * Returns whether the cache has an entry for a key, without marking it as
   * visited.
   * @param {any} key
   * @returns {boolean}
   */
  has(key) {
    const slot = this.#map.get(key);
    if (slot === undefined) return false;
    if (this.#expires !== undefined && this.#isExpired(slot)) {
      this.#expire(slot);
      return false;
    }
    return true;
  }

  /**
   * Adds an entry as the newest, or replaces the value of an entry and marks
   * it as visited. When the cache is full, an entry is evicted first.
   * @param {any} key
   * @param {any} value
   * @param {{ ttl?: number }} [options]
   * @returns {SieveCache}
   */
  set(key, value, options) {
    const ttl = resolveTtl(options, this.#ttl);
    if (key === 0) key = 0;  // Normalize -0, as Map does.
    let slot = this.#map.get(key);
    let evictedKey;
    let evictedValue;
    let reason;
    if (slot !== undefined) {
      if (this.#expires === undefined || !this.#isExpired(slot)) {
        const old = this.#values[slot];
        this.#values[slot] = value;
        this.#setExpiry(slot, ttl);
        this.#visited[slot] = 1;
        if (this.#onEvict !== undefined && !sameValueZero(old, value)) {
          FunctionPrototypeCall(this.#onEvict, undefined, old, key, 'set');
        }
        return this;
      }
      evictedKey = key;
      evictedValue = this.#values[slot];
      reason = 'expire';
      this.#remove(slot);
    } else if (this.#size === this.#capacity) {
      const victim = this.#sieve();
      evictedKey = this.#keys[victim];
      evictedValue = this.#values[victim];
      reason = this.#isExpired(victim) ? 'expire' : 'evict';
      this.#remove(victim);
    }
    slot = this.#free;
    if (slot !== 0) {
      this.#free = this.#next[slot];
    } else {
      slot = ++this.#used;
      if (slot === this.#next.length) this.#grow();
    }
    this.#keys[slot] = key;
    this.#values[slot] = value;
    this.#map.set(key, slot);
    const next = this.#next;
    const head = next[0];
    next[slot] = head;
    this.#prev[head] = slot;
    this.#prev[slot] = 0;
    next[0] = slot;
    this.#stamps[slot] = ++this.#clock;
    this.#setExpiry(slot, ttl);
    this.#size++;
    if (reason !== undefined && this.#onEvict !== undefined) {
      FunctionPrototypeCall(this.#onEvict, undefined,
                            evictedValue, evictedKey, reason);
    }
    return this;
  }

  /**
   * Removes an entry.
   * @param {any} key
   * @returns {boolean} Whether an entry that had not expired was removed.
   */
  delete(key) {
    const slot = this.#map.get(key);
    if (slot === undefined) return false;
    if (this.#expires !== undefined && this.#isExpired(slot)) {
      this.#expire(slot);
      return false;
    }
    const value = this.#values[slot];
    key = this.#keys[slot];
    this.#remove(slot);
    if (this.#onEvict !== undefined) {
      FunctionPrototypeCall(this.#onEvict, undefined, value, key, 'delete');
    }
    return true;
  }

  /** Removes all entries. */
  clear() {
    if (this.#size === 0) return;
    const onEvict = this.#onEvict;
    let keys;
    let values;
    if (onEvict !== undefined) {
      keys = [];
      values = [];
      const prev = this.#prev;
      for (let slot = prev[0]; slot !== 0; slot = prev[slot]) {
        ArrayPrototypePush(keys, this.#keys[slot]);
        ArrayPrototypePush(values, this.#values[slot]);
      }
    }
    this.#reset();
    if (onEvict !== undefined) callOnEvict(onEvict, keys, values, 'clear');
  }

  #reset() {
    const used = this.#used;
    const keys = this.#keys;
    const values = this.#values;
    for (let slot = 1; slot <= used; slot++) {
      keys[slot] = undefined;
      values[slot] = undefined;
    }
    // Slots after used are still clear.
    TypedArrayPrototypeFill(this.#stamps, 0, 0, used + 1);
    TypedArrayPrototypeFill(this.#visited, 0, 0, used + 1);
    if (this.#expires !== undefined) {
      TypedArrayPrototypeFill(this.#expires, 0, 0, used + 1);
    }
    this.#map.clear();
    this.#next[0] = 0;
    this.#prev[0] = 0;
    this.#free = 0;
    this.#used = 0;
    this.#size = 0;
    this.#hand = 0;
  }

  /**
   * Removes all expired entries.
   * @returns {number} The number of entries removed.
   */
  prune() {
    const expires = this.#expires;
    if (expires === undefined || this.#size === 0) return 0;
    const time = now();
    const prev = this.#prev;
    const onEvict = this.#onEvict;
    const keys = [];
    const values = [];
    let count = 0;
    for (let slot = prev[0]; slot !== 0;) {
      const before = prev[slot];
      const expiry = expires[slot];
      if (expiry !== 0 && expiry <= time) {
        if (onEvict !== undefined) {
          ArrayPrototypePush(keys, this.#keys[slot]);
          ArrayPrototypePush(values, this.#values[slot]);
        }
        this.#remove(slot);
        count++;
      }
      slot = before;
    }
    if (onEvict !== undefined) callOnEvict(onEvict, keys, values, 'expire');
    return count;
  }

  /**
   * Calls callback(value, key, cache) for each entry, from the oldest to the
   * newest. Does not mark the entries as visited.
   * @param {Function} callback
   * @param {any} [thisArg]
   */
  forEach(callback, thisArg) {
    validateFunction(callback, 'callback');
    const iterator = new CacheIterator(this, sieveCacheState, kEntries);
    let slot;
    while ((slot = iteratorAdvance(iterator)) !== 0) {
      FunctionPrototypeCall(callback, thisArg,
                            this.#values[slot], this.#keys[slot], this);
    }
  }

  /** @returns {Iterator<any>} The keys, from oldest to newest. */
  keys() {
    return new CacheIterator(this, sieveCacheState, kKeys);
  }

  /** @returns {Iterator<any>} The values, from oldest to newest. */
  values() {
    return new CacheIterator(this, sieveCacheState, kValues);
  }

  /** @returns {Iterator<[any, any]>} [key, value] pairs, oldest to newest. */
  entries() {
    return new CacheIterator(this, sieveCacheState, kEntries);
  }

  [customInspectSymbol](depth, options, inspect) {
    return inspectCache('SieveCache', this.#size, this, sieveCacheState,
                        depth, options, inspect);
  }

  static {
    // Not __proto__: null, which would put the object in dictionary mode,
    // where V8 cannot inline the accessors.
    sieveCacheState = {
      sign: 1,
      step: (cache) => cache.#prev,
      back: (cache) => cache.#next,
      stamps: (cache) => cache.#stamps,
      key: (cache, slot) => cache.#keys[slot],
      value: (cache, slot) => cache.#values[slot],
      expired: (cache, slot) => cache.#isExpired(slot),
    };
  }
}

defineMethodAlias(SieveCache, SymbolIterator, 'entries');
setToStringTag(SieveCache, 'SieveCache');

module.exports = {
  LRUCache,
  SieveCache,
};
