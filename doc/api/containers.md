# Containers

<!--introduced_in=REPLACEME-->

The `node:containers/*` modules provide collection data structures that
applications commonly implement for themselves. Each structure has its own
module, and each module is documented in its own section with its own
stability index. Enable the modules with [`--experimental-containers`][].

The modules are only available under the `node:` scheme. Loading a module
emits an `ExperimentalWarning`.

The implementation is shared with the [`@nodejs/containers`][] package,
which provides the same modules to versions of Node.js without them.

| Module                       | Data structures                         |
| ---------------------------- | --------------------------------------- |
| `node:containers/ringbuffer` | Double-ended queues and bounded windows |
| `node:containers/cache`      | LRU and SIEVE caches                    |

The modules follow these conventions:

* Keys and values are compared with the [SameValueZero][] algorithm, as in
  {Map} and {Set}, unless a section says otherwise.
* Containers that can be iterated have `keys()`, `values()`, `entries()`,
  `forEach()` and `[Symbol.iterator]()` methods, and iterate as {Map} does.
  An iterator is live: items added before it reaches the end are visited,
  and items removed before it reaches them are not. Once an iterator has
  returned `done: true`, it stays done. Iterators inherit from
  `Iterator.prototype`, so the iterator helpers such as `map()` and
  `toArray()` are available.
* The size of a container is its `size` property.
* Classes with a `Float64` prefix only accept numbers, and store them
  unboxed, so the garbage collector does not need to visit the items they
  hold.
* Structures that are much faster when they cannot change are built from a
  mutable container with a `freeze()` method, or with a static `from()`
  method, and return a separate frozen class.

## Ring buffers

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/containers/ringbuffer.js -->

The `node:containers/ringbuffer` module provides double-ended queues stored in
a circular buffer. Adding or removing an item at either end, and reading or
writing an item by index, take constant time. Use a ring buffer instead of an
array that is used as a queue, where `array.shift()` takes time proportional
to the length of the array.

```mjs
import { RingBuffer } from 'node:containers/ringbuffer';

const queue = new RingBuffer();
queue.push('a');
queue.push('b');
console.log(queue.shift()); // 'a'
```

```cjs
const { RingBuffer } = require('node:containers/ringbuffer');

const queue = new RingBuffer();
queue.push('a');
queue.push('b');
console.log(queue.shift()); // 'a'
```

A ring buffer with a `capacity` holds at most that many items. By default,
adding an item to a full buffer removes the item at the other end, which keeps
a window of the most recent items:

```mjs
import { Float64RingBuffer } from 'node:containers/ringbuffer';

const latencies = new Float64RingBuffer({ capacity: 3 });
for (const ms of [12, 15, 11, 30]) latencies.push(ms);
console.log(latencies.toArray()); // [ 15, 11, 30 ]
```

```cjs
const { Float64RingBuffer } = require('node:containers/ringbuffer');

const latencies = new Float64RingBuffer({ capacity: 3 });
for (const ms of [12, 15, 11, 30]) latencies.push(ms);
console.log(latencies.toArray()); // [ 15, 11, 30 ]
```

When items are only ever added at the back, a [`SlidingWindow`][] keeps such a
window with less work per item.

### Class: `RingBuffer`

<!-- YAML
added: REPLACEME
-->

A double-ended queue that can hold any value.

#### `new RingBuffer([options])`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `capacity` {number} The maximum number of items, an integer from `1` to
    `2 ** 30`. **Default:** `Infinity`, which means that the buffer grows as
    needed.
  * `overflow` {string} What happens when an item is added to a buffer that
    holds `capacity` items. With `'overwrite'`, the item at the other end is
    removed. With `'throw'`, an [`ERR_INVALID_STATE`][] error is thrown.
    **Default:** `'overwrite'`.

#### Static method: `RingBuffer.from(iterable[, options])`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable}
* `options` {Object} As for [`new RingBuffer()`][].
* Returns: {RingBuffer}

Creates a ring buffer and pushes each item of `iterable` into it.

#### `ringBuffer.at(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {number} A negative index counts back from the back of the buffer.
* Returns: {any} The item, or `undefined` when `index` is out of range.

The index is converted as by [`Array.prototype.at()`][].

#### `ringBuffer.capacity`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The maximum number of items, or `Infinity`.

#### `ringBuffer.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all items.

#### `ringBuffer.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[index, item]` pairs, from front to back.

#### `ringBuffer.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `item` {any}
  * `index` {number}
  * `ringBuffer` {RingBuffer}
* `thisArg` {any}

Calls `callback` for each item, from front to back.

#### `ringBuffer.includes(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {boolean}

#### `ringBuffer.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The indices of the items.

#### `ringBuffer.pop()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The item at the back, or `undefined` when the buffer is
  empty.

Removes the item at the back and returns it.

#### `ringBuffer.push(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {number} The new size.

Adds `value` at the back.

#### `ringBuffer.set(index, value)`

<!-- YAML
added: REPLACEME
-->

* `index` {number} A negative index counts back from the back of the buffer.
* `value` {any}

Replaces the item at `index`. Throws [`ERR_OUT_OF_RANGE`][] when `index` is
out of range.

#### `ringBuffer.shift()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The item at the front, or `undefined` when the buffer is
  empty.

Removes the item at the front and returns it.

#### `ringBuffer.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of items.

#### `ringBuffer.toArray()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Array} The items, from front to back.

#### `ringBuffer.trimBack(count)`

<!-- YAML
added: REPLACEME
-->

* `count` {integer}
* Returns: {integer} The number of items removed.

Removes up to `count` items from the back.

#### `ringBuffer.trimFront(count)`

<!-- YAML
added: REPLACEME
-->

* `count` {integer}
* Returns: {integer} The number of items removed.

Removes up to `count` items from the front. This is faster than calling
`shift()` `count` times.

#### `ringBuffer.unshift(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {number} The new size.

Adds `value` at the front.

#### `ringBuffer.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The items, from front to back.

`ringBuffer[Symbol.iterator]()` is the same function.

### Class: `Float64RingBuffer`

<!-- YAML
added: REPLACEME
-->

A ring buffer of numbers, stored in a {Float64Array}. It has the same methods
and options as [`RingBuffer`][], but `push()`, `unshift()` and `set()` throw
[`ERR_INVALID_ARG_TYPE`][] for a value that is not a number, and it has a
`toFloat64Array()` method.

#### `float64RingBuffer.toFloat64Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Float64Array} A copy of the items, from front to back.

### Class: `SlidingWindow`

<!-- YAML
added: REPLACEME
-->

The most recent items pushed, up to a fixed capacity. Pushing an item into a
full window removes the oldest item. Items can only be added at the back, and
are only removed when they are pushed out or the window is cleared, so
`push()` does less work than on a [`RingBuffer`][] with a `capacity`. Use a
`SlidingWindow` to keep the last _n_ samples, events or log lines.

```mjs
import { SlidingWindow } from 'node:containers/ringbuffer';

const recent = new SlidingWindow({ capacity: 3 });
for (const line of ['a', 'b', 'c', 'd']) recent.push(line);
console.log(recent.toArray()); // [ 'b', 'c', 'd' ]
console.log(recent.at(-1)); // 'd'
```

```cjs
const { SlidingWindow } = require('node:containers/ringbuffer');

const recent = new SlidingWindow({ capacity: 3 });
for (const line of ['a', 'b', 'c', 'd']) recent.push(line);
console.log(recent.toArray()); // [ 'b', 'c', 'd' ]
console.log(recent.at(-1)); // 'd'
```

Index `0` is the oldest item. Iterators and `forEach()` are live, as for
{Map}: an item that is pushed out before an iterator reaches it is not
visited.

#### `new SlidingWindow(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `capacity` {number} The maximum number of items, an integer from `1` to
    `2 ** 30`. Required.

The storage grows as items are added, up to `capacity` slots.

#### Static method: `SlidingWindow.from(iterable, options)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable}
* `options` {Object} As for [`new SlidingWindow()`][].
* Returns: {SlidingWindow}

Creates a window and pushes each item of `iterable` into it, so that it holds
the last `capacity` items.

#### `slidingWindow.at(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {number} A negative index counts back from the newest item.
* Returns: {any} The item, or `undefined` when `index` is out of range.

The index is converted as by [`Array.prototype.at()`][].

#### `slidingWindow.capacity`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The maximum number of items.

#### `slidingWindow.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all items.

#### `slidingWindow.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[index, item]` pairs, from oldest to newest.

#### `slidingWindow.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `item` {any}
  * `index` {number}
  * `slidingWindow` {SlidingWindow}
* `thisArg` {any}

Calls `callback` for each item, from oldest to newest.

#### `slidingWindow.includes(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {boolean}

#### `slidingWindow.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The indices of the items.

#### `slidingWindow.push(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {number} The new size.

Adds `value` as the newest item. When the window is full, the oldest item is
removed.

#### `slidingWindow.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of items.

#### `slidingWindow.toArray()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Array} The items, from oldest to newest.

#### `slidingWindow.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The items, from oldest to newest.

`slidingWindow[Symbol.iterator]()` is the same function.

## Caches

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/containers/cache.js -->

The `node:containers/cache` module provides maps that hold at most a fixed
number of entries. When a cache is full, adding an entry first removes
(evicts) another one. [`LRUCache`][] evicts the least recently used entry.
[`SieveCache`][] uses the [SIEVE][] algorithm, which often keeps more of the
entries that are used again, and makes a hit cheaper because it does not
reorder anything. Both classes have the same methods and options.

```mjs
import { LRUCache } from 'node:containers/cache';

const cache = new LRUCache({ capacity: 2 });
cache.set('a', 1).set('b', 2);
cache.get('a');
cache.set('c', 3); // Evicts 'b', the least recently used entry.
console.log(cache.has('b')); // false
console.log([...cache.keys()]); // [ 'c', 'a' ]
```

```cjs
const { LRUCache } = require('node:containers/cache');

const cache = new LRUCache({ capacity: 2 });
cache.set('a', 1).set('b', 2);
cache.get('a');
cache.set('c', 3); // Evicts 'b', the least recently used entry.
console.log(cache.has('b')); // false
console.log([...cache.keys()]); // [ 'c', 'a' ]
```

Entries can expire after a time to live (`ttl`), given in milliseconds for
the whole cache or for each entry. Expiry is measured with a monotonic clock
and checked lazily: an expired entry stays in the cache, and counts towards
`size` and `capacity`, until `get()`, `peek()`, `has()`, `set()` or
`delete()` is called with its key, it is evicted, or `prune()` is called.
Iteration skips expired entries but does not remove them. A cache in which no
entry has a `ttl` does not read the clock.

```mjs
import { SieveCache } from 'node:containers/cache';

const sessions = new SieveCache({
  capacity: 10_000,
  ttl: 60_000,
  onEvict(session, id, reason) {
    console.log(`session ${id} removed: ${reason}`);
  },
});
sessions.set('id1', { user: 'alice' });
sessions.set('id2', { user: 'bob' }, { ttl: 5_000 });
```

```cjs
const { SieveCache } = require('node:containers/cache');

const sessions = new SieveCache({
  capacity: 10_000,
  ttl: 60_000,
  onEvict(session, id, reason) {
    console.log(`session ${id} removed: ${reason}`);
  },
});
sessions.set('id1', { user: 'alice' });
sessions.set('id2', { user: 'bob' }, { ttl: 5_000 });
```

The `onEvict` option is called as `onEvict(value, key, reason)`, with `this`
set to `undefined`, each time a value leaves the cache. `reason` is one of:

* `'evict'`: the entry was evicted to make room for a new entry.
* `'expire'`: the entry had expired. This is reported when an expired entry
  is found by `get()`, `peek()`, `has()`, `set()`, `delete()` or `prune()`,
  or is evicted.
* `'delete'`: the entry was removed with `delete()`.
* `'set'`: `set()` replaced the value of the entry with a different value.
  It is not called when the new value is the same as the old value, as by
  the [SameValueZero][] algorithm.
* `'clear'`: the entry was removed with `clear()`. It is called for each
  entry, in iteration order, after all entries have been removed.

`onEvict` is called after the cache has been fully updated, for example
after the new entry that caused an eviction has been added, so it can use
the cache, including to add or remove entries. When it throws, the
exception is propagated to the caller, and the cache stays consistent; when
`clear()` or `prune()` remove several entries, `onEvict` is not called for
the entries after the one for which it threw.

Iteration never counts as a use of an entry and never changes the cache. An
iterator is live, as for a {Map}, with these differences in order:

* An `LRUCache` iterates from the most to the least recently used entry. An
  entry that is added, or that is used with `get()` or `set()`, moves to the
  front, which the iterator has already passed, so it is not visited (again)
  by an iterator that has started. Calling `cache.get(key)` for each entry
  in a loop over the cache visits each entry once.
* A `SieveCache` iterates from the oldest to the newest entry. Entries do not
  move, so the rules are exactly those of a {Map}: entries added before the
  iterator reaches the end are visited.

In both, entries that are removed before the iterator reaches them are not
visited.

### Class: `LRUCache`

<!-- YAML
added: REPLACEME
-->

A cache that evicts the least recently used entry. `get()` and `set()` count
as uses; `peek()`, `has()` and iteration do not. `get()`, `peek()`,
`has()`, `set()` and `delete()` take constant time.

#### `new LRUCache(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `capacity` {integer} The maximum number of entries, from `1` to
    `2 ** 30`. Memory is allocated as entries are added, not up front.
  * `ttl` {number} The number of milliseconds after which an entry expires,
    from when it was last set. A number greater than `0`. **Default:**
    `Infinity`, which means that entries do not expire.
  * `onEvict` {Function} Called when a value leaves the cache.
    * `value` {any}
    * `key` {any}
    * `reason` {string} `'evict'`, `'expire'`, `'delete'`, `'set'` or
      `'clear'`.

#### `lruCache.capacity`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The maximum number of entries.

#### `lruCache.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all entries.

#### `lruCache.delete(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean} `true` when an entry that had not expired was removed.

#### `lruCache.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[key, value]` pairs, from the most to the least
  recently used.

`lruCache[Symbol.iterator]()` is the same function.

#### `lruCache.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any}
  * `cache` {LRUCache}
* `thisArg` {any}

Calls `callback` for each entry, from the most to the least recently used.

#### `lruCache.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {any} The value, or `undefined` when there is no entry for `key`
  or it has expired.

Marks the entry as the most recently used. Reading an entry does not extend
its `ttl`.

#### `lruCache.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean} `true` when there is an entry for `key` that has not
  expired.

Does not mark the entry as used.

#### `lruCache.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys, from the most to the least recently used.

#### `lruCache.peek(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {any} The value, or `undefined` when there is no entry for `key`
  or it has expired.

Does not mark the entry as used.

#### `lruCache.prune()`

<!-- YAML
added: REPLACEME
-->

* Returns: {integer} The number of entries removed.

Removes all expired entries. This takes time proportional to the size of the
cache.

#### `lruCache.set(key, value[, options])`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* `options` {Object}
  * `ttl` {number} The number of milliseconds after which the entry expires,
    a number greater than `0`, or `Infinity`. **Default:** the `ttl` of the
    cache.
* Returns: {LRUCache} The cache.

Adds an entry, or replaces the value of an entry, and marks it as the most
recently used. The `ttl` of the entry starts again. When the cache is full
and has no entry for `key`, the least recently used entry is evicted first.

#### `lruCache.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of entries, including expired entries that have not been removed
yet.

#### `lruCache.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, from the most to the least recently used.

### Class: `SieveCache`

<!-- YAML
added: REPLACEME
-->

A cache that uses the [SIEVE][] eviction algorithm. It has the same methods,
properties and options as [`LRUCache`][], with these differences.

The entries are kept in the order in which they were added, and each has a
visited bit. `get()` and `set()` on an existing entry only set its bit,
without moving it; `peek()`, `has()` and iteration do not. A new entry is
added as the newest, with its bit clear. To evict an entry, a hand moves from
where it stopped last time (at first, the oldest entry) towards newer
entries, clearing the bits that are set, and evicts the first entry whose
bit is clear. When the hand passes the newest entry, it continues from the
oldest. After an eviction, and when the entry at the hand is deleted, the
hand moves to the next newer entry. Evictions take amortized constant time,
because each bit that the hand clears was set by a use.

#### `new SieveCache(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object} As for [`new LRUCache()`][].

#### `sieveCache.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[key, value]` pairs, from the oldest to the newest.

`sieveCache[Symbol.iterator]()` is the same function.

#### `sieveCache.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any}
  * `cache` {SieveCache}
* `thisArg` {any}

Calls `callback` for each entry, from the oldest to the newest.

#### `sieveCache.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {any} The value, or `undefined` when there is no entry for `key`
  or it has expired.

Sets the visited bit of the entry.

#### `sieveCache.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys, from the oldest to the newest.

#### `sieveCache.set(key, value[, options])`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* `options` {Object} As for [`lruCache.set()`][].
* Returns: {SieveCache} The cache.

Adds an entry as the newest, or replaces the value of an entry and sets its
visited bit without moving it. The `ttl` of the entry starts again. When the
cache is full and has no entry for `key`, an entry is evicted first.

#### `sieveCache.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, from the oldest to the newest.

[SIEVE]: https://www.usenix.org/conference/nsdi24/presentation/zhang-yazhuo
[SameValueZero]: https://tc39.es/ecma262/#sec-samevaluezero
[`--experimental-containers`]: cli.md#--experimental-containers
[`@nodejs/containers`]: https://github.com/jasnell/node-containers
[`Array.prototype.at()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/at
[`ERR_INVALID_ARG_TYPE`]: errors.md#err_invalid_arg_type
[`ERR_INVALID_STATE`]: errors.md#err_invalid_state
[`ERR_OUT_OF_RANGE`]: errors.md#err_out_of_range
[`LRUCache`]: #class-lrucache
[`RingBuffer`]: #class-ringbuffer
[`SieveCache`]: #class-sievecache
[`SlidingWindow`]: #class-slidingwindow
[`lruCache.set()`]: #lrucachesetkey-value-options
[`new LRUCache()`]: #new-lrucacheoptions
[`new RingBuffer()`]: #new-ringbufferoptions
[`new SlidingWindow()`]: #new-slidingwindowoptions
