# Structures

<!--introduced_in=REPLACEME-->

The `node:structures/*` modules provide collection data structures that
applications commonly implement for themselves. Each structure has its own
module, and each module is documented in its own section with its own
stability index. Enable the modules with [`--experimental-structures`][].

The modules are only available under the `node:` scheme. Loading a module
emits an `ExperimentalWarning`.

The implementation is shared with the [`@nodejs/structures`][] package,
which provides the same modules to versions of Node.js without them.

| Module                        | Data structures                            |
| ----------------------------- | ------------------------------------------ |
| `node:structures/ringbuffer`  | Double-ended queues and bounded windows    |
| `node:structures/cache`       | LRU and SIEVE caches                       |
| `node:structures/range`       | Fenwick, segment and interval trees        |
| `node:structures/heap`        | Priority queues                            |
| `node:structures/disjointset` | Disjoint sets (union-find)                 |
| `node:structures/channel`     | Asynchronous channels                      |
| `node:structures/persistent`  | Persistent (immutable) maps and sets       |
| `node:structures/sortedmap`   | Sorted maps and sets                       |
| `node:structures/linkedlist`  | Doubly linked lists                        |
| `node:structures/pool`        | Object pools                               |
| `node:structures/multimap`    | Multimaps, bidirectional maps and counters |
| `node:structures/bitset`      | Sets of small integers                     |
| `node:structures/filter`      | Bloom and binary fuse filters              |
| `node:structures/sketch`      | HyperLogLog and Count-Min sketches         |
| `node:structures/trie`        | Prefix trees and pattern matching          |

The modules follow these conventions:

* Keys and values are compared with the [SameValueZero][] algorithm, as in
  {Map} and {Set}, unless a section says otherwise.
* Structures that can be iterated have `keys()`, `values()`, `entries()`,
  `forEach()` and `[Symbol.iterator]()` methods, and iterate as {Map} does.
  An iterator is live: items added before it reaches the end are visited,
  and items removed before it reaches them are not. Once an iterator has
  returned `done: true`, it stays done. Iterators inherit from
  `Iterator.prototype`, so the iterator helpers such as `map()` and
  `toArray()` are available.
* The size of a structure is its `size` property.
* Classes with a `Float64` prefix only accept numbers, and store them
  unboxed, so the garbage collector does not need to visit the items they
  hold.
* Structures that are much faster when they cannot change are built from a
  mutable structure with a `freeze()` method, or with a static `from()`
  method, and return a separate frozen class.

## Choosing a data structure

Use {Array}, {Map} and {Set} when they do what is needed. The structures
are for cases where they are slow, use too much memory, or need code around
them that is easy to get wrong. Each structure makes some operations fast at
the cost of others, so the sections below compare structures that solve
similar problems, and list the guarantees in which they differ.

### Structures by use case

| To                                                              | Use                                                                  | Instead of                                     |
| --------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| Queue items first in, first out, or add and remove at both ends | [`RingBuffer`][]                                                     | An array with `shift()` or `unshift()`         |
| Keep the last _n_ items, such as samples or log lines           | [`SlidingWindow`][]                                                  | An array with `push()` and `shift()`           |
| Queue or keep a window of numbers                               | [`Float64RingBuffer`][]                                              | A [`RingBuffer`][] of numbers                  |
| Remove or move items in the middle of a sequence                | [`LinkedList`][]                                                     | An array with `splice()`, or linked objects    |
| Take items in priority order                                    | [`PriorityQueue`][], [`Float64PriorityQueue`][]                      | An array that is kept sorted                   |
| Change the priority of queued keys                              | [`IndexedPriorityQueue`][]                                           | Removing and re-adding keys                    |
| Pass values between asynchronous producers and consumers        | [`Channel`][]                                                        | Arrays of values and of pending promises       |
| Keep a bounded number of entries, evicting old ones             | [`LRUCache`][], [`SieveCache`][]                                     | A {Map} with hand-written eviction             |
| Find keys in sorted order, by rank or in a range                | [`SortedMap`][], [`SortedSet`][]                                     | Sorting the keys of a {Map}, or a sorted array |
| Find string keys by prefix                                      | [`Trie`][], [`FrozenTrie`][]                                         | Calling `startsWith()` on every key            |
| Find the pattern with wildcards that matches a path or topic    | [`PatternTrie`][]                                                    | Testing every pattern or regular expression    |
| Keep old versions, or share state that must not change          | [`PersistentMap`][], [`PersistentSet`][]                             | Copying a {Map} or an object on every change   |
| Map a key to several values                                     | [`MultiMap`][]                                                       | A {Map} of arrays                              |
| Map a key to a set of distinct values                           | [`SetMultiMap`][]                                                    | A {Map} of {Set}s                              |
| Look up a one-to-one mapping in both directions                 | [`BiMap`][]                                                          | Two {Map}s kept in step                        |
| Count occurrences of keys                                       | [`Counter`][]                                                        | A {Map} of counts                              |
| Hold a dense set of small non-negative integers                 | [`BitSet`][]                                                         | A {Set} of numbers                             |
| Group items that are transitively connected                     | [`DisjointSet`][], [`KeyedDisjointSet`][]                            | Merging arrays or sets of members              |
| Sum ranges of numbers that change                               | [`FenwickTree`][]                                                    | Summing the range each time                    |
| Combine ranges of values that change, such as a minimum         | [`SegmentTree`][], [`Float64SegmentTree`][]                          | Looping over the range each time               |
| Find the intervals that overlap a range or contain a point      | [`IntervalTree`][]                                                   | Testing every interval                         |
| Skip expensive lookups of keys that are not present             | [`BloomFilter`][], [`CountingBloomFilter`][], [`BinaryFuseFilter`][] | A {Set} of every key                           |
| Count distinct keys in fixed memory                             | [`HyperLogLog`][]                                                    | A {Set} of every key                           |
| Estimate how often keys occur in fixed memory                   | [`CountMinSketch`][]                                                 | A {Map} of counts                              |
| Reuse objects that are expensive to create                      | [`ObjectPool`][]                                                     | Creating a new object each time                |

### Similar structures compared

#### Queues, windows and lists

| Structure       | Adds at     | Removes from     | Read by index  | Bounded  | When full                             |
| --------------- | ----------- | ---------------- | -------------- | -------- | ------------------------------------- |
| `RingBuffer`    | Both ends   | Both ends        | Yes            | Optional | Removes from the other end, or throws |
| `SlidingWindow` | Back        | Front, when full | Yes            | Always   | Removes the oldest item               |
| `LinkedList`    | Anywhere    | Anywhere         | No (by handle) | No       | –                                     |
| `PriorityQueue` | By priority | First in order   | No             | No       | –                                     |
| `Channel`       | Back        | Front            | No             | Optional | `send()` waits                        |

A [`RingBuffer`][] is the general-purpose choice. A [`SlidingWindow`][] can
only add at the back, so it skips the checks that a `RingBuffer` needs to grow
or to remove from either end, and pushing into a full window is faster. A
[`LinkedList`][] is the only one that removes or moves an item in the middle in
constant time, through the handle that inserting it returned. A [`Channel`][]
is asynchronous: producers and consumers wait for each other instead of
failing.

#### Maps

| Structure       | Keys                                               | Equality            | Iteration order             | Find a key  | Changes            |
| --------------- | -------------------------------------------------- | ------------------- | --------------------------- | ----------- | ------------------ |
| {Map}           | Any                                                | SameValueZero       | Insertion                   | Constant    | In place           |
| `SortedMap`     | Numbers, strings or bigints, or any with `compare` | `<`, or `compare()` | Sorted                      | Logarithmic | In place           |
| `Trie`          | Strings                                            | UTF-16 code units   | Code-unit order             | Key length  | In place           |
| `PatternTrie`   | Strings, with wildcards that match paths           | UTF-16 code units   | Insertion                   | Path length | In place           |
| `PersistentMap` | Any                                                | SameValueZero       | Hash order                  | Logarithmic | Returns a new map  |
| `LRUCache`      | Any                                                | SameValueZero       | Most to least recently used | Constant    | In place, evicting |
| `SieveCache`    | Any                                                | SameValueZero       | Oldest to newest            | Constant    | In place, evicting |

A {Map} is the fastest for looking up exact keys. Use a [`SortedMap`][] when
keys are needed in order, a [`Trie`][] when keys are found by prefix, a
[`PatternTrie`][] when the keys are patterns, such as routes, that are
matched against paths, and a [`PersistentMap`][] when old versions must stay
unchanged. Between the caches, an [`LRUCache`][] evicts strictly by recency,
and a [`SieveCache`][] makes a hit cheaper and often keeps more of the entries
that are used again.

#### Ranges

[`FenwickTree`][] only computes sums of numbers, and can also find the first
index at which a running sum reaches a target. [`Float64SegmentTree`][]
computes sums, minimums or maximums of numbers. A [`SegmentTree`][] combines
any values with any associative function, which is slower because the
function is called at each step. All three hold a fixed number of values,
and update a value and answer a query in logarithmic time. An
[`IntervalTree`][] holds a changing collection of intervals instead of values
at indices.

#### Sets of integers

A [`BitSet`][] takes one bit for each integer up to the largest one it holds,
and combines sets 32 integers at a time. It is smaller and faster than a
{Set} when the integers are dense, and larger when a few integers are spread
over a wide range. A [`DisjointSet`][] does not record membership but which
integers are connected.

#### Probabilistic structures

| Structure             | Answers                     | Error                                                                      | Keys added later | Delete | Merge |
| --------------------- | --------------------------- | -------------------------------------------------------------------------- | ---------------- | ------ | ----- |
| `BloomFilter`         | Is a key present?           | False positives, set by size                                               | Yes              | No     | Yes   |
| `CountingBloomFilter` | Is a key present?           | False positives, set by size                                               | Yes              | Yes    | Yes   |
| `BinaryFuseFilter`    | Is a key present?           | False positives, about 0.39%                                               | No               | No     | No    |
| `HyperLogLog`         | How many distinct keys?     | About 1.04 / √(2 \*\* `precision`)                                         | Yes              | No     | Yes   |
| `CountMinSketch`      | How often does a key occur? | Overestimates by at most `epsilon` × `total`, with probability 1 - `delta` | Yes              | No     | Yes   |

These structures store bits derived from hashes of the keys instead of the
keys, so they take a fixed amount of memory however many keys are added, can't
be iterated, and give approximate answers. A filter never reports a key that
was added as absent. When the keys are known in advance, a
[`BinaryFuseFilter`][] is smaller and faster than a [`BloomFilter`][].

### Guarantees

#### Exact and approximate results

All structures give exact results except the filters, which can report false
positives, and the sketches, which estimate. A [`FenwickTree`][] keeps partial
sums, so its sums of numbers that are not integers can differ by rounding from
summing the values in order.

#### Key equality

Keys and values are compared with [SameValueZero][], except in these
structures:

* A [`SortedMap`][] or [`SortedSet`][] compares keys with `<` and `>`, or with
  its `compare` function, and treats keys that compare equal as the same key.
* A [`Trie`][] or a [`PatternTrie`][] only accepts strings, and compares them
  by UTF-16 code units.
* Filters and sketches accept strings, numbers, bigints and
  {ArrayBufferView}s, and treat keys of different types as different keys.
* A [`PriorityQueue`][] without a `compare` function accepts numbers, bigints
  and strings.
* A [`DisjointSet`][] and a [`BitSet`][] hold integers.

#### Iteration

Most structures iterate as {Map} does, but in their own order, and some can't
follow changes:

| Structure                                          | Order                                    | Live                              |
| -------------------------------------------------- | ---------------------------------------- | --------------------------------- |
| `RingBuffer`, `SlidingWindow`, `LinkedList`        | Front to back                            | Yes                               |
| `MultiMap`, `BiMap`, `Counter`, `KeyedDisjointSet` | Keys in insertion order                  | Yes                               |
| `SetMultiMap`                                      | Keys in insertion order                  | Yes                               |
| `PatternTrie`                                      | Patterns in insertion order              | Yes                               |
| `LRUCache`                                         | Most to least recently used              | Yes                               |
| `SieveCache`                                       | Oldest to newest                         | Yes                               |
| `SortedMap`, `SortedSet`, `IntervalTree`           | Sorted                                   | Yes, after the last item returned |
| `Trie`                                             | UTF-16 code-unit order                   | Yes, after the current position   |
| `BitSet`                                           | Ascending                                | Yes, after the current position   |
| `FenwickTree`, `SegmentTree`, `Float64SegmentTree` | By index                                 | Values are read when reached      |
| `PriorityQueue` and the other priority queues      | Unspecified; `drain()` in priority order | No: throws if the queue changes   |
| `DisjointSet` and `KeyedDisjointSet` `groups()`    | Unspecified                              | No: a snapshot                    |
| `PersistentMap`, `PersistentSet`, `FrozenTrie`     | Fixed for each map                       | Never changes                     |

An iterator of a [`LinkedList`][] or a [`MultiMap`][] that is paused while more
than 8192 items are removed (or, in a list, moved) throws
[`ERR_INVALID_STATE`][]. An [`ObjectPool`][], the filters, the sketches and
the [`PersistentMapBuilder`][] and [`PersistentSetBuilder`][] can't be
iterated.

#### Changes

[`PersistentMap`][], [`PersistentSet`][], [`FrozenTrie`][] and
[`BinaryFuseFilter`][] can't change after they are created, so they can be
shared freely. Every other structure changes in place.

When a function that a structure calls throws, the structures differ:

* A [`SortedMap`][] or [`SortedSet`][] is left unchanged.
* A [`PriorityQueue`][] holds the right items, but possibly in the wrong order.
* A [`SegmentTree`][] is left in an inconsistent state.
* An [`LRUCache`][] or [`SieveCache`][] is consistent, and the exception from
  `onEvict` is propagated.

#### Memory

* Classes with a `Float64` prefix, and a [`FenwickTree`][], store numbers
  unboxed. A [`LinkedList`][], a [`DisjointSet`][] and a [`BitSet`][] keep their
  structure in typed arrays. The garbage collector does not need to visit any
  of these, apart from the values of a `LinkedList`.
* A [`SlidingWindow`][] and a cache hold at most a number of items set when
  they are created, as do a [`RingBuffer`][] with a `capacity` and a
  [`Channel`][] with a finite one. A filter or a sketch takes a fixed amount of
  memory, however many keys are added.
* An expired cache entry stays in the cache, and counts towards its
  `capacity`, until a method is called with its key, it is evicted, or
  `prune()` is called.

#### Sharing between threads

Filters and sketches can be serialized with `toUint8Array()` and recreated
with `fromUint8Array()`. Filters and sketches with the same parameters can be
merged with `merge()`, except a [`BinaryFuseFilter`][]. The hashes of filters
and sketches are not cryptographic: with the default `seed`, someone who
controls the keys can choose keys that collide.

## Ring buffers

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/ringbuffer.js -->

The `node:structures/ringbuffer` module provides double-ended queues stored in
a circular buffer. Adding or removing an item at either end, and reading or
writing an item by index, take constant time. Use a ring buffer instead of an
array that is used as a queue, where `array.shift()` takes time proportional
to the length of the array.

```mjs
import { RingBuffer } from 'node:structures/ringbuffer';

const queue = new RingBuffer();
queue.push('a');
queue.push('b');
console.log(queue.shift()); // 'a'
```

```cjs
const { RingBuffer } = require('node:structures/ringbuffer');

const queue = new RingBuffer();
queue.push('a');
queue.push('b');
console.log(queue.shift()); // 'a'
```

A ring buffer with a `capacity` holds at most that many items. By default,
adding an item to a full buffer removes the item at the other end, which keeps
a window of the most recent items:

```mjs
import { Float64RingBuffer } from 'node:structures/ringbuffer';

const latencies = new Float64RingBuffer({ capacity: 3 });
for (const ms of [12, 15, 11, 30]) latencies.push(ms);
console.log(latencies.toArray()); // [ 15, 11, 30 ]
```

```cjs
const { Float64RingBuffer } = require('node:structures/ringbuffer');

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
import { SlidingWindow } from 'node:structures/ringbuffer';

const recent = new SlidingWindow({ capacity: 3 });
for (const line of ['a', 'b', 'c', 'd']) recent.push(line);
console.log(recent.toArray()); // [ 'b', 'c', 'd' ]
console.log(recent.at(-1)); // 'd'
```

```cjs
const { SlidingWindow } = require('node:structures/ringbuffer');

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

<!-- source_link=lib/structures/cache.js -->

The `node:structures/cache` module provides maps that hold at most a fixed
number of entries. When a cache is full, adding an entry first removes
(evicts) another one. [`LRUCache`][] evicts the least recently used entry.
[`SieveCache`][] uses the [SIEVE][] algorithm, which often keeps more of the
entries that are used again, and makes a hit cheaper because it does not
reorder anything. Both classes have the same methods and options.

```mjs
import { LRUCache } from 'node:structures/cache';

const cache = new LRUCache({ capacity: 2 });
cache.set('a', 1).set('b', 2);
cache.get('a');
cache.set('c', 3); // Evicts 'b', the least recently used entry.
console.log(cache.has('b')); // false
console.log([...cache.keys()]); // [ 'c', 'a' ]
```

```cjs
const { LRUCache } = require('node:structures/cache');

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
import { SieveCache } from 'node:structures/cache';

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
const { SieveCache } = require('node:structures/cache');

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

## Range queries

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/range.js -->

The `node:structures/range` module provides structures that answer questions
about ranges of values faster than looping over them:

* [`FenwickTree`][] keeps sums of a sequence of numbers. Changing a number
  and computing the sum of a range both take O(log n) time, and it can find
  where a running total reaches a target, for picking an item at random in
  proportion to its weight.
* [`SegmentTree`][] combines a range of values with any associative
  function, such as a minimum or a greatest common divisor, in O(log n)
  time. [`Float64SegmentTree`][] does the same for sums, minimums and
  maximums of numbers, without calling a function for each step.
* [`IntervalTree`][] holds intervals of numbers, such as time ranges, and
  finds the intervals that overlap an interval or contain a point in
  O(log n + k) time for k results.

```mjs
import { FenwickTree, IntervalTree } from 'node:structures/range';

const weights = FenwickTree.from([5, 1, 4]);
const total = weights.prefixSum(weights.size);
// Picks 0, 1 or 2 with probabilities 0.5, 0.1 and 0.4.
const index = weights.upperBound(Math.random() * total);

const bookings = new IntervalTree({ bounds: 'half-open' });
bookings.add(9, 11, 'Alice');
bookings.add(10, 12, 'Bob');
for (const [start, end, name] of bookings.overlapping(11, 13)) {
  console.log(start, end, name); // 10 12 'Bob'
}
```

```cjs
const { FenwickTree, IntervalTree } = require('node:structures/range');

const weights = FenwickTree.from([5, 1, 4]);
const total = weights.prefixSum(weights.size);
// Picks 0, 1 or 2 with probabilities 0.5, 0.1 and 0.4.
const index = weights.upperBound(Math.random() * total);

const bookings = new IntervalTree({ bounds: 'half-open' });
bookings.add(9, 11, 'Alice');
bookings.add(10, 12, 'Bob');
for (const [start, end, name] of bookings.overlapping(11, 13)) {
  console.log(start, end, name); // 10 12 'Bob'
}
```

A `FenwickTree`, `SegmentTree` or `Float64SegmentTree` has a fixed number of
values, at the indices from `0` to `size - 1`. Ranges of indices are given as
a `start` index, which is included, and an `end` index, which is not. An
index that is not an integer in range throws [`ERR_OUT_OF_RANGE`][], or
[`ERR_INVALID_ARG_TYPE`][] when it is not a number. Iterating over one of
these structures reads each value when the iterator reaches it.

### Class: `FenwickTree`

<!-- YAML
added: REPLACEME
-->

A Fenwick tree, or binary indexed tree, of finite numbers, stored in a
{Float64Array}. Values that are not finite numbers, and changes that would
make a value or a sum infinite, throw [`ERR_OUT_OF_RANGE`][].

Sums are computed from partial sums that are kept up to date as values
change, so they can differ from summing the values in order by rounding
errors, which grow as the values are changed. Use integers, or numbers of
similar magnitude, where exact sums matter.

#### `new FenwickTree(size)`

<!-- YAML
added: REPLACEME
-->

* `size` {integer} The number of values, from `0` to `2 ** 30`. All values
  start at `0`.

#### Static method: `FenwickTree.from(iterable)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} Finite numbers.
* Returns: {FenwickTree}

Creates a Fenwick tree that holds the numbers of `iterable`, in O(n) time.

#### `fenwickTree.add(index, delta)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer}
* `delta` {number}

Adds `delta` to the value at `index`, in O(log n) time.

#### `fenwickTree.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[index, value]` pairs.

#### `fenwickTree.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {number}
  * `index` {integer}
  * `fenwickTree` {FenwickTree}
* `thisArg` {any}

Calls `callback` for each value, in order of index.

#### `fenwickTree.get(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer}
* Returns: {number}

Returns the value at `index`, in O(1) time. The value is exact: it is not
computed from the partial sums.

#### `fenwickTree.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The indices.

#### `fenwickTree.lowerBound(target)`

<!-- YAML
added: REPLACEME
-->

* `target` {number}
* Returns: {integer}

Returns the smallest `index` for which `fenwickTree.prefixSum(index + 1)` is
greater than or equal to `target`, or `size` when there is none. Throws
[`ERR_INVALID_ARG_VALUE`][] when `target` is `NaN`.

While no value is negative, the running totals never decrease, and this takes
O(log n) time. While any value is negative, this takes O(n) time, but still
returns the smallest such index.

#### `fenwickTree.prefixSum(end)`

<!-- YAML
added: REPLACEME
-->

* `end` {integer} From `0` to `size`.
* Returns: {number}

Returns the sum of the values at the indices from `0` up to, but not
including, `end`, in O(log n) time.

#### `fenwickTree.set(index, value)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer}
* `value` {number}

Replaces the value at `index`, in O(log n) time.

#### `fenwickTree.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of values.

#### `fenwickTree.sum(start, end)`

<!-- YAML
added: REPLACEME
-->

* `start` {integer} From `0` to `end`.
* `end` {integer} From `0` to `size`.
* Returns: {number}

Returns the sum of the values at the indices from `start` up to, but not
including, `end`, in O(log n) time.

#### `fenwickTree.toArray()`

<!-- YAML
added: REPLACEME
-->

* Returns: {number\[]} The values.

#### `fenwickTree.toFloat64Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Float64Array} A copy of the values.

#### `fenwickTree.upperBound(target)`

<!-- YAML
added: REPLACEME
-->

* `target` {number}
* Returns: {integer}

Returns the smallest `index` for which `fenwickTree.prefixSum(index + 1)` is
greater than `target`, or `size` when there is none. It takes the same time
as [`fenwickTree.lowerBound()`][].

To pick an index at random in proportion to the values, call
`fenwickTree.upperBound(Math.random() * total)`, where `total` is
`fenwickTree.prefixSum(fenwickTree.size)`. Unlike `lowerBound()`, this never
picks an index whose value is `0`.

#### `fenwickTree.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, in order of index.

`fenwickTree[Symbol.iterator]()` is the same function.

### Class: `SegmentTree`

<!-- YAML
added: REPLACEME
-->

A segment tree that holds any values and combines them with a function.

The `combine` function must be associative: `combine(a, combine(b, c))` must
equal `combine(combine(a, b), c)`. It does not need to be commutative, as
values are always combined in order of index. `identity` must be a value for
which `combine(identity, x)` and `combine(x, identity)` both equal `x`. For
example, use `Math.min` with `Infinity`, or string concatenation with `''`.
`combine` is called without a `this` value. When it throws, the tree is left
in an inconsistent state.

```mjs
import { SegmentTree } from 'node:structures/range';

function gcd(a, b) {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}
const tree = SegmentTree.from([12, 18, 27, 9], { combine: gcd, identity: 0 });
console.log(tree.query(0, 2)); // 6
console.log(tree.query(1, 4)); // 9
```

```cjs
const { SegmentTree } = require('node:structures/range');

function gcd(a, b) {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}
const tree = SegmentTree.from([12, 18, 27, 9], { combine: gcd, identity: 0 });
console.log(tree.query(0, 2)); // 6
console.log(tree.query(1, 4)); // 9
```

#### `new SegmentTree(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `size` {integer} The number of values, from `0` to `2 ** 30`. All values
    start as `identity`.
  * `combine` {Function} Combines two values.
    * `a` {any}
    * `b` {any}
    * Returns: {any}
  * `identity` {any}

#### Static method: `SegmentTree.from(iterable, options)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable}
* `options` {Object}
  * `combine` {Function}
  * `identity` {any}
* Returns: {SegmentTree}

Creates a segment tree that holds the values of `iterable`, in O(n) time.

#### `segmentTree.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[index, value]` pairs.

#### `segmentTree.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `index` {integer}
  * `segmentTree` {SegmentTree}
* `thisArg` {any}

Calls `callback` for each value, in order of index.

#### `segmentTree.get(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer}
* Returns: {any}

Returns the value at `index`.

#### `segmentTree.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The indices.

#### `segmentTree.query(start, end)`

<!-- YAML
added: REPLACEME
-->

* `start` {integer} From `0` to `end`.
* `end` {integer} From `0` to `size`.
* Returns: {any}

Combines the values at the indices from `start` up to, but not including,
`end`, in order, calling `combine` O(log n) times. Returns `identity` without
calling `combine` when `start` equals `end`.

#### `segmentTree.set(index, value)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer}
* `value` {any}

Replaces the value at `index`, calling `combine` O(log n) times.

#### `segmentTree.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of values.

#### `segmentTree.toArray()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Array} The values.

#### `segmentTree.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, in order of index.

`segmentTree[Symbol.iterator]()` is the same function.

### Class: `Float64SegmentTree`

<!-- YAML
added: REPLACEME
-->

A segment tree of numbers, stored in a {Float64Array}, that computes sums,
minimums or maximums. It has the same methods as [`SegmentTree`][], but the
operation is built in rather than given as a function, `set()` throws
[`ERR_INVALID_ARG_TYPE`][] for a value that is not a number and
[`ERR_INVALID_ARG_VALUE`][] for `NaN`, and it has an `operation` property and
a `toFloat64Array()` method. Infinities are allowed.

The values start as the identity of the operation: `0` for `'sum'`,
`Infinity` for `'min'` and `-Infinity` for `'max'`, and `query()` returns the
identity for an empty range.

#### `new Float64SegmentTree(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `size` {integer} The number of values, from `0` to `2 ** 30`.
  * `operation` {string} One of `'sum'`, `'min'` or `'max'`.
    **Default:** `'sum'`.

#### Static method: `Float64SegmentTree.from(iterable[, options])`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} Numbers.
* `options` {Object}
  * `operation` {string} One of `'sum'`, `'min'` or `'max'`.
    **Default:** `'sum'`.
* Returns: {Float64SegmentTree}

Creates a segment tree that holds the numbers of `iterable`, in O(n) time.

#### `float64SegmentTree.operation`

<!-- YAML
added: REPLACEME
-->

* Type: {string} `'sum'`, `'min'` or `'max'`.

#### `float64SegmentTree.toFloat64Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Float64Array} A copy of the values.

### Class: `IntervalTree`

<!-- YAML
added: REPLACEME
-->

A collection of intervals of numbers, each with a value. An interval has a
`low` and a `high` bound, with `low <= high`. The bounds can be `-Infinity`
or `Infinity`, and a bound that is `NaN` throws [`ERR_INVALID_ARG_VALUE`][].
The same interval can be added more than once, with the same or different
values.

Whether intervals include their `high` bound is set by the `bounds` option,
and applies both to the intervals in the tree and to the intervals given to
[`intervalTree.overlapping()`][]:

* With `'closed'`, an interval includes both of its bounds, so `[1, 3]` and
  `[3, 5]` overlap, and `[4, 4]` contains the point `4`.
* With `'half-open'`, an interval includes `low` but not `high`, so `[1, 3)`
  and `[3, 5)` do not overlap, and an interval whose bounds are equal is
  empty: it neither overlaps anything nor contains any point.

Intervals are kept in order of `low`, then of `high`, then of when they were
added. Iteration, including the iterators returned by `overlapping()` and
`containing()`, is in this order. Iterators are live, but not quite as for
{Map}, because the intervals are sorted: an interval that is added before
the iterator reaches the end is visited if it sorts after the interval that
the iterator returned last, and an interval that is removed before the
iterator reaches it is not visited.

#### `new IntervalTree([options])`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `bounds` {string} `'closed'` or `'half-open'`. **Default:** `'closed'`.

#### Static method: `IntervalTree.from(iterable[, options])`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} `[low, high, value]` entries.
* `options` {Object} As for [`new IntervalTree()`][].
* Returns: {IntervalTree}

Creates an interval tree and adds each entry of `iterable` to it.

#### `intervalTree.add(low, high[, value])`

<!-- YAML
added: REPLACEME
-->

* `low` {number}
* `high` {number}
* `value` {any}
* Returns: {IntervalTree} The interval tree.

Adds the interval from `low` to `high` with `value`, in O(log n) time. An
interval that is already in the tree is added again. Throws
[`ERR_OUT_OF_RANGE`][] when `low` is greater than `high`.

#### `intervalTree.bounds`

<!-- YAML
added: REPLACEME
-->

* Type: {string} `'closed'` or `'half-open'`.

#### `intervalTree.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all intervals.

#### `intervalTree.containing(point)`

<!-- YAML
added: REPLACEME
-->

* `point` {number}
* Returns: {Iterator} `[low, high, value]` entries.

Returns the intervals that contain `point`. Finding each result takes
O(log n) time at most, and the whole query takes O(log n + k) time for k
results.

#### `intervalTree.delete(low, high[, value])`

<!-- YAML
added: REPLACEME
-->

* `low` {number}
* `high` {number}
* `value` {any}
* Returns: {boolean} Whether an interval was removed.

Removes the interval from `low` to `high` whose value is the same as `value`.
When there are several, removes the one that was added first. Finding it
takes time in proportion to the number of intervals from `low` to `high`.

#### `intervalTree.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[low, high, value]` entries.

`intervalTree[Symbol.iterator]()` is the same function.

#### `intervalTree.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `low` {number}
  * `high` {number}
  * `intervalTree` {IntervalTree}
* `thisArg` {any}

Calls `callback` for each interval, in order.

#### `intervalTree.has(low, high[, value])`

<!-- YAML
added: REPLACEME
-->

* `low` {number}
* `high` {number}
* `value` {any}
* Returns: {boolean}

Returns whether the tree holds the interval from `low` to `high` with a value
that is the same as `value`. With `value`, this takes time in proportion to
the number of intervals from `low` to `high`.

#### `intervalTree.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[low, high]` pairs.

#### `intervalTree.overlapping(low, high)`

<!-- YAML
added: REPLACEME
-->

* `low` {number}
* `high` {number}
* Returns: {Iterator} `[low, high, value]` entries.

Returns the intervals that overlap the interval from `low` to `high`, which
has the same kind of bounds as the intervals in the tree. The query takes
O(log n + k) time for k results. Throws [`ERR_OUT_OF_RANGE`][] when `low` is
greater than `high`.

#### `intervalTree.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of intervals.

#### `intervalTree.toArray()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Array} `[low, high, value]` entries, in order.

#### `intervalTree.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values of the intervals, in order.

## Priority queues

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/heap.js -->

The `node:structures/heap` module provides priority queues stored in an
implicit 4-ary heap. `pop()` removes the item that comes first in the order of
the queue. Adding an item and removing the first item take time proportional
to the logarithm of the size, and reading the first item takes constant time.
Use a priority queue instead of an array that is kept sorted, where adding an
item takes time proportional to the length of the array.

```mjs
import { PriorityQueue } from 'node:structures/heap';

const tasks = new PriorityQueue({
  compare: (a, b) => a.deadline - b.deadline,
});
tasks.push({ name: 'b', deadline: 20 });
tasks.push({ name: 'a', deadline: 10 });
console.log(tasks.pop().name); // 'a'
```

```cjs
const { PriorityQueue } = require('node:structures/heap');

const tasks = new PriorityQueue({
  compare: (a, b) => a.deadline - b.deadline,
});
tasks.push({ name: 'b', deadline: 20 });
tasks.push({ name: 'a', deadline: 10 });
console.log(tasks.pop().name); // 'a'
```

An [`IndexedPriorityQueue`][] holds keys with numeric priorities that can be
changed while the keys are queued, as in Dijkstra's shortest path algorithm:

```mjs
import { IndexedPriorityQueue } from 'node:structures/heap';

const queue = new IndexedPriorityQueue();
queue.set('a', 5).set('b', 3);
queue.set('a', 1); // Decreases the priority of 'a'.
console.log(queue.peekPriority()); // 1
console.log(queue.pop()); // 'a'
```

```cjs
const { IndexedPriorityQueue } = require('node:structures/heap');

const queue = new IndexedPriorityQueue();
queue.set('a', 5).set('b', 3);
queue.set('a', 1); // Decreases the priority of 'a'.
console.log(queue.peekPriority()); // 1
console.log(queue.pop()); // 'a'
```

A heap keeps its items in an order that changes whenever an item is added or
removed, so priority queues do not iterate as {Map} does:

* `values()`, `forEach()` and `[Symbol.iterator]()`, and the `keys()` and
  `entries()` methods of an [`IndexedPriorityQueue`][], visit the items in an
  unspecified order, without removing them. If the queue
  is modified before they are done, they throw [`ERR_INVALID_STATE`][]. An
  iterator that has returned `done: true` stays done.
* `drain()` returns an iterator that removes the items in priority order. It
  is live: items added before it is done are visited in priority order.

Items with equal priority come out in an unspecified order.

### Class: `PriorityQueue`

<!-- YAML
added: REPLACEME
-->

A priority queue that can hold any value, ordered by a comparator.

Without a `compare` option, the queue accepts numbers, bigints and strings,
and orders them in ascending natural order: numbers and bigints are compared
numerically with each other and come before all strings, and strings are
compared by UTF-16 code units, as with the `<` operator. Adding `NaN` throws
[`ERR_INVALID_ARG_VALUE`][], and adding any other value throws
[`ERR_INVALID_ARG_TYPE`][].

#### `new PriorityQueue([options])`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `compare` {Function} A function that is called with two items `a` and
    `b`, and returns a negative number when `a` comes before `b`, a positive
    number when `b` comes before `a`, and zero otherwise, as for
    [`Array.prototype.sort()`][]. With a comparator, the queue accepts any
    value. **Default:** the natural order described above.

`compare` must not modify the queue. If `compare` throws, the error is
propagated, and the queue holds the items that it would hold if the operation
had completed, but possibly in the wrong order.

#### Static method: `PriorityQueue.from(iterable[, options])`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable}
* `options` {Object} As for [`new PriorityQueue()`][].
* Returns: {PriorityQueue}

Creates a priority queue that holds the items of `iterable`. This takes time
proportional to the number of items, which is faster than pushing them one at
a time.

#### `priorityQueue.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all items.

#### `priorityQueue.drain()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator}

Returns an iterator that removes the first item and returns it on each call to
`next()`, until the queue is empty.

#### `priorityQueue.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any} The same as `value`, as for {Set}.
  * `priorityQueue` {PriorityQueue}
* `thisArg` {any}

Calls `callback` for each item, in an unspecified order. Throws
[`ERR_INVALID_STATE`][] if the queue is modified before it is done.

#### `priorityQueue.peek()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The first item, or `undefined` when the queue is empty.

#### `priorityQueue.pop()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The first item, or `undefined` when the queue is empty.

Removes the first item and returns it.

#### `priorityQueue.push(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {number} The new size.

Adds `value`.

#### `priorityQueue.pushPop(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {any} The item that was removed.

Adds `value` and then removes the first item, which can be `value` itself.
This is faster than `push()` followed by `pop()`, and does not modify the
queue when `value` comes first.

#### `priorityQueue.replace(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {any} The item that was removed, or `undefined` when the queue was
  empty.

Removes the first item and then adds `value`. This is faster than `pop()`
followed by `push()`.

#### `priorityQueue.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of items.

#### `priorityQueue.toArray()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Array} The items, in an unspecified order.

#### `priorityQueue.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The items, in an unspecified order.

`priorityQueue[Symbol.iterator]()` is the same function.

### Class: `Float64PriorityQueue`

<!-- YAML
added: REPLACEME
-->

A priority queue of numbers. The numbers are compared directly, without
calling a comparator. It has the same methods as
[`PriorityQueue`][], but `push()`, `pushPop()`, `replace()` and `from()`
throw [`ERR_INVALID_ARG_TYPE`][] for a value that is not a number and
[`ERR_INVALID_ARG_VALUE`][] for `NaN`, and it has a `toFloat64Array()`
method. `0` and `-0` are equal, and either can come out first.

#### `new Float64PriorityQueue([options])`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `order` {string} `'ascending'` to remove the smallest number first, or
    `'descending'` to remove the largest number first.
    **Default:** `'ascending'`.

#### Static method: `Float64PriorityQueue.from(iterable[, options])`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable}
* `options` {Object} As for [`new Float64PriorityQueue()`][].
* Returns: {Float64PriorityQueue}

#### `float64PriorityQueue.toFloat64Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Float64Array} A copy of the items, in an unspecified order.

### Class: `IndexedPriorityQueue`

<!-- YAML
added: REPLACEME
-->

A priority queue of unique keys, each with a numeric priority. Keys are
compared with [SameValueZero][], as in {Map}. The priority of a key that is
in the queue can be changed with `set()`, and a key can be removed with
`delete()`, both in time proportional to the logarithm of the size.

`pop()` returns the key. To also get its priority, call `peekPriority()`
before `pop()`. `entries()` and `drain()` return `[key, priority]` pairs.

#### `new IndexedPriorityQueue([options])`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `order` {string} `'ascending'` to remove the key with the smallest
    priority first, or `'descending'` to remove the key with the largest
    priority first. **Default:** `'ascending'`.

#### Static method: `IndexedPriorityQueue.from(entries[, options])`

<!-- YAML
added: REPLACEME
-->

* `entries` {Iterable} `[key, priority]` pairs.
* `options` {Object} As for [`new IndexedPriorityQueue()`][].
* Returns: {IndexedPriorityQueue}

Creates a queue that holds the keys of `entries`, in time proportional to the
number of entries. When a key appears more than once, its last priority is
used.

#### `indexedPriorityQueue.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all keys.

#### `indexedPriorityQueue.delete(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean} `true` if `key` was in the queue.

Removes `key`.

#### `indexedPriorityQueue.drain()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator}

Returns an iterator that removes the first key on each call to `next()`, and
returns it as a `[key, priority]` pair, until the queue is empty.

#### `indexedPriorityQueue.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[key, priority]` pairs, in an unspecified order.

`indexedPriorityQueue[Symbol.iterator]()` is the same function.

#### `indexedPriorityQueue.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `priority` {number}
  * `key` {any}
  * `indexedPriorityQueue` {IndexedPriorityQueue}
* `thisArg` {any}

Calls `callback` for each key, in an unspecified order. Throws
[`ERR_INVALID_STATE`][] if the queue is modified before it is done.

#### `indexedPriorityQueue.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {number|undefined} The priority of `key`, or `undefined` when
  `key` is not in the queue.

#### `indexedPriorityQueue.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean}

#### `indexedPriorityQueue.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys, in an unspecified order.

#### `indexedPriorityQueue.peek()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The first key, or `undefined` when the queue is empty.

#### `indexedPriorityQueue.peekPriority()`

<!-- YAML
added: REPLACEME
-->

* Returns: {number|undefined} The priority of the first key, or `undefined`
  when the queue is empty.

#### `indexedPriorityQueue.pop()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The first key, or `undefined` when the queue is empty.

Removes the first key and returns it.

#### `indexedPriorityQueue.set(key, priority)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `priority` {number} Any number other than `NaN`.
* Returns: {IndexedPriorityQueue} The queue.

Adds `key` with `priority`, or changes the priority of `key` when it is
already in the queue. Throws [`ERR_INVALID_ARG_TYPE`][] when `priority` is not
a number, and [`ERR_INVALID_ARG_VALUE`][] when it is `NaN`.

#### `indexedPriorityQueue.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of keys.

#### `indexedPriorityQueue.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The priorities, in an unspecified order.

## Disjoint sets

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/disjointset.js -->

The `node:structures/disjointset` module provides disjoint-set forests, also
known as union-find. A disjoint set partitions its elements into sets that
do not overlap. Merging two sets and finding the set of an element take
nearly constant amortized time. Use a disjoint set to find connected
components, to detect cycles in a graph, or to group items that are
transitively equivalent.

```mjs
import { DisjointSet } from 'node:structures/disjointset';

const set = new DisjointSet(4);
set.union(0, 1);
set.union(2, 3);
console.log(set.connected(0, 1)); // true
console.log(set.connected(1, 2)); // false
console.log(set.count); // 2
```

```cjs
const { DisjointSet } = require('node:structures/disjointset');

const set = new DisjointSet(4);
set.union(0, 1);
set.union(2, 3);
console.log(set.connected(0, 1)); // true
console.log(set.connected(1, 2)); // false
console.log(set.count); // 2
```

A [`KeyedDisjointSet`][] holds any values instead of integers:

```mjs
import { KeyedDisjointSet } from 'node:structures/disjointset';

const accounts = new KeyedDisjointSet();
accounts.union('alice@example.com', 'alice@example.org');
accounts.union('bob@example.com', 'bob@example.net');
console.log([...accounts.groups()]);
// [
//   [ 'alice@example.com', 'alice@example.org' ],
//   [ 'bob@example.com', 'bob@example.net' ]
// ]
```

```cjs
const { KeyedDisjointSet } = require('node:structures/disjointset');

const accounts = new KeyedDisjointSet();
accounts.union('alice@example.com', 'alice@example.org');
accounts.union('bob@example.com', 'bob@example.net');
console.log([...accounts.groups()]);
// [
//   [ 'alice@example.com', 'alice@example.org' ],
//   [ 'bob@example.com', 'bob@example.net' ]
// ]
```

Elements cannot be removed, and sets cannot be split.

`groups()` does not iterate as {Map} does: it takes a snapshot of the sets
when it is called, and later changes do not affect the iterator. Each call to
`next()` returns a new {Array}.

### Class: `DisjointSet`

<!-- YAML
added: REPLACEME
-->

A disjoint set of the integers from `0` to `size - 1`, stored in an
{Int32Array}. Methods that take an element throw [`ERR_INVALID_ARG_TYPE`][]
when it is not a number, and [`ERR_OUT_OF_RANGE`][] when it is not an integer
from `0` to `size - 1`.

#### `new DisjointSet([size])`

<!-- YAML
added: REPLACEME
-->

* `size` {integer} The number of elements, from `0` to `2 ** 30`. Each element
  starts in a set of its own. **Default:** `0`.

#### `disjointSet.add()`

<!-- YAML
added: REPLACEME
-->

* Returns: {integer} The new element, which is the previous `size`.

Adds an element in a set of its own.

#### `disjointSet.connected(a, b)`

<!-- YAML
added: REPLACEME
-->

* `a` {integer}
* `b` {integer}
* Returns: {boolean} `true` if `a` and `b` are in the same set.

#### `disjointSet.count`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of sets.

#### `disjointSet.find(x)`

<!-- YAML
added: REPLACEME
-->

* `x` {integer}
* Returns: {integer} The representative of the set that contains `x`.

Two elements are in the same set when they have the same representative. The
representative of a set can change when the set is merged with another set.

#### `disjointSet.groups()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} An {Array} of elements for each set.

The sets are ordered by their smallest element, and the elements of each set
are in ascending order. Takes time proportional to `size` when called.

#### `disjointSet.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of elements.

#### `disjointSet.sizeOf(x)`

<!-- YAML
added: REPLACEME
-->

* `x` {integer}
* Returns: {integer} The number of elements in the set that contains `x`.

#### `disjointSet.union(a, b)`

<!-- YAML
added: REPLACEME
-->

* `a` {integer}
* `b` {integer}
* Returns: {boolean} `false` if `a` and `b` were already in the same set.

Merges the set that contains `a` with the set that contains `b`.

### Class: `KeyedDisjointSet`

<!-- YAML
added: REPLACEME
-->

A disjoint set of any values. Keys are compared with [SameValueZero][], as in
{Map}.

#### `new KeyedDisjointSet([iterable])`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} Keys to add, each in a set of its own.

#### `keyedDisjointSet.add(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {KeyedDisjointSet} The disjoint set.

Adds `key` in a set of its own, unless it has already been added.

#### `keyedDisjointSet.connected(a, b)`

<!-- YAML
added: REPLACEME
-->

* `a` {any}
* `b` {any}
* Returns: {boolean} `true` if `a` and `b` have been added and are in the
  same set.

#### `keyedDisjointSet.count`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of sets.

#### `keyedDisjointSet.find(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {any} The representative key of the set that contains `key`, or
  `undefined` if `key` has not been added.

#### `keyedDisjointSet.groups()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} An {Array} of keys for each set.

The sets are ordered by the key of each set that was added first, and the keys
of each set are in insertion order.

#### `keyedDisjointSet.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean}

#### `keyedDisjointSet.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys, in insertion order.

The iterator is live, as for {Map}: keys added before it is done are visited.
`keyedDisjointSet[Symbol.iterator]()` is the same function.

#### `keyedDisjointSet.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of keys.

#### `keyedDisjointSet.sizeOf(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {integer} The number of keys in the set that contains `key`, or `0`
  if `key` has not been added.

#### `keyedDisjointSet.union(a, b)`

<!-- YAML
added: REPLACEME
-->

* `a` {any}
* `b` {any}
* Returns: {boolean} `false` if `a` and `b` were already in the same set.

Merges the set that contains `a` with the set that contains `b`. Keys that
have not been added are added first.

## Channels

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/channel.js -->

The `node:structures/channel` module provides an asynchronous queue that
passes values from producers to consumers, with backpressure. A channel
buffers up to `capacity` values. When the buffer is full, `send()` returns a
promise that waits until a consumer takes a value. When the buffer is empty,
`receive()` returns a promise that waits until a producer sends one. Each
value is received once, and waiting senders and receivers are served in the
order in which they started waiting.

```mjs
import { Channel } from 'node:structures/channel';

const jobs = new Channel({ capacity: 16 });

async function worker(name) {
  for await (const job of jobs) console.log(name, job);
}

const workers = [worker('a'), worker('b')];
for (let i = 0; i < 100; i++) await jobs.send(i);
jobs.close();
await Promise.all(workers);
```

```cjs
const { Channel } = require('node:structures/channel');

const jobs = new Channel({ capacity: 16 });

async function worker(name) {
  for await (const job of jobs) console.log(name, job);
}

(async () => {
  const workers = [worker('a'), worker('b')];
  for (let i = 0; i < 100; i++) await jobs.send(i);
  jobs.close();
  await Promise.all(workers);
})();
```

`receive()` and `tryReceive()` return results of the form `{ value, done }`,
like an iterator, so that `undefined` can be sent like any other value.
`done` is `true` once the channel is closed and every buffered value has been
received.

`trySend()` and `tryReceive()` do the same as `send()` and `receive()` when
that is possible without waiting, and return at once otherwise. A producer or
consumer that tries them first, and only awaits when they fail, does not
wait for a turn of the microtask queue for each value:

```mjs
import { Channel } from 'node:structures/channel';

const channel = new Channel({ capacity: 1024 });

async function produce() {
  for (let i = 0; i < 1e6; i++) {
    if (!channel.trySend(i)) await channel.send(i);
  }
  channel.close();
}

async function consume() {
  let sum = 0;
  for (;;) {
    const { value, done } = channel.tryReceive() ?? await channel.receive();
    if (done) return sum;
    sum += value;
  }
}

const [, sum] = await Promise.all([produce(), consume()]);
console.log(sum);
```

```cjs
const { Channel } = require('node:structures/channel');

const channel = new Channel({ capacity: 1024 });

async function produce() {
  for (let i = 0; i < 1e6; i++) {
    if (!channel.trySend(i)) await channel.send(i);
  }
  channel.close();
}

async function consume() {
  let sum = 0;
  for (;;) {
    const { value, done } = channel.tryReceive() ?? await channel.receive();
    if (done) return sum;
    sum += value;
  }
}

Promise.all([produce(), consume()]).then(([, sum]) => console.log(sum));
```

### Class: `Channel`

<!-- YAML
added: REPLACEME
-->

An asynchronous first-in, first-out queue with a bounded buffer.

#### `new Channel([options])`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `capacity` {number} The number of values that can be buffered, an integer
    from `0` to `2 ** 30`, or `Infinity`. With `0`, the channel has no buffer:
    `send()` waits until a receiver takes the value, and `receive()` waits
    until a sender offers one. With `Infinity`, `send()` never waits.
    **Default:** `0`.

#### `channel.capacity`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of values that can be buffered.

#### `channel.close()`

<!-- YAML
added: REPLACEME
-->

Closes the channel. Buffered values can still be received; after them,
waiting and later receivers get `{ value: undefined, done: true }`. Waiting
senders, whose values have not been buffered, are rejected with an
[`ERR_INVALID_STATE`][] error, as are later calls to `send()`. Later calls
to `trySend()` throw it. Calling `close()` on a closed channel does nothing.

#### `channel.closed`

<!-- YAML
added: REPLACEME
-->

* Type: {boolean}

Whether `close()` or `destroy()` has been called.

#### `channel.destroy([error])`

<!-- YAML
added: REPLACEME
-->

* `error` {any}

Closes the channel and discards the buffered values. When `error` is not
`undefined`, waiting and later senders and receivers are rejected with
`error`, and `trySend()` and `tryReceive()` throw it. Otherwise receivers get
`{ value: undefined, done: true }` and senders are treated as by `close()`.
Calling `destroy()` on a destroyed channel does nothing. Calling it on a
closed channel discards the values that are still buffered.

#### `channel.receive([options])`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `signal` {AbortSignal} Stops waiting when aborted. The receiver is removed
    from the queue, and the returned promise is rejected with the abort
    reason.
* Returns: {Promise} Fulfills with an object:
  * `value` {any} The value, or `undefined` when `done` is `true`.
  * `done` {boolean} `true` when the channel is closed and empty.

Receives the next value. If the buffer is empty and no sender is waiting,
waits until a value is sent. Taking a value from a full buffer lets the
first waiting sender add its value to the buffer.

#### `channel.send(value[, options])`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* `options` {Object}
  * `signal` {AbortSignal} Stops waiting when aborted. The sender is removed
    from the queue, its value is not sent, and the returned promise is
    rejected with the abort reason.
* Returns: {Promise} Fulfills with `undefined` once `value` has been handed
  to a receiver or buffered.

Sends `value`. If a receiver is waiting, `value` is handed to it. Otherwise,
if the buffer has room, `value` is buffered. Otherwise the returned promise
waits until a receiver makes room. The promise is rejected if the channel is
closed before then.

#### `channel.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of buffered values.

#### `channel.tryReceive()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Object|null} An object with the same `value` and `done`
  properties as the result of `receive()`, or `null` when the channel is open
  and no value is available.

Receives the next value if that can be done without waiting.

#### `channel.trySend(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {boolean} Whether `value` was sent.

Sends `value` if that can be done without waiting: when a receiver is
waiting or the buffer has room. Throws an [`ERR_INVALID_STATE`][] error if
the channel is closed.

#### `channel[Symbol.asyncIterator]()`

<!-- YAML
added: REPLACEME
-->

* Returns: {AsyncIterator}

Returns an async iterator whose `next()` method calls `receive()`, so that
the channel can be consumed with `for await`. The loop ends when the channel
is closed and empty, and throws the error passed to `destroy()`. Breaking out
of the loop does not close the channel. Several loops over the same channel
share its values, each value going to one of them.

## Persistent maps and sets

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/persistent.js -->

The `node:structures/persistent` module provides immutable maps and sets.
Instead of changing the map, `set()` and `delete()` return a new map, and the
original map is left as it was. The new map shares almost all of its
structure with the original, so an update takes time and memory proportional
to the logarithm of the size of the map, rather than copying the whole map
as `new Map(map).set(key, value)` or `{ ...object, [key]: value }` do. This
makes it cheap to keep old versions, for example for undo history, for
snapshots that other code can read safely, or for detecting changes by
comparing references.

```mjs
import { PersistentMap } from 'node:structures/persistent';

const v1 = new PersistentMap([['a', 1]]);
const v2 = v1.set('b', 2);
console.log(v1.has('b')); // false
console.log(v2.get('b')); // 2
console.log(v2.set('b', 2) === v2); // true
```

```cjs
const { PersistentMap } = require('node:structures/persistent');

const v1 = new PersistentMap([['a', 1]]);
const v2 = v1.set('b', 2);
console.log(v1.has('b')); // false
console.log(v2.get('b')); // 2
console.log(v2.set('b', 2) === v2); // true
```

The maps and sets are hash array mapped tries. Keys are compared with the
[SameValueZero][] algorithm, as in {Map}. Strings, numbers, bigints, booleans,
`null`, `undefined` and symbols registered with [`Symbol.for()`][] are hashed
by value. Objects, functions and other symbols are hashed by identity, without
holding a strong reference to them in addition to the reference in the map.

To make many changes at once, use a builder. A builder is a mutable map that
changes the parts of the trie that it created in place instead of copying
them, so a batch of updates is much faster than the same updates on a
`PersistentMap`. `freeze()` returns the result as a `PersistentMap`:

```mjs
import { PersistentMap } from 'node:structures/persistent';

const base = new PersistentMap();
const builder = base.asMutable();
for (let i = 0; i < 1000; i++) builder.set(`key${i}`, i);
const map = builder.freeze();
console.log(map.size); // 1000

const updated = map.withMutations((b) => {
  b.delete('key0');
  b.set('key1', 'one');
});
console.log(updated.size); // 999
```

```cjs
const { PersistentMap } = require('node:structures/persistent');

const base = new PersistentMap();
const builder = base.asMutable();
for (let i = 0; i < 1000; i++) builder.set(`key${i}`, i);
const map = builder.freeze();
console.log(map.size); // 1000

const updated = map.withMutations((b) => {
  b.delete('key0');
  b.set('key1', 'one');
});
console.log(updated.size); // 999
```

Maps and sets can't change, so their iterators are never affected by
updates. They iterate in an order that is determined by the hashes of the
keys, not in insertion order. The order is the same for every iteration of
a given map, but it is otherwise unspecified, and it can differ between
processes, because the hashes of strings and numbers use a random seed. Two
maps with the same keys usually, but not always, iterate in the same order.
Builders can't be iterated; call `freeze()` first.

### Class: `PersistentMap`

<!-- YAML
added: REPLACEME
-->

An immutable map.

#### `new PersistentMap([entries])`

<!-- YAML
added: REPLACEME
-->

* `entries` {Iterable} `[key, value]` pairs. When a key appears more than
  once, the last value is kept.

#### Static method: `PersistentMap.from(entries)`

<!-- YAML
added: REPLACEME
-->

* `entries` {Iterable} `[key, value]` pairs.
* Returns: {PersistentMap}

The same as `new PersistentMap(entries)`.

#### `persistentMap.asMutable()`

<!-- YAML
added: REPLACEME
-->

* Returns: {PersistentMapBuilder} A builder that starts with the entries of
  this map. Changing the builder doesn't change this map.

#### `persistentMap.delete(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {PersistentMap} A map without `key`, or this map if it doesn't
  have `key`.

#### `persistentMap.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The `[key, value]` pairs.

`persistentMap[Symbol.iterator]()` is the same function.

#### `persistentMap.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any}
  * `map` {PersistentMap}
* `thisArg` {any}

Calls `callback` for each entry, in iteration order.

#### `persistentMap.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {any} The value for `key`, or `undefined`.

#### `persistentMap.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean}

#### `persistentMap.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys.

#### `persistentMap.set(key, value)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {PersistentMap} A map in which `key` has `value`, or this map if
  `key` already has `value`, as compared by [`Object.is()`][].

As in {Map}, a key of `-0` is stored as `0`.

#### `persistentMap.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of entries.

#### `persistentMap.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values.

#### `persistentMap.withMutations(fn)`

<!-- YAML
added: REPLACEME
-->

* `fn` {Function}
  * `builder` {PersistentMapBuilder}
* Returns: {PersistentMap} The map that `fn` built, or this map if `fn`
  changed nothing.

Calls `fn` with the builder returned by `asMutable()`, and returns the result
of its `freeze()` method.

### Class: `PersistentMapBuilder`

<!-- YAML
added: REPLACEME
-->

A mutable map that builds a [`PersistentMap`][]. Its `set()` and `delete()`
methods change the builder, as in {Map}.

#### `new PersistentMapBuilder()`

<!-- YAML
added: REPLACEME
-->

Creates an empty builder. Use [`persistentMap.asMutable()`][] to start from
the entries of a map.

#### `persistentMapBuilder.delete(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean} Whether `key` was in the builder.

#### `persistentMapBuilder.freeze()`

<!-- YAML
added: REPLACEME
-->

* Returns: {PersistentMap}

Returns a map with the entries of the builder. If nothing has changed since
the builder was created by `asMutable()`, or since the last call to
`freeze()`, the same map is returned. The builder can still be used
afterwards, and changing it doesn't change the maps that it returned.

#### `persistentMapBuilder.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {any}

#### `persistentMapBuilder.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean}

#### `persistentMapBuilder.set(key, value)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {PersistentMapBuilder} The builder.

#### `persistentMapBuilder.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

### Class: `PersistentSet`

<!-- YAML
added: REPLACEME
-->

An immutable set. It is stored like a [`PersistentMap`][] without values,
and has the same methods, with these differences:

* `add(value)` takes the place of `set(key, value)`, and returns a set that
  includes `value`, or this set if it already does.
* `delete(value)` returns a set without `value`.
* There is no `get()` method.
* `keys()` is the same function as `values()` and `[Symbol.iterator]()`, and
  `entries()` returns `[value, value]` pairs, as in {Set}.
* `forEach()` calls `callback(value, value, set)`.
* `asMutable()` returns a [`PersistentSetBuilder`][], and the callback of
  `withMutations()` receives one.

#### `new PersistentSet([values])`

<!-- YAML
added: REPLACEME
-->

* `values` {Iterable}

#### Static method: `PersistentSet.from(values)`

<!-- YAML
added: REPLACEME
-->

* `values` {Iterable}
* Returns: {PersistentSet}

The same as `new PersistentSet(values)`.

#### `persistentSet.add(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {PersistentSet}

### Class: `PersistentSetBuilder`

<!-- YAML
added: REPLACEME
-->

A mutable set that builds a [`PersistentSet`][]. It has the same methods as
[`PersistentMapBuilder`][], except that `add(value)` takes the place of
`set(key, value)`, there is no `get()` method, and `freeze()` returns a
[`PersistentSet`][].

#### `persistentSetBuilder.add(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {PersistentSetBuilder} The builder.

## Sorted maps and sets

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/sortedmap.js -->

The `node:structures/sortedmap` module provides a map and a set that keep
their keys in sorted order. Adding, removing and finding a key take
logarithmic time, as do finding the nearest key to a given key, the position
of a key in sorted order (its rank), and the key at a given position.
Iterating in order takes constant time for each key, and a range of keys can
be iterated without visiting the others. Use a sorted map instead of a
{Map} whose keys are sorted each time they are needed in order, or of a
sorted array that is kept in order with `array.splice()`, which takes time
proportional to the length of the array.

```mjs
import { SortedMap } from 'node:structures/sortedmap';

const prices = new SortedMap([[30, 'c'], [10, 'a'], [20, 'b']]);
console.log([...prices.keys()]); // [ 10, 20, 30 ]
console.log(prices.floor(25)); // [ 20, 'b' ]
console.log([...prices.keysBetween(10, 30)]); // [ 10, 20 ]
```

```cjs
const { SortedMap } = require('node:structures/sortedmap');

const prices = new SortedMap([[30, 'c'], [10, 'a'], [20, 'b']]);
console.log([...prices.keys()]); // [ 10, 20, 30 ]
console.log(prices.floor(25)); // [ 20, 'b' ]
console.log([...prices.keysBetween(10, 30)]); // [ 10, 20 ]
```

The structures are B+trees whose nodes hold up to 64 keys in arrays, so they
use little memory for each key and iterate quickly.

### Sorted map ordering

Keys are ordered by a `compare` function that is passed as an option. It is
called as `compare(a, b)` and returns a negative number when `a` comes before
`b`, a positive number when `a` comes after `b`, and otherwise (including
`NaN`) the keys are equal, as for [`Array.prototype.sort()`][]. Keys that are
equal are the same key, so these structures do not use [SameValueZero][].
The comparator must define a consistent total order, and must not change the
structure it orders: doing so throws [`ERR_INVALID_STATE`][]. When the
comparator throws while a key is added or removed, the structure is left
unchanged.

Without a `compare` function, keys are ordered by the `<` and `>` operators,
and every key must be a number, a string or a bigint. Strings are ordered by
their UTF-16 code units. All of the keys in a structure must have the same
type: a key of another type, or a key that is not a number, string or bigint,
throws [`ERR_INVALID_ARG_TYPE`][], and `NaN` throws
[`ERR_INVALID_ARG_VALUE`][]. This applies to every method that takes a key,
including lookups such as `has()`, so a mistake such as looking up the string
`'1'` in a map of numbers is reported instead of silently not found. Once a
structure is empty, a key of any of the three types can be added. With the
default ordering, `-0` and `0` are the same key, and `-0` is stored as `0`, as
{Map} does.

```mjs
import { SortedSet } from 'node:structures/sortedmap';

const byLength = new SortedSet(['ccc', 'a', 'bb'], {
  compare: (a, b) => a.length - b.length,
});
console.log([...byLength]); // [ 'a', 'bb', 'ccc' ]
```

```cjs
const { SortedSet } = require('node:structures/sortedmap');

const byLength = new SortedSet(['ccc', 'a', 'bb'], {
  compare: (a, b) => a.length - b.length,
});
console.log([...byLength]); // [ 'a', 'bb', 'ccc' ]
```

### Sorted map ranges and iteration

Methods that iterate over a range, such as [`sortedMap.keysBetween()`][],
take a lower bound, an upper bound and an `options` object:

* `low` {any} The lower bound, or `undefined` for none.
* `high` {any} The upper bound, or `undefined` for none.
* `options` {Object}
  * `bounds` {string} Whether each bound is included in the range: `'[)'`
    includes `low` and excludes `high`, `'[]'` includes both, `'()'` excludes
    both and `'(]'` excludes `low` and includes `high`. **Default:** `'[)'`.
  * `order` {string} `'ascending'` or `'descending'`. **Default:**
    `'ascending'`.

A range whose lower bound comes after its upper bound is empty. Because
`undefined` means no bound, a range cannot have the key `undefined` as a
bound when a custom comparator allows that key.

Iterators are live, as for {Map}, and visit keys in order. An iterator
remembers the last key it returned. When keys have been added or removed
since, it continues from the first key after that key (before it, in
descending order). So a key that is added during iteration is visited if and
only if it comes after the last key returned, a key that is removed before
the iterator reaches it is not visited, and removing the last key returned is
allowed. An iterator finds its first key when its `next()` method is first
called, so keys added before then are visited. Changing the value of an
existing key does not affect iterators. `forEach()` follows the same rules.

### Class: `SortedMap`

<!-- YAML
added: REPLACEME
-->

A map that keeps its entries sorted by key.

#### `new SortedMap([iterable[, options]])`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} `[key, value]` entries to add. **Default:**
  `undefined`.
* `options` {Object}
  * `compare` {Function} The comparator. See [Sorted map ordering][]. **Default:** the
    default ordering of numbers, strings and bigints.

When `iterable` is given, its entries are sorted and the tree is built from
them at once, which is faster than adding them one at a time. When a key
appears more than once, the first key and the last value are kept, as if
they had been added in turn with `set()`.

#### `sortedMap.at(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {number} A negative index counts back from the largest key.
* Returns: {Array|undefined} The `[key, value]` entry at `index` in key order,
  or `undefined` when `index` is out of range.

The index is converted as by [`Array.prototype.at()`][].

#### `sortedMap.ceiling(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {Array|undefined} The `[key, value]` entry with the smallest key
  that is greater than or equal to `key`, or `undefined` when there is none.

#### `sortedMap.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all entries.

#### `sortedMap.delete(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean} `true` when `key` was in the map.

#### `sortedMap.deleteBetween(low, high[, options])`

<!-- YAML
added: REPLACEME
-->

* `low` {any} The lower bound, or `undefined` for none.
* `high` {any} The upper bound, or `undefined` for none.
* `options` {Object}
  * `bounds` {string} As for [`sortedMap.keysBetween()`][]. **Default:**
    `'[)'`.
* Returns: {integer} The number of entries removed.

Removes the entries whose keys are in the range.

#### `sortedMap.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The `[key, value]` entries, in ascending order of key.

`sortedMap[Symbol.iterator]()` is the same function.

#### `sortedMap.entriesBetween(low, high[, options])`

<!-- YAML
added: REPLACEME
-->

* `low` {any}
* `high` {any}
* `options` {Object} As for [`sortedMap.keysBetween()`][].
* Returns: {Iterator} The `[key, value]` entries whose keys are in the range.

#### `sortedMap.first()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Array|undefined} The `[key, value]` entry with the smallest key,
  or `undefined` when the map is empty.

#### `sortedMap.floor(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {Array|undefined} The `[key, value]` entry with the largest key
  that is less than or equal to `key`, or `undefined` when there is none.

#### `sortedMap.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any}
  * `sortedMap` {SortedMap}
* `thisArg` {any}

Calls `callback` for each entry, in ascending order of key.

#### `sortedMap.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {any} The value of `key`, or `undefined` when `key` is not in the
  map.

#### `sortedMap.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean}

#### `sortedMap.higher(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {Array|undefined} The `[key, value]` entry with the smallest key
  that is greater than `key`, or `undefined` when there is none.

#### `sortedMap.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys, in ascending order.

#### `sortedMap.keysBetween(low, high[, options])`

<!-- YAML
added: REPLACEME
-->

* `low` {any} The lower bound, or `undefined` for none.
* `high` {any} The upper bound, or `undefined` for none.
* `options` {Object}
  * `bounds` {string} `'[)'`, `'[]'`, `'()'` or `'(]'`. See
    [Sorted map ranges and iteration][]. **Default:** `'[)'`.
  * `order` {string} `'ascending'` or `'descending'`. **Default:**
    `'ascending'`.
* Returns: {Iterator} The keys in the range.

```mjs
import { SortedMap } from 'node:structures/sortedmap';

const map = new SortedMap([[1, 'a'], [2, 'b'], [3, 'c'], [4, 'd']]);
console.log([...map.keysBetween(2, 4)]); // [ 2, 3 ]
console.log([...map.keysBetween(2, 4, { bounds: '(]' })]); // [ 3, 4 ]
console.log([...map.keysBetween(undefined, 3, { order: 'descending' })]);
// [ 2, 1 ]
```

```cjs
const { SortedMap } = require('node:structures/sortedmap');

const map = new SortedMap([[1, 'a'], [2, 'b'], [3, 'c'], [4, 'd']]);
console.log([...map.keysBetween(2, 4)]); // [ 2, 3 ]
console.log([...map.keysBetween(2, 4, { bounds: '(]' })]); // [ 3, 4 ]
console.log([...map.keysBetween(undefined, 3, { order: 'descending' })]);
// [ 2, 1 ]
```

#### `sortedMap.last()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Array|undefined} The `[key, value]` entry with the largest key, or
  `undefined` when the map is empty.

#### `sortedMap.lower(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {Array|undefined} The `[key, value]` entry with the largest key
  that is less than `key`, or `undefined` when there is none.

#### `sortedMap.rank(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {integer} The number of keys in the map that are less than `key`.

When `key` is in the map, this is its index in key order, so
`sortedMap.at(sortedMap.rank(key))[0]` is `key`.

#### `sortedMap.set(key, value)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {SortedMap} The map.

Adds `key` with `value`, or replaces the value of `key` when it is already in
the map. The key itself is not replaced.

#### `sortedMap.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of entries.

#### `sortedMap.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, in ascending order of key.

#### `sortedMap.valuesBetween(low, high[, options])`

<!-- YAML
added: REPLACEME
-->

* `low` {any}
* `high` {any}
* `options` {Object} As for [`sortedMap.keysBetween()`][].
* Returns: {Iterator} The values of the keys in the range.

### Class: `SortedSet`

<!-- YAML
added: REPLACEME
-->

A set that keeps its values sorted. Methods that return an entry of a
[`SortedMap`][] return a value of a `SortedSet` instead.

#### `new SortedSet([iterable[, options]])`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} Values to add. **Default:** `undefined`.
* `options` {Object} As for [`new SortedMap()`][].

When `iterable` is given, its values are sorted and the tree is built from
them at once. When a value appears more than once, the first is kept.

#### `sortedSet.add(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {SortedSet} The set.

Adds `value` when it is not already in the set.

#### `sortedSet.at(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {number} A negative index counts back from the largest value.
* Returns: {any} The value at `index` in sorted order, or `undefined` when
  `index` is out of range.

The index is converted as by [`Array.prototype.at()`][].

#### `sortedSet.ceiling(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {any} The smallest value that is greater than or equal to `value`,
  or `undefined` when there is none.

#### `sortedSet.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all values.

#### `sortedSet.delete(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {boolean} `true` when `value` was in the set.

#### `sortedSet.deleteBetween(low, high[, options])`

<!-- YAML
added: REPLACEME
-->

* `low` {any} The lower bound, or `undefined` for none.
* `high` {any} The upper bound, or `undefined` for none.
* `options` {Object}
  * `bounds` {string} As for [`sortedMap.keysBetween()`][]. **Default:**
    `'[)'`.
* Returns: {integer} The number of values removed.

Removes the values in the range.

#### `sortedSet.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[value, value]` pairs, in ascending order, as for
  {Set}.

#### `sortedSet.first()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The smallest value, or `undefined` when the set is empty.

#### `sortedSet.floor(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {any} The largest value that is less than or equal to `value`, or
  `undefined` when there is none.

#### `sortedSet.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any} The same as `value`, as for {Set}.
  * `sortedSet` {SortedSet}
* `thisArg` {any}

Calls `callback` for each value, in ascending order.

#### `sortedSet.has(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {boolean}

#### `sortedSet.higher(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {any} The smallest value that is greater than `value`, or
  `undefined` when there is none.

#### `sortedSet.keys()`

<!-- YAML
added: REPLACEME
-->

The same function as [`sortedSet.values()`][], as for {Set}.

#### `sortedSet.last()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The largest value, or `undefined` when the set is empty.

#### `sortedSet.lower(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {any} The largest value that is less than `value`, or `undefined`
  when there is none.

#### `sortedSet.rank(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {integer} The number of values in the set that are less than
  `value`.

#### `sortedSet.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of values.

#### `sortedSet.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, in ascending order.

`sortedSet[Symbol.iterator]()` is the same function.

#### `sortedSet.valuesBetween(low, high[, options])`

<!-- YAML
added: REPLACEME
-->

* `low` {any}
* `high` {any}
* `options` {Object} As for [`sortedMap.keysBetween()`][].
* Returns: {Iterator} The values in the range.

## Linked lists

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/linkedlist.js -->

The `node:structures/linkedlist` module provides a doubly linked list.
Inserting a value returns a _handle_, a number that names the new node.
Removing a node, moving it to either end, reading or replacing its value, and
inserting a value next to it, all by handle, take constant time. Use a linked
list instead of an array when items are removed from the middle, where
`array.splice()` takes time proportional to the length of the array, or
instead of a linked list of objects, which allocates an object per node.

```mjs
import { LinkedList } from 'node:structures/linkedlist';

const list = new LinkedList();
const a = list.push('a');
list.push('b');
list.push('c');
list.moveToBack(a);
console.log(list.toArray()); // [ 'b', 'c', 'a' ]
console.log(list.remove(a)); // 'a'
```

```cjs
const { LinkedList } = require('node:structures/linkedlist');

const list = new LinkedList();
const a = list.push('a');
list.push('b');
list.push('c');
list.moveToBack(a);
console.log(list.toArray()); // [ 'b', 'c', 'a' ]
console.log(list.remove(a)); // 'a'
```

The nodes are stored in typed arrays rather than as objects, so the garbage
collector only needs to visit the values.

A handle is a non-negative safe integer. It stays valid while its node is in
the list, including when the node is moved. When a node is removed, its
handle becomes invalid, and it does not name the node that later reuses the
storage of the removed node: a handle includes a generation number that
changes each time the storage is reused. Generations wrap around after
2<sup>27</sup> reuses of the same storage, so a stale handle could become
valid again only after that many reuses. A handle of one list must not be
used with another list; it is not detected.

Methods that read through a handle (`get()`, `has()` and `remove()`) treat an
invalid handle as missing, as `Map` treats a missing key. Methods that need a
node (`set()`, `insertBefore()`, `insertAfter()`, `next()`, `previous()`,
`moveToFront()` and `moveToBack()`) throw [`ERR_INVALID_ARG_VALUE`][] for an
invalid handle.

Iteration follows the rules for `Map` iterators. Removing the node that an
iterator returned last, or any other node, while iterating is allowed: the
iterator continues with the node that followed it. Nodes inserted after the
iterator's position are visited, and nodes removed before the iterator
reaches them are not. Moving a node counts as removing it and inserting it
again: a node moved to the back is visited again, as a `Map` key that is
deleted and set again is. An iterator that is paused while more than 8192
nodes are removed or moved can no longer find its position, and its `next()`
method throws [`ERR_INVALID_STATE`][]. An iterator that is not run to the end
should be closed with `return()`, as `for...of` does on `break`; until it is,
the list does a little extra work for each removal.

### Class: `LinkedList`

<!-- YAML
added: REPLACEME
-->

A doubly linked list that can hold any value.

#### `new LinkedList()`

<!-- YAML
added: REPLACEME
-->

Creates an empty list.

#### Static method: `LinkedList.from(iterable)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable}
* Returns: {LinkedList}

Creates a list and pushes each item of `iterable` into it.

#### `linkedList.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all nodes. Their handles become invalid.

#### `linkedList.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[handle, value]` pairs, from front to back.

#### `linkedList.first`

<!-- YAML
added: REPLACEME
-->

* Type: {number|undefined}

The handle of the node at the front, or `undefined` when the list is empty.

#### `linkedList.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `handle` {number}
  * `linkedList` {LinkedList}
* `thisArg` {any}

Calls `callback` for each node, from front to back.

#### `linkedList.get(handle)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}
* Returns: {any} The value of the node, or `undefined` when `handle` is not
  valid.

#### `linkedList.has(handle)`

<!-- YAML
added: REPLACEME
-->

* `handle` {any}
* Returns: {boolean} Whether `handle` names a node in the list.

#### `linkedList.insertAfter(handle, value)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}
* `value` {any}
* Returns: {number} The handle of the new node.

Inserts `value` after the node that `handle` names.

#### `linkedList.insertBefore(handle, value)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}
* `value` {any}
* Returns: {number} The handle of the new node.

Inserts `value` before the node that `handle` names.

#### `linkedList.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The handles of the nodes, from front to back.

#### `linkedList.last`

<!-- YAML
added: REPLACEME
-->

* Type: {number|undefined}

The handle of the node at the back, or `undefined` when the list is empty.

#### `linkedList.moveToBack(handle)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}

Moves the node that `handle` names to the back. Its handle does not change.

#### `linkedList.moveToFront(handle)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}

Moves the node that `handle` names to the front. Its handle does not change.

#### `linkedList.next(handle)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}
* Returns: {number|undefined} The handle of the node after the node that
  `handle` names, or `undefined` when that node is at the back.

#### `linkedList.pop()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The value of the node at the back, or `undefined` when the
  list is empty.

Removes the node at the back and returns its value.

#### `linkedList.previous(handle)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}
* Returns: {number|undefined} The handle of the node before the node that
  `handle` names, or `undefined` when that node is at the front.

#### `linkedList.push(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {number} The handle of the new node.

Adds `value` at the back.

#### `linkedList.remove(handle)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}
* Returns: {any} The value of the removed node, or `undefined` when `handle`
  is not valid.

Removes the node that `handle` names. Use [`linkedList.has()`][] to tell a
removed `undefined` value from an invalid handle.

#### `linkedList.set(handle, value)`

<!-- YAML
added: REPLACEME
-->

* `handle` {number}
* `value` {any}

Replaces the value of the node that `handle` names.

#### `linkedList.shift()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any} The value of the node at the front, or `undefined` when the
  list is empty.

Removes the node at the front and returns its value.

#### `linkedList.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of nodes.

#### `linkedList.toArray()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Array} The values, from front to back.

#### `linkedList.unshift(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {number} The handle of the new node.

Adds `value` at the front.

#### `linkedList.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, from front to back.

`linkedList[Symbol.iterator]()` is the same function.

## Object pools

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/pool.js -->

The `node:structures/pool` module provides a pool of reusable objects.
`acquire()` takes an idle object from the pool, or creates one when the pool
is empty, and `release()` resets an object and returns it to the pool. Use a
pool for objects that are expensive to create, such as large typed arrays.
Small plain objects are usually cheaper to allocate than to pool, because the
garbage collector handles short-lived objects efficiently.

```mjs
import { ObjectPool } from 'node:structures/pool';

const buffers = new ObjectPool({
  create: () => new Float64Array(4096),
  reset: (array) => array.fill(0),
  max: 8,
});

const samples = buffers.acquire();
// ... use samples ...
buffers.release(samples);
```

```cjs
const { ObjectPool } = require('node:structures/pool');

const buffers = new ObjectPool({
  create: () => new Float64Array(4096),
  reset: (array) => array.fill(0),
  max: 8,
});

const samples = buffers.acquire();
// ... use samples ...
buffers.release(samples);
```

`acquireDisposable()` returns a [`PooledObject`][] that releases the object
when it is disposed of, as at the end of the block of a `using` declaration:

```mjs
import { ObjectPool } from 'node:structures/pool';

const pool = new ObjectPool({ create: () => new Float64Array(4096) });
{
  using pooled = pool.acquireDisposable();
  pooled.value.fill(1);
} // The array is released here.
console.log(pool.size); // 1
```

```cjs
const { ObjectPool } = require('node:structures/pool');

const pool = new ObjectPool({ create: () => new Float64Array(4096) });
{
  using pooled = pool.acquireDisposable();
  pooled.value.fill(1);
} // The array is released here.
console.log(pool.size); // 1
```

The most recently released object is acquired first, since it is the most
likely to still be in the CPU caches. A pool is not iterable: it does not
track the objects that are in use, and the idle objects are an
implementation detail.

### Class: `ObjectPool`

<!-- YAML
added: REPLACEME
-->

#### `new ObjectPool(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `create` {Function} Called with no arguments to create an object when the
    pool is empty. It returns the object.
  * `reset` {Function} Called with an object that is released, when the pool
    keeps it. If it throws, the object is not kept and the error is thrown
    from `release()`. **Default:** `undefined`, which means that objects are
    kept as they are.
  * `max` {number} The maximum number of idle objects the pool keeps, an
    integer `>= 0`. **Default:** `Infinity`.
  * `checks` {string} With `'release'`, `release()` throws
    [`ERR_INVALID_STATE`][] for an object that is already idle in the pool,
    and [`ERR_INVALID_ARG_TYPE`][] for a value that is not an object. This
    costs a {WeakSet} lookup, insertion and removal per acquired and released
    object. With `'none'`, nothing is checked, and releasing an object twice
    puts it in the pool twice, so that two callers could later acquire it.
    **Default:** `'none'`.

#### `objectPool.acquire()`

<!-- YAML
added: REPLACEME
-->

* Returns: {any}

Removes the most recently released object from the pool and returns it. When
the pool is empty, calls `create()` and returns the new object.

#### `objectPool.acquireDisposable()`

<!-- YAML
added: REPLACEME
-->

* Returns: {PooledObject}

Acquires an object as [`objectPool.acquire()`][] does, wrapped in a
[`PooledObject`][] that releases it when it is disposed of. Each call
allocates a new `PooledObject`.

#### `objectPool.clear()`

<!-- YAML
added: REPLACEME
-->

Drops all idle objects.

#### `objectPool.max`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The maximum number of idle objects the pool keeps.

#### `objectPool.release(object)`

<!-- YAML
added: REPLACEME
-->

* `object` {any}
* Returns: {boolean} Whether the pool kept the object.

Returns `object` to the pool. When the pool holds fewer than `max` idle
objects, calls `reset(object)` and keeps the object. Otherwise drops the
object without calling `reset`. `reset` can use the pool, for example to release
objects that `object` holds. If that fills the pool, `object` is dropped.

The pool does not check that `object` was acquired from it.

#### `objectPool.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of idle objects in the pool.

#### `objectPool.trim([count])`

<!-- YAML
added: REPLACEME
-->

* `count` {integer} **Default:** the number of idle objects.
* Returns: {integer} The number of objects dropped.

Drops up to `count` idle objects, the ones released longest ago first.

### Class: `PooledObject`

<!-- YAML
added: REPLACEME
-->

An object acquired with [`objectPool.acquireDisposable()`][]. The class is not
exported, and its instances are only created by `acquireDisposable()`.

#### `pooledObject.value`

<!-- YAML
added: REPLACEME
-->

* Type: {any}

The acquired object, or `undefined` once it has been released.

#### `pooledObject[Symbol.dispose]()`

<!-- YAML
added: REPLACEME
-->

Releases the object to the pool, as [`objectPool.release()`][] does. Calling
it again does nothing.

## Multimaps, bidirectional maps and counters

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/multimap.js -->

The `node:structures/multimap` module provides four variations on {Map}:

* [`MultiMap`][] maps each key to a list of values, in place of a
  `Map` whose values are arrays.
* [`SetMultiMap`][] maps each key to a set of distinct values, in place of a
  `Map` whose values are `Set`s.
* [`BiMap`][] is a one-to-one map that can be looked up by key and by value,
  in place of two `Map`s that are kept in sync.
* [`Counter`][] counts how many times each key was added (a multiset), in
  place of a `Map` whose values are numbers.

```mjs
import { MultiMap, Counter } from 'node:structures/multimap';

const routes = new MultiMap();
routes.add('GET', '/a').add('GET', '/b').add('POST', '/a');
console.log(routes.get('GET')); // [ '/a', '/b' ]

const words = Counter.from('the cat and the hat'.split(' '));
console.log(words.mostCommon(1)); // [ [ 'the', 2 ] ]
```

```cjs
const { MultiMap, Counter } = require('node:structures/multimap');

const routes = new MultiMap();
routes.add('GET', '/a').add('GET', '/b').add('POST', '/a');
console.log(routes.get('GET')); // [ '/a', '/b' ]

const words = Counter.from('the cat and the hat'.split(' '));
console.log(words.mostCommon(1)); // [ [ 'the', 2 ] ]
```

Keys, and the values of a `BiMap`, are compared as by `Map`. The module has no
map with a default value, because
[`Map.prototype.getOrInsertComputed()`][] provides one.

### Class: `MultiMap`

<!-- YAML
added: REPLACEME
-->

A map from each key to a list of values. The values of a key are kept in the
order they were added, and a key can have the same value more than once.
Values are compared with the [SameValueZero][] algorithm.

`multiMap.has(key, value)` and `multiMap.delete(key, value)` look at the values
of the key one by one. When a key can't have the same value twice, or when keys
have many values that are looked up or removed, use a [`SetMultiMap`][].

Iteration visits the keys in the order they were first added, as `Map` does,
and the values of each key in the order they were added, so the
`[key, value]` pairs are grouped by key. Iterators are live: a value that is
removed before the iterator reaches it is not visited, removing the value an
iterator returned last does not make it skip the next one, and a key that is
added before the iterator reaches the end is visited. A value added to a key
that the iterator has already passed is not visited. An iterator that is
paused while more than 8192 values are removed can no longer find its
position, and its `next()` method throws [`ERR_INVALID_STATE`][]. An iterator
that is not run to the end should be closed with `return()`, as `for...of`
does on `break`; until it is, the multimap does a little extra work for each
removal of a single value.

#### `new MultiMap()`

<!-- YAML
added: REPLACEME
-->

Creates an empty multimap.

#### Static method: `MultiMap.from(iterable)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} `[key, value]` pairs.
* Returns: {MultiMap}

Creates a multimap and adds each pair of `iterable` to it.

#### `multiMap.add(key, value)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {MultiMap} `this`.

Adds `value` after the values that `key` already has.

#### `multiMap.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all keys and values.

#### `multiMap.count(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {integer} The number of values of `key`.

#### `multiMap.delete(key[, value])`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {boolean} Whether anything was removed.

With only `key`, removes `key` and all its values. With `value`, removes the
first (oldest) occurrence of `value` from the values of `key`, and removes
`key` when it has no values left. Passing `undefined` as `value` removes an
`undefined` value. Removing a value takes time in proportion to the number of
values of `key`; when keys have many values that are removed one at a time,
use a [`SetMultiMap`][] instead.

#### `multiMap.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The `[key, value]` pairs.

`multiMap[Symbol.iterator]()` is the same function.

#### `multiMap.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any}
  * `multiMap` {MultiMap}
* `thisArg` {any}

Calls `callback` for each `[key, value]` pair.

#### `multiMap.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {Array} A new array of the values of `key`, in the order they were
  added. It is empty when `key` has no values.

Changing the array does not change the multimap. Use
[`multiMap.count()`][], [`multiMap.has()`][] and [`multiMap.valuesOf()`][] to
inspect the values of a key without copying them.

#### `multiMap.has(key[, value])`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {boolean}

With only `key`, returns whether `key` has any values. With `value`, returns
whether `value` is one of the values of `key`, in time in proportion to the
number of values of `key`.

#### `multiMap.keyCount`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of distinct keys.

#### `multiMap.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The distinct keys. It follows the rules for `Map`
  iterators exactly.

#### `multiMap.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of `[key, value]` pairs.

#### `multiMap.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, grouped by key.

#### `multiMap.valuesOf(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {Iterator} The values of `key`, in the order they were added.

Unlike [`multiMap.get()`][], does not copy the values. The iterator is live, as
described above, and ends when `key` is removed, which removing its last value
also does, even if `key` is added again.

### Class: `SetMultiMap`

<!-- YAML
added: REPLACEME
-->

A map from each key to a set of values. The values of a key are kept in the
order they were added, and a key has each value at most once. Keys are compared
as by `Map`, and values as by `Set`. Adding, finding and removing a value take
constant time.

```mjs
import { SetMultiMap } from 'node:structures/multimap';

const topics = new SetMultiMap();
topics.add('news', 'alice').add('news', 'bob').add('news', 'alice');
console.log(topics.size); // 2

for (const user of topics.valuesOf('news')) {
  console.log(user); // 'alice', then 'bob'
}

topics.delete('news', 'alice');
topics.delete('news', 'bob');
console.log(topics.has('news')); // false
```

```cjs
const { SetMultiMap } = require('node:structures/multimap');

const topics = new SetMultiMap();
topics.add('news', 'alice').add('news', 'bob').add('news', 'alice');
console.log(topics.size); // 2

for (const user of topics.valuesOf('news')) {
  console.log(user); // 'alice', then 'bob'
}

topics.delete('news', 'alice');
topics.delete('news', 'bob');
console.log(topics.has('news')); // false
```

Iteration visits the keys in the order they were first added, and the values of
each key in the order they were added, so the `[key, value]` pairs are grouped
by key. Iterators are live, and follow the rules for `Map` and `Set` iterators:
a pair that is removed before the iterator reaches it is not visited, and a
pair that is added is visited unless the iterator has already passed its key.
Unlike an iterator of a [`MultiMap`][], one that is paused can always continue,
and one that is not run to the end does not have to be closed.

#### `new SetMultiMap()`

<!-- YAML
added: REPLACEME
-->

Creates an empty multimap.

#### Static method: `SetMultiMap.from(iterable)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} `[key, value]` pairs.
* Returns: {SetMultiMap}

Creates a multimap and adds each pair of `iterable` to it.

#### `setMultiMap.add(key, value)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {SetMultiMap} `this`.

Adds `value` after the values that `key` already has. Does nothing if `key`
already has `value`.

#### `setMultiMap.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all keys and values.

#### `setMultiMap.count(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {integer} The number of values of `key`.

#### `setMultiMap.delete(key[, value])`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {boolean} Whether anything was removed.

With only `key`, removes `key` and all its values. With `value`, removes
`value` from the values of `key`, and removes `key` when it has no values left.
Passing `undefined` as `value` removes an `undefined` value.

#### `setMultiMap.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The `[key, value]` pairs.

`setMultiMap[Symbol.iterator]()` is the same function.

#### `setMultiMap.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any}
  * `setMultiMap` {SetMultiMap}
* `thisArg` {any}

Calls `callback` for each `[key, value]` pair.

#### `setMultiMap.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {Set} A new `Set` of the values of `key`, in the order they were
  added. It is empty when `key` has no values.

Changing the returned `Set` does not change the multimap. Use
[`setMultiMap.count()`][], [`setMultiMap.has()`][] and
[`setMultiMap.valuesOf()`][] to inspect the values of a key without copying
them.

#### `setMultiMap.has(key[, value])`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {boolean}

With only `key`, returns whether `key` has any values. With `value`, returns
whether `value` is one of the values of `key`.

#### `setMultiMap.keyCount`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of distinct keys.

#### `setMultiMap.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The distinct keys.

#### `setMultiMap.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of `[key, value]` pairs.

#### `setMultiMap.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, grouped by key.

#### `setMultiMap.valuesOf(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {Iterator} The values of `key`, in the order they were added.

Unlike [`setMultiMap.get()`][], does not copy the values. The iterator is live,
and ends when `key` is removed, which removing its last value also does, even
if `key` is added again.

### Class: `BiMap`

<!-- YAML
added: REPLACEME
-->

A one-to-one map: each key has one value, each value has one key, and both
can be looked up in constant time. Iteration visits the pairs in the order
their keys were first added, and follows the rules for `Map` iterators
exactly.

#### `new BiMap()`

<!-- YAML
added: REPLACEME
-->

Creates an empty bidirectional map.

#### Static method: `BiMap.from(iterable)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} `[key, value]` pairs.
* Returns: {BiMap}

Creates a bidirectional map and sets each pair of `iterable` in it.

#### `biMap.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all pairs.

#### `biMap.delete(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean} Whether `key` was present.

Removes `key` and its value.

#### `biMap.deleteValue(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {boolean} Whether `value` was present.

Removes `value` and its key.

#### `biMap.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The `[key, value]` pairs.

`biMap[Symbol.iterator]()` is the same function.

#### `biMap.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {any}
  * `biMap` {BiMap}
* `thisArg` {any}

Calls `callback` for each pair.

#### `biMap.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {any} The value of `key`, or `undefined`.

#### `biMap.getKey(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {any} The key of `value`, or `undefined`.

#### `biMap.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean}

#### `biMap.hasValue(value)`

<!-- YAML
added: REPLACEME
-->

* `value` {any}
* Returns: {boolean}

#### `biMap.inverse()`

<!-- YAML
added: REPLACEME
-->

* Returns: {BiMap}

Returns a view of the map with keys and values swapped. It shares the
storage of this map, so changes to either are visible in both, and creating
it takes constant time. `biMap.inverse().inverse()` returns `biMap`. The
inverse iterates in the order its keys (the values of `biMap`) were first
added, which can differ from the order of `biMap`.

#### `biMap.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys.

#### `biMap.set(key, value)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `value` {any}
* Returns: {BiMap} `this`.

Pairs `key` with `value`. If `key` already had a value, that pairing is
removed, and if `value` already had a key, that pairing is removed too, so
the size can decrease. A key that is already present keeps its position in
the iteration order.

```mjs
import { BiMap } from 'node:structures/multimap';

const users = BiMap.from([['alice', 1], ['bob', 2]]);
users.set('carol', 1); // Removes 'alice', whose value was 1.
console.log([...users]); // [ [ 'bob', 2 ], [ 'carol', 1 ] ]
```

```cjs
const { BiMap } = require('node:structures/multimap');

const users = BiMap.from([['alice', 1], ['bob', 2]]);
users.set('carol', 1); // Removes 'alice', whose value was 1.
console.log([...users]); // [ [ 'bob', 2 ], [ 'carol', 1 ] ]
```

#### `biMap.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of pairs.

#### `biMap.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values.

### Class: `Counter`

<!-- YAML
added: REPLACEME
-->

A multiset that counts how many times each key was added. Only keys with a
count above zero are present. Iteration visits `[key, count]` pairs in the
order the keys were first added, and follows the rules for `Map` iterators
exactly.

#### `new Counter()`

<!-- YAML
added: REPLACEME
-->

Creates an empty counter.

#### Static method: `Counter.from(iterable)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable}
* Returns: {Counter}

Creates a counter and adds each item of `iterable` to it once.

#### `counter.add(key[, count])`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `count` {integer} An integer `>= 0`. **Default:** `1`.
* Returns: {integer} The new count of `key`.

Adds `count` to the count of `key`. Adding `0` does not add `key`.

#### `counter.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all keys.

#### `counter.count(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {integer} The count of `key`, or `0` when it is absent.

#### `counter.delete(key[, count])`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* `count` {integer} An integer `>= 0`.
* Returns: {boolean} Whether `key` was present.

Without `count`, removes `key`. With `count`, subtracts `count` from the
count of `key`, and removes `key` when its count reaches `0`.

#### `counter.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The `[key, count]` pairs.

`counter[Symbol.iterator]()` is the same function.

#### `counter.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `count` {integer}
  * `key` {any}
  * `counter` {Counter}
* `thisArg` {any}

Calls `callback` for each key.

#### `counter.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {any}
* Returns: {boolean}

#### `counter.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys.

#### `counter.mostCommon([n])`

<!-- YAML
added: REPLACEME
-->

* `n` {integer} An integer `>= 0`. **Default:** the number of keys.
* Returns: {Array} Up to `n` `[key, count]` pairs.

Returns the `n` keys with the highest counts, from the highest count to the
lowest. Keys with the same count are in iteration order.
It takes time proportional to `size * log(n)`, so finding a few of the most
common keys is faster than sorting all of them.

#### `counter.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of distinct keys.

#### `counter.total`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The sum of the counts of all keys.

#### `counter.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The counts.

## Bit sets

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/bitset.js -->

The `node:structures/bitset` module provides a set of non-negative integers
stored as bits. Adding, removing and looking up an integer take constant
time, and the set operations, such as [`bitSet.union()`][], combine 32
integers at a time. A bit set takes one bit for each integer up to the
largest one it holds, so it uses much less memory than a {Set} of numbers
when the integers are dense: flags indexed by an ID, free slots in a table,
or IPv4 addresses.

```mjs
import { BitSet } from 'node:structures/bitset';

const online = new BitSet();
online.add(3).add(17).add(42);
const admins = BitSet.from([17, 99]);
console.log(online.has(17)); // true
console.log([...online.intersection(admins)]); // [ 17 ]
console.log(online.nextSetBit(4)); // 17
```

```cjs
const { BitSet } = require('node:structures/bitset');

const online = new BitSet();
online.add(3).add(17).add(42);
const admins = BitSet.from([17, 99]);
console.log(online.has(17)); // true
console.log([...online.intersection(admins)]); // [ 17 ]
console.log(online.nextSetBit(4)); // 17
```

### Class: `BitSet`

<!-- YAML
added: REPLACEME
-->

A set of integers from `0` to `2 ** 32 - 1`, stored in an {Int32Array} that
grows as needed. It has the methods of {Set}, apart from the set operations
taking only another `BitSet`.

Members are visited in ascending order. Iterators are live: a member that
is added after the iterator's position before the iterator reaches it is
visited, and a member that is deleted before the iterator reaches it is not.
Unlike a {Set} iterator, which visits items in insertion order, a `BitSet`
iterator does not visit a member that is added behind its position.

#### `new BitSet([capacity])`

<!-- YAML
added: REPLACEME
-->

* `capacity` {integer} The number of integers, from `0`, that the set can
  hold before it needs to grow, from `0` to `2 ** 32`. **Default:** `0`.

#### Static method: `BitSet.from(iterable)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} Integers from `0` to `2 ** 32 - 1`.
* Returns: {BitSet}

Creates a bit set and adds each integer of `iterable` to it.

#### `bitSet.add(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer} An integer from `0` to `2 ** 32 - 1`.
* Returns: {BitSet} The bit set.

Adds `index` to the set. Throws [`ERR_OUT_OF_RANGE`][] for a number that is
not an integer in range, and [`ERR_INVALID_ARG_TYPE`][] for a value that is
not a number.

#### `bitSet.addRange(start, end)`

<!-- YAML
added: REPLACEME
-->

* `start` {integer} From `0` to `2 ** 32`.
* `end` {integer} From `start` to `2 ** 32`.
* Returns: {BitSet} The bit set.

Adds the integers from `start` up to, but not including, `end`.

#### `bitSet.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all members.

#### `bitSet.delete(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer}
* Returns: {boolean} `true` if `index` was in the set.

Removes `index` from the set. Returns `false` for a value that cannot be a
member.

#### `bitSet.deleteRange(start, end)`

<!-- YAML
added: REPLACEME
-->

* `start` {integer} From `0` to `2 ** 32`.
* `end` {integer} From `start` to `2 ** 32`.
* Returns: {BitSet} The bit set.

Removes the integers from `start` up to, but not including, `end`.

#### `bitSet.difference(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {BitSet} A new set with the members of this set that are not in
  `other`.

#### `bitSet.differenceWith(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {BitSet} This set.

Removes the members of `other` from this set.

#### `bitSet.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[member, member]` pairs, in ascending order, as
  [`set.entries()`][] does.

#### `bitSet.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {integer}
  * `key` {integer} The same as `value`.
  * `bitSet` {BitSet}
* `thisArg` {any}

Calls `callback` for each member, in ascending order.

#### `bitSet.has(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer}
* Returns: {boolean}

Returns `false` for a value that cannot be a member.

#### `bitSet.intersection(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {BitSet} A new set with the members that are in both sets.

#### `bitSet.intersectionWith(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {BitSet} This set.

Removes the members that are not in `other` from this set.

#### `bitSet.isDisjointFrom(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {boolean} `true` if the sets have no members in common.

#### `bitSet.isSubsetOf(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {boolean} `true` if every member of this set is in `other`.

#### `bitSet.isSupersetOf(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {boolean} `true` if every member of `other` is in this set.

#### `bitSet.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The members, in ascending order.

`bitSet.keys` is the same function as [`bitSet.values()`][], as for {Set}.

#### `bitSet.nextClearBit(from)`

<!-- YAML
added: REPLACEME
-->

* `from` {integer} An integer that is `0` or greater.
* Returns: {integer} The smallest integer that is greater than or equal to
  `from` and is not in the set, or `-1` if there is none up to
  `2 ** 32 - 1`.

#### `bitSet.nextSetBit(from)`

<!-- YAML
added: REPLACEME
-->

* `from` {integer} An integer that is `0` or greater.
* Returns: {integer} The smallest member that is greater than or equal to
  `from`, or `-1` if there is none.

Iterate over the members without allocating with:

```js
for (let i = set.nextSetBit(0); i !== -1; i = set.nextSetBit(i + 1)) {
  // ...
}
```

#### `bitSet.previousSetBit(from)`

<!-- YAML
added: REPLACEME
-->

* `from` {integer} An integer that is `-1` or greater.
* Returns: {integer} The largest member that is less than or equal to
  `from`, or `-1` if there is none.

#### `bitSet.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of members. Reading it takes constant time.

#### `bitSet.symmetricDifference(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {BitSet} A new set with the members that are in exactly one of
  the sets.

#### `bitSet.symmetricDifferenceWith(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {BitSet} This set.

Removes the members of `other` that are in this set, and adds the ones that
are not.

#### `bitSet.toggle(index)`

<!-- YAML
added: REPLACEME
-->

* `index` {integer} An integer from `0` to `2 ** 32 - 1`.
* Returns: {boolean} `true` if `index` is in the set afterwards.

Adds `index` if it is not in the set, and removes it if it is. Throws as
[`bitSet.add()`][] does.

#### `bitSet.union(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {BitSet} A new set with the members of either set.

#### `bitSet.unionWith(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BitSet}
* Returns: {BitSet} This set.

Adds the members of `other` to this set.

#### `bitSet.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The members, in ascending order.

`bitSet[Symbol.iterator]()` is the same function.

## Membership filters

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/filter.js -->

The `node:structures/filter` module provides probabilistic sets of keys.
A filter answers whether a key is in the set with either "definitely not" or
"probably": it can report false positives, at a rate that depends on its
size, but never false negatives. In exchange, it takes a small fixed number
of bits per key whatever the size of the keys. Use a filter in front of an
expensive lookup, such as a disk read, a network request or a database
query, to skip the lookup for most keys that are not there.

Keys are strings, numbers, bigints or {ArrayBufferView}s. Strings are hashed
by their UTF-16 code units, and views by their bytes. Numbers are compared
with the [SameValueZero][] algorithm, so `-0` and `0` are the same key and
`NaN` is one key. Keys of different types are different keys, so `1`, `1n`,
`'1'` and `new Uint8Array([1])` are four keys. Any other key throws
[`ERR_INVALID_ARG_TYPE`][].

Filters are not iterable and have no `size` property for the number of
keys added, because they do not store the keys, only bits derived from
their hashes. [`bloomFilter.estimateSize()`][] estimates the number of keys,
and a [`BinaryFuseFilter`][], which is built from a known set of keys, has
a `size`.

```mjs
import { BloomFilter } from 'node:structures/filter';

const seen = new BloomFilter({ expectedItems: 1e6, falsePositiveRate: 0.01 });
seen.add('https://example.com/');
console.log(seen.has('https://example.com/')); // true
console.log(seen.has('https://example.org/')); // false, probably
```

```cjs
const { BloomFilter } = require('node:structures/filter');

const seen = new BloomFilter({ expectedItems: 1e6, falsePositiveRate: 0.01 });
seen.add('https://example.com/');
console.log(seen.has('https://example.com/')); // true
console.log(seen.has('https://example.org/')); // false, probably
```

When the keys are known in advance, a [`BinaryFuseFilter`][] is smaller and
faster than a Bloom filter. Filters can be serialized with
`toUint8Array()`, for example to send them to a worker or to store them,
and recreated with the static `fromUint8Array()` method:

```mjs
import { BinaryFuseFilter } from 'node:structures/filter';

const blocked = BinaryFuseFilter.from(['10.0.0.1', '10.0.0.7']);
const bytes = blocked.toUint8Array();
// ... later, or in another thread:
const copy = BinaryFuseFilter.fromUint8Array(bytes);
console.log(copy.has('10.0.0.7')); // true
```

```cjs
const { BinaryFuseFilter } = require('node:structures/filter');

const blocked = BinaryFuseFilter.from(['10.0.0.1', '10.0.0.7']);
const bytes = blocked.toUint8Array();
// ... later, or in another thread:
const copy = BinaryFuseFilter.fromUint8Array(bytes);
console.log(copy.has('10.0.0.7')); // true
```

The hash functions are not cryptographic. With the default seed, anyone who
knows the keys can predict which bits they set, so someone who controls the
keys can choose keys that are false positives. Use a random `seed` when
that matters.

### Class: `BinaryFuseFilter`

<!-- YAML
added: REPLACEME
-->

An immutable filter, built from a set of keys with
[`BinaryFuseFilter.from()`][]. It is a binary fuse filter with 8-bit
fingerprints, as described in "Binary Fuse Filters: Fast and Smaller Than
Xor Filters" by Thomas Mueller Graf and Daniel Lemire. It takes about 9 bits
per key for large sets (a little more for small ones), its false positive
rate is about 0.39% (1/256), and a lookup reads three bytes. A
[`BloomFilter`][] with the same false positive rate takes about 11.5 bits
per key and reads 8 bits.

The constructor cannot be called directly.

#### Static method: `BinaryFuseFilter.from(iterable)`

<!-- YAML
added: REPLACEME
-->

* `iterable` {Iterable} The keys. Duplicate keys are allowed.
* Returns: {BinaryFuseFilter}

Builds a filter. Construction takes time proportional to the number of keys,
and temporarily needs about 50 bytes of memory per key. Building the same
keys gives the same filter.

#### Static method: `BinaryFuseFilter.fromUint8Array(bytes)`

<!-- YAML
added: REPLACEME
-->

* `bytes` {Uint8Array} The result of [`binaryFuseFilter.toUint8Array()`][].
* Returns: {BinaryFuseFilter}

Throws [`ERR_INVALID_ARG_VALUE`][] if `bytes` is not a serialized
`BinaryFuseFilter`.

#### `binaryFuseFilter.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* Returns: {boolean} `false` if `key` is definitely not in the filter, and
  `true` if it probably is.

#### `binaryFuseFilter.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of distinct keys the filter was built from.

#### `binaryFuseFilter.toUint8Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Uint8Array} A serialized copy of the filter.

### Class: `BloomFilter`

<!-- YAML
added: REPLACEME
-->

A Bloom filter: an array of bits, of which each key sets `hashes` bits. The
bits for a key are chosen by double hashing from a 64-bit hash.

#### `new BloomFilter(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `expectedItems` {integer} The number of keys the filter is sized for.
    The filter works with more keys, but its false positive rate goes up.
  * `falsePositiveRate` {number} The false positive rate with
    `expectedItems` keys, greater than `0` and less than `1`.
    **Default:** `0.01`.
  * `bits` {integer} The number of bits, from `1` to `2 ** 32`, rounded up
    to a multiple of 32. Instead of `expectedItems` and `falsePositiveRate`.
  * `hashes` {integer} The number of bits each key sets, from `1` to `64`.
    Required with `bits`.
  * `seed` {integer} A seed for the hash functions, from `0` to
    `2 ** 32 - 1`. **Default:** `0`.

Give either `expectedItems`, with an optional `falsePositiveRate`, or `bits`
and `hashes`. From `expectedItems` _n_ and `falsePositiveRate` _p_, the
filter uses the optimal number of bits, _-n_ ln(_p_) / ln(2)², and of
hashes, (_bits_ / _n_) ln(2). For a 1% false positive rate, that is about
9.6 bits and 7 hashes per key.

#### Static method: `BloomFilter.fromUint8Array(bytes)`

<!-- YAML
added: REPLACEME
-->

* `bytes` {Uint8Array} The result of [`bloomFilter.toUint8Array()`][].
* Returns: {BloomFilter}

Throws [`ERR_INVALID_ARG_VALUE`][] if `bytes` is not a serialized
`BloomFilter`.

#### `bloomFilter.add(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* Returns: {BloomFilter} The filter.

#### `bloomFilter.bits`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of bits.

#### `bloomFilter.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all keys.

#### `bloomFilter.estimateSize()`

<!-- YAML
added: REPLACEME
-->

* Returns: {integer} An estimate of the number of distinct keys that have
  been added, or `Infinity` if every bit is set.

The estimate is computed from the number of bits that are set, which takes
time proportional to the size of the filter.

#### `bloomFilter.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* Returns: {boolean} `false` if `key` was definitely not added, and `true`
  if it probably was.

#### `bloomFilter.hashes`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of bits each key sets.

#### `bloomFilter.merge(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {BloomFilter} A filter with the same `bits`, `hashes` and `seed`.
* Returns: {BloomFilter} The filter.

Adds the keys of `other`. Afterwards, the filter is the same as if every key
added to either filter had been added to it. Throws
[`ERR_INVALID_ARG_VALUE`][] if `other` has different `bits`, `hashes` or
`seed`.

#### `bloomFilter.seed`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

#### `bloomFilter.toUint8Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Uint8Array} A serialized copy of the filter.

### Class: `CountingBloomFilter`

<!-- YAML
added: REPLACEME
-->

A Bloom filter with a 4-bit counter in place of each bit, so that keys can
be deleted. It takes four times the memory of a [`BloomFilter`][] with the
same false positive rate. A counter that reaches 15 stays at 15, because it
no longer knows how many keys share it.

#### `new CountingBloomFilter(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `expectedItems` {integer}
  * `falsePositiveRate` {number} **Default:** `0.01`.
  * `counters` {integer} The number of counters, from `1` to `2 ** 32`,
    rounded up to a multiple of 2. Instead of `expectedItems` and
    `falsePositiveRate`.
  * `hashes` {integer} Required with `counters`.
  * `seed` {integer} **Default:** `0`.

The options are as for [`new BloomFilter()`][], with `counters` in place of
`bits`.

#### Static method: `CountingBloomFilter.fromUint8Array(bytes)`

<!-- YAML
added: REPLACEME
-->

* `bytes` {Uint8Array} The result of
  [`countingBloomFilter.toUint8Array()`][].
* Returns: {CountingBloomFilter}

#### `countingBloomFilter.add(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* Returns: {CountingBloomFilter} The filter.

A key that is added more than once must be deleted as many times.

#### `countingBloomFilter.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all keys.

#### `countingBloomFilter.counters`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of counters.

#### `countingBloomFilter.delete(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* Returns: {boolean} `false` if `key` was definitely not in the filter, in
  which case nothing changes.

Removes `key`. Only delete keys that were added: deleting a key that was not
added, but that the filter reports as a false positive, decrements counters
of other keys, and can make the filter report false negatives for them.

#### `countingBloomFilter.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* Returns: {boolean} `false` if `key` is definitely not in the filter, and
  `true` if it probably is.

#### `countingBloomFilter.hashes`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of counters each key increments.

#### `countingBloomFilter.merge(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {CountingBloomFilter} A filter with the same `counters`, `hashes`
  and `seed`.
* Returns: {CountingBloomFilter} The filter.

Adds the counters of `other` to the counters of this filter. Counters
saturate at 15.

#### `countingBloomFilter.seed`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

#### `countingBloomFilter.toUint8Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Uint8Array} A serialized copy of the filter.

## Sketches

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/sketch.js -->

The `node:structures/sketch` module provides sketches: fixed-size summaries
of a stream of keys that answer questions about it approximately. A
[`HyperLogLog`][] estimates how many distinct keys there are, and a
[`CountMinSketch`][] estimates how often each key occurs. Their memory use
does not grow with the number of keys, unlike a {Set} or a {Map} of
counters, and sketches built in different threads or processes can be
merged.

Keys are strings, numbers, bigints or {ArrayBufferView}s, and are hashed as
by the [`node:structures/filter`][] module: numbers are compared with the
[SameValueZero][] algorithm, keys of different types are different keys,
and any other key throws [`ERR_INVALID_ARG_TYPE`][].

```mjs
import { CountMinSketch, HyperLogLog } from 'node:structures/sketch';

const visitors = new HyperLogLog();
const hits = new CountMinSketch({ epsilon: 0.001, delta: 0.01 });
for (const ip of ['10.0.0.1', '10.0.0.2', '10.0.0.1']) {
  visitors.add(ip);
  hits.add(ip);
}
console.log(visitors.count()); // 2
console.log(hits.estimate('10.0.0.1')); // 2
```

```cjs
const { CountMinSketch, HyperLogLog } = require('node:structures/sketch');

const visitors = new HyperLogLog();
const hits = new CountMinSketch({ epsilon: 0.001, delta: 0.01 });
for (const ip of ['10.0.0.1', '10.0.0.2', '10.0.0.1']) {
  visitors.add(ip);
  hits.add(ip);
}
console.log(visitors.count()); // 2
console.log(hits.estimate('10.0.0.1')); // 2
```

Sketches are not iterable, because they do not store the keys.

### Class: `CountMinSketch`

<!-- YAML
added: REPLACEME
-->

A Count-Min sketch, as described by Graham Cormode and S. Muthukrishnan: a
table of `depth` rows of `width` counters, stored in a {Float64Array}. Each
key adds to one counter in each row, and the estimate for a key is its
smallest counter. An estimate is never less than the true count. With
probability 1 - `delta`, it is at most `epsilon` × `total` more.

#### `new CountMinSketch(options)`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `epsilon` {number} The error bound, as a fraction of the total count,
    greater than `0` and less than `1`. **Default:** `0.001`, when `delta` is
    given.
  * `delta` {number} The probability that an estimate exceeds the error
    bound, greater than `0` and less than `1`. **Default:** `0.01`, when
    `epsilon` is given.
  * `width` {integer} The number of counters in each row. Instead of
    `epsilon` and `delta`.
  * `depth` {integer} The number of rows, from `1` to `32`. **Default:** `4`,
    with `width`.
  * `update` {string} How [`countMinSketch.add()`][] updates the counters.
    With `'standard'`, it adds the count to the key's counter in each row.
    With `'conservative'`, it raises each of them only as far as the key's
    new estimate, which makes estimates more accurate, especially for rare
    keys. **Default:** `'standard'`.
  * `seed` {integer} A seed for the hash functions, from `0` to
    `2 ** 32 - 1`. **Default:** `0`.

Give either `epsilon` and `delta`, or `width` and `depth`. The sketch uses
_e_ / `epsilon` counters per row and ln(1 / `delta`) rows. The table has at
most `2 ** 28` counters.

#### Static method: `CountMinSketch.fromUint8Array(bytes)`

<!-- YAML
added: REPLACEME
-->

* `bytes` {Uint8Array} The result of [`countMinSketch.toUint8Array()`][].
* Returns: {CountMinSketch}

Throws [`ERR_INVALID_ARG_VALUE`][] if `bytes` is not a serialized
`CountMinSketch`.

#### `countMinSketch.add(key[, count])`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* `count` {number} A finite number that is `0` or greater. **Default:** `1`.
* Returns: {number} The new estimate for `key`.

Adds `count` to the count of `key`. The returned estimate makes it cheap to
track the most frequent keys, for example by keeping the keys whose estimate
exceeds a threshold.

#### `countMinSketch.clear()`

<!-- YAML
added: REPLACEME
-->

Resets all counts and `total` to `0`.

#### `countMinSketch.depth`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of rows.

#### `countMinSketch.estimate(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* Returns: {number} The estimated count of `key`, which is never less than
  its true count.

#### `countMinSketch.merge(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {CountMinSketch} A sketch with the same `width`, `depth` and
  `seed`.
* Returns: {CountMinSketch} The sketch.

Adds the counts of `other`. Throws [`ERR_INVALID_ARG_VALUE`][] if `other`
has a different `width`, `depth` or `seed`.

#### `countMinSketch.seed`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

#### `countMinSketch.toUint8Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Uint8Array} A serialized copy of the sketch.

#### `countMinSketch.total`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The sum of all counts that have been added.

#### `countMinSketch.update`

<!-- YAML
added: REPLACEME
-->

* Type: {string} `'standard'` or `'conservative'`.

#### `countMinSketch.width`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of counters in each row.

### Class: `HyperLogLog`

<!-- YAML
added: REPLACEME
-->

A HyperLogLog sketch, with `2 ** precision` one-byte registers and a 64-bit
hash. Its estimates have a relative standard error of about
1.04 / √(`2 ** precision`): 0.81% with the default precision of 14, which
takes 16 KiB. Estimates use the improved estimator described in "New
cardinality estimation algorithms for HyperLogLog sketches" by Otmar Ertl,
which is accurate from small to very large counts without bias correction
tables.

#### `new HyperLogLog([options])`

<!-- YAML
added: REPLACEME
-->

* `options` {Object}
  * `precision` {integer} From `4` to `18`. **Default:** `14`.
  * `seed` {integer} A seed for the hash function, from `0` to
    `2 ** 32 - 1`. **Default:** `0`.

#### Static method: `HyperLogLog.fromUint8Array(bytes)`

<!-- YAML
added: REPLACEME
-->

* `bytes` {Uint8Array} The result of [`hyperLogLog.toUint8Array()`][].
* Returns: {HyperLogLog}

Throws [`ERR_INVALID_ARG_VALUE`][] if `bytes` is not a serialized
`HyperLogLog`.

#### `hyperLogLog.add(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string|number|bigint|ArrayBufferView}
* Returns: {HyperLogLog} The sketch.

#### `hyperLogLog.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all keys.

#### `hyperLogLog.count()`

<!-- YAML
added: REPLACEME
-->

* Returns: {integer} The estimated number of distinct keys that have been
  added.

This takes time proportional to `2 ** precision`.

#### `hyperLogLog.merge(other)`

<!-- YAML
added: REPLACEME
-->

* `other` {HyperLogLog} A sketch with the same `precision` and `seed`.
* Returns: {HyperLogLog} The sketch.

Adds the keys of `other`. Afterwards, the sketch is the same as if every key
added to either sketch had been added to it, so keys added to both are
counted once. Throws [`ERR_INVALID_ARG_VALUE`][] if `other` has a different
`precision` or `seed`.

#### `hyperLogLog.precision`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

#### `hyperLogLog.seed`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

#### `hyperLogLog.toUint8Array()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Uint8Array} A serialized copy of the sketch.

## Tries

<!-- YAML
added: REPLACEME
-->

> Stability: 1.0 - Early development

<!-- source_link=lib/structures/trie.js -->

The `node:structures/trie` module provides maps with string keys that can
find the keys that are prefixes of a string, and the keys that start with a
prefix. Use a trie for routing tables, longest-prefix matching and
autocompletion, instead of testing every key with `startsWith()`. It also
provides [`PatternTrie`][], which finds the pattern with wildcards that
matches a path, such as a URL route or an MQTT topic filter.

```mjs
import { Trie } from 'node:structures/trie';

const routes = new Trie();
routes.set('/api', 'api');
routes.set('/api/users', 'users');
routes.set('/static', 'static');
console.log(routes.longestPrefixEntry('/api/users/42')); // [ '/api/users', 'users' ]
console.log([...routes.keysWithPrefix('/api')]); // [ '/api', '/api/users' ]
```

```cjs
const { Trie } = require('node:structures/trie');

const routes = new Trie();
routes.set('/api', 'api');
routes.set('/api/users', 'users');
routes.set('/static', 'static');
console.log(routes.longestPrefixEntry('/api/users/42')); // [ '/api/users', 'users' ]
console.log([...routes.keysWithPrefix('/api')]); // [ '/api', '/api/users' ]
```

Keys must be strings, and every method that takes a key, text or prefix
throws [`ERR_INVALID_ARG_TYPE`][] for any other value. Keys are compared by
their UTF-16 code units, one at a time, so a prefix can end between the two
code units of a surrogate pair. The empty string is a valid key, and it is a
prefix of every string.

Unlike a {Map}, a trie iterates over its keys in ascending order of their
UTF-16 code units, the order of the default [`Array.prototype.sort()`][],
rather than in insertion order. A key comes before the longer keys that it is
a prefix of. Iterators of a [`Trie`][] are live, with the rules of {Map}
iterators adapted to that order: a key that is added before the iterator
passes its place in the order is visited, a key that is added before the
current position is not, and a key that is deleted before it is reached is
not visited.

A [`FrozenTrie`][] is an immutable trie that is more compact and faster to
search. Create one with [`trie.freeze()`][] or [`FrozenTrie.from()`][]:

```mjs
import { FrozenTrie } from 'node:structures/trie';

const words = FrozenTrie.from([['car', 1], ['card', 2], ['care', 3], ['cat', 4]]);
console.log([...words.keysWithPrefix('car')]); // [ 'car', 'card', 'care' ]
console.log(words.longestPrefixOf('cards')); // 'card'
```

```cjs
const { FrozenTrie } = require('node:structures/trie');

const words = FrozenTrie.from([['car', 1], ['card', 2], ['care', 3], ['cat', 4]]);
console.log([...words.keysWithPrefix('car')]); // [ 'car', 'card', 'care' ]
console.log(words.longestPrefixOf('cards')); // 'card'
```

Looking up an exact key in a trie takes time proportional to the length of
the key, but a {Map} is faster for exact lookups. Use a trie when prefix
operations are needed.

### Class: `Trie`

<!-- YAML
added: REPLACEME
-->

A mutable radix trie that maps string keys to values.

#### `new Trie([entries])`

<!-- YAML
added: REPLACEME
-->

* `entries` {Iterable} `[key, value]` pairs to add, as for
  [`new Map()`][]. When a key appears more than once, the last value is kept.

#### `trie.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all keys.

#### `trie.delete(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string}
* Returns: {boolean} `true` if the trie had the key.

Removes `key`.

#### `trie.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[key, value]` pairs, in key order.

`trie[Symbol.iterator]()` is the same function.

#### `trie.entriesWithPrefix(prefix)`

<!-- YAML
added: REPLACEME
-->

* `prefix` {string}
* Returns: {Iterator} `[key, value]` pairs for the keys that start with
  `prefix`, in key order.

#### `trie.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {string}
  * `trie` {Trie}
* `thisArg` {any}

Calls `callback` for each key, in key order.

#### `trie.freeze()`

<!-- YAML
added: REPLACEME
-->

* Returns: {FrozenTrie}

Returns a [`FrozenTrie`][] with the same entries. Later changes to the trie
do not affect it.

#### `trie.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string}
* Returns: {any} The value, or `undefined` when the trie does not have `key`.

#### `trie.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string}
* Returns: {boolean}

#### `trie.hasPrefix(prefix)`

<!-- YAML
added: REPLACEME
-->

* `prefix` {string}
* Returns: {boolean} `true` if any key starts with `prefix`.

#### `trie.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys, in key order.

#### `trie.keysWithPrefix(prefix)`

<!-- YAML
added: REPLACEME
-->

* `prefix` {string}
* Returns: {Iterator} The keys that start with `prefix`, in key order.

The iterator is lazy: it finds each key when it is asked for it.

#### `trie.longestPrefixEntry(text)`

<!-- YAML
added: REPLACEME
-->

* `text` {string}
* Returns: {Array|undefined} The longest key that is a prefix of `text` and
  its value, as a `[key, value]` pair, or `undefined` when no key is a prefix
  of `text`.

#### `trie.longestPrefixOf(text)`

<!-- YAML
added: REPLACEME
-->

* `text` {string}
* Returns: {string|undefined} The longest key that is a prefix of `text`, or
  `undefined` when no key is a prefix of `text`.

A key that is equal to `text` is a prefix of it.

#### `trie.set(key, value)`

<!-- YAML
added: REPLACEME
-->

* `key` {string}
* `value` {any}
* Returns: {Trie} The trie.

Sets the value for `key`.

#### `trie.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of keys.

#### `trie.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, in key order.

#### `trie.valuesWithPrefix(prefix)`

<!-- YAML
added: REPLACEME
-->

* `prefix` {string}
* Returns: {Iterator} The values of the keys that start with `prefix`, in
  key order.

### Class: `FrozenTrie`

<!-- YAML
added: REPLACEME
-->

An immutable trie. It has the same read methods as [`Trie`][], and no
`set()`, `delete()` or `clear()`. The keys that start with a prefix are
stored together, so `keysWithPrefix()` and the other prefix iterators do not
need to search for each key.

#### `new FrozenTrie([entries])`

<!-- YAML
added: REPLACEME
-->

* `entries` {Iterable} `[key, value]` pairs. When a key appears more than
  once, the last value is kept.

The same as [`FrozenTrie.from()`][].

#### Static method: `FrozenTrie.from(entries)`

<!-- YAML
added: REPLACEME
-->

* `entries` {Iterable} `[key, value]` pairs. When a key appears more than
  once, the last value is kept.
* Returns: {FrozenTrie}

#### `frozenTrie.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[key, value]` pairs, in key order.

`frozenTrie[Symbol.iterator]()` is the same function.

#### `frozenTrie.entriesWithPrefix(prefix)`

<!-- YAML
added: REPLACEME
-->

* `prefix` {string}
* Returns: {Iterator} `[key, value]` pairs for the keys that start with
  `prefix`, in key order.

#### `frozenTrie.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `key` {string}
  * `frozenTrie` {FrozenTrie}
* `thisArg` {any}

Calls `callback` for each key, in key order.

#### `frozenTrie.get(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string}
* Returns: {any} The value, or `undefined` when the trie does not have `key`.

#### `frozenTrie.has(key)`

<!-- YAML
added: REPLACEME
-->

* `key` {string}
* Returns: {boolean}

#### `frozenTrie.hasPrefix(prefix)`

<!-- YAML
added: REPLACEME
-->

* `prefix` {string}
* Returns: {boolean} `true` if any key starts with `prefix`.

#### `frozenTrie.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The keys, in key order.

#### `frozenTrie.keysWithPrefix(prefix)`

<!-- YAML
added: REPLACEME
-->

* `prefix` {string}
* Returns: {Iterator} The keys that start with `prefix`, in key order.

#### `frozenTrie.longestPrefixEntry(text)`

<!-- YAML
added: REPLACEME
-->

* `text` {string}
* Returns: {Array|undefined} The longest key that is a prefix of `text` and
  its value, as a `[key, value]` pair, or `undefined`.

#### `frozenTrie.longestPrefixOf(text)`

<!-- YAML
added: REPLACEME
-->

* `text` {string}
* Returns: {string|undefined} The longest key that is a prefix of `text`, or
  `undefined`.

#### `frozenTrie.size`

<!-- YAML
added: REPLACEME
-->

* Type: {number}

The number of keys.

#### `frozenTrie.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, in key order.

#### `frozenTrie.valuesWithPrefix(prefix)`

<!-- YAML
added: REPLACEME
-->

* `prefix` {string}
* Returns: {Iterator} The values of the keys that start with `prefix`, in
  key order.

### Class: `PatternTrie`

<!-- YAML
added: REPLACEME
-->

A map from patterns with wildcards to values, which finds the pattern that
matches a path. Use it to route URL paths to handlers, or message topics to
subscribers, instead of testing every pattern or regular expression in turn.

```mjs
import { PatternTrie } from 'node:structures/trie';

const routes = new PatternTrie();
routes.set('/users', 'list');
routes.set('/users/:id', 'show');
routes.set('/users/:id/posts/:post', 'post');
routes.set('/static/*', 'file');

const captures = [];
console.log(routes.match('/users/42/posts/7', captures)); // 'post'
console.log(captures); // [ '42', '7' ]
console.log(routes.lookup('/static/css/site.css'));
// {
//   pattern: '/static/*',
//   value: 'file',
//   params: Object <[Object: null prototype] {}> { '*': 'css/site.css' }
// }
```

```cjs
const { PatternTrie } = require('node:structures/trie');

const routes = new PatternTrie();
routes.set('/users', 'list');
routes.set('/users/:id', 'show');
routes.set('/users/:id/posts/:post', 'post');
routes.set('/static/*', 'file');

const captures = [];
console.log(routes.match('/users/42/posts/7', captures)); // 'post'
console.log(captures); // [ '42', '7' ]
console.log(routes.lookup('/static/css/site.css'));
// {
//   pattern: '/static/*',
//   value: 'file',
//   params: Object <[Object: null prototype] {}> { '*': 'css/site.css' }
// }
```

Patterns and paths are split into segments by a separator, `'/'` by default.
There are two built-in syntaxes for wildcards, in which a wildcard always
stands for whole segments:

* `'path'` (the default), as in URL routers: a segment `:name` matches one
  segment that is not empty, captured as `name`. A last segment `*` matches
  the rest of the path, including separators, and is captured as `'*'`. It
  matches when the path has the separator before it, so `'/static/*'`
  matches `'/static/'` but not `'/static'`. The names of the parameters of a
  pattern must differ. `:` after the start of a segment, and `*` with other
  characters in its segment, are literal.
* `'mqtt'`, as in [MQTT topic filters][]: a level `+` matches one level,
  which can be empty. A last level `#` matches any number of levels, including
  none, so `'sport/#'` matches `'sport'`, `'sport/'` and
  `'sport/tennis/player1'`. `+` and `#` can only be whole levels. Captures are
  keyed `'0'`, `'1'` and so on for `+`, and `'#'` for `#`. A `#` that matches
  no levels captures `undefined`. A pattern that starts with a wildcard does not
  match a path that starts with `$`, such as `'$SYS/uptime'`.

For any other syntax, such as one with parameters that must match a regular
expression or several parameters in one segment, give the trie a function
that parses patterns. See [Pattern syntax functions][].

When more than one pattern matches a path, [`patternTrie.match()`][] returns
the most specific one. Comparing the segments of the patterns from the start,
at the first position where they differ, a literal segment comes before a
parameter, which comes before a tail wildcard. A pattern that ends there comes
before a tail wildcard that matches no levels. For example, `'/users/new'`
comes before `'/users/:id'`, which comes before `'/users/*'`. Matching follows
the path through the trie, and goes back to try a wildcard when a literal
branch fails, but it never visits a part of the trie twice. A `select`
function given to `match()` or `lookup()` can reject a pattern that matches,
such as a route for another host, to go on to the next one.

With the `caseFolding: 'ascii'` option, the literal parts of patterns match
the ASCII letters `A` to `Z` in either case. Captures keep the case of the
path, and parameter patterns test it as it is. Other letters are compared
exactly.

Two patterns that differ only in the names of their parameters, such as
`'/users/:id'` and `'/users/:name'`, would match the same paths. Adding the
second one throws [`ERR_INVALID_ARG_VALUE`][].

Patterns are kept in insertion order, and iteration follows the rules for
{Map} iterators. Setting a pattern that is already in the trie changes its
value and keeps its place.

#### `new PatternTrie([entries[, options]])`

<!-- YAML
added: REPLACEME
-->

* `entries` {Iterable} `[pattern, value]` pairs to add. When a pattern
  appears more than once, the last value is kept.
* `options` {Object}
  * `separator` {string} A single UTF-16 code unit that separates segments.
    It can't be a wildcard character of a built-in syntax, or an ASCII letter
    when `caseFolding` is `'ascii'`. **Default:** `'/'`.
  * `syntax` {string|Function} `'path'`, `'mqtt'`, or a function that parses
    patterns. See [Pattern syntax functions][]. **Default:** `'path'`.
  * `caseFolding` {string} `'none'`, or `'ascii'` to match the ASCII letters
    in literals in either case. **Default:** `'none'`.

#### `patternTrie.caseFolding`

<!-- YAML
added: REPLACEME
-->

* Type: {string} `'none'` or `'ascii'`.

#### `patternTrie.clear()`

<!-- YAML
added: REPLACEME
-->

Removes all patterns.

#### `patternTrie.delete(pattern)`

<!-- YAML
added: REPLACEME
-->

* `pattern` {string}
* Returns: {boolean} `true` if the trie had the pattern.

Removes `pattern`.

#### `patternTrie.entries()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} `[pattern, value]` pairs, in insertion order.

`patternTrie[Symbol.iterator]()` is the same function.

#### `patternTrie.forEach(callback[, thisArg])`

<!-- YAML
added: REPLACEME
-->

* `callback` {Function}
  * `value` {any}
  * `pattern` {string}
  * `patternTrie` {PatternTrie}
* `thisArg` {any}

Calls `callback` for each pattern, in insertion order.

#### `patternTrie.get(pattern)`

<!-- YAML
added: REPLACEME
-->

* `pattern` {string}
* Returns: {any} The value of `pattern`, or `undefined`.

Looks up a pattern by its text. Use [`patternTrie.match()`][] to find the
pattern that matches a path.

#### `patternTrie.has(pattern)`

<!-- YAML
added: REPLACEME
-->

* `pattern` {string}
* Returns: {boolean}

#### `patternTrie.keys()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The patterns, in insertion order.

#### `patternTrie.lookup(path[, select])`

<!-- YAML
added: REPLACEME
-->

* `path` {string}
* `select` {Function} See [`patternTrie.match()`][].
* Returns: {Object|undefined}
  * `pattern` {string} The pattern that matched.
  * `value` {any} Its value, or what `select` returned for it.
  * `params` {Object} An object that maps the key of each wildcard to the text
    that it matched. It inherits no properties: its prototype is an empty,
    frozen object.

Finds the pattern that matches `path`, like [`patternTrie.match()`][], or
returns `undefined` if none does.

#### `patternTrie.match(path[, captures[, select]])`

<!-- YAML
added: REPLACEME
-->

* `path` {string}
* `captures` {string\[]} If a pattern matches, this array is set to the text
  that each wildcard of the pattern matched, in order.
* `select` {Function} Called for the patterns that match, from the most
  specific, until it returns a value other than `undefined`.
  * `value` {any} The value of the pattern.
  * `pattern` {string} The pattern.
  * Returns: {any} `undefined` to go on to the next pattern, or the result.
* Returns: {any} The value of the pattern that matches `path`, or what
  `select` returned for it, or `undefined` if no pattern matches.

`match()` does not allocate anything but the captured strings, so it is
faster than [`patternTrie.lookup()`][]. Reuse one `captures` array for many
calls.

A `select` function lets the values of patterns hold more than one candidate,
such as handlers for different hosts or versions, and still fall back to a less
specific pattern when none of them applies. It can match paths, in this trie or
others, but changing the trie while it runs throws [`ERR_INVALID_STATE`][].

#### `patternTrie.matchAll(path)`

<!-- YAML
added: REPLACEME
-->

* `path` {string}
* Returns: {Array} `[pattern, value]` pairs for all the patterns that match
  `path`, most specific first.

Use this to deliver a message to every subscriber whose topic filter matches.

#### `patternTrie.separator`

<!-- YAML
added: REPLACEME
-->

* Type: {string}

#### `patternTrie.set(pattern, value)`

<!-- YAML
added: REPLACEME
-->

* `pattern` {string}
* `value` {any}
* Returns: {PatternTrie} The trie.

Adds `pattern`, or changes its value if the trie already has it. Throws
[`ERR_INVALID_ARG_VALUE`][] if the pattern is not valid in the syntax of the
trie, or if the trie has a different pattern that differs from it only in the
names of its parameters.

#### `patternTrie.size`

<!-- YAML
added: REPLACEME
-->

* Type: {integer}

The number of patterns.

#### `patternTrie.syntax`

<!-- YAML
added: REPLACEME
-->

* Type: {string|Function} `'path'`, `'mqtt'`, or the syntax function.

#### `patternTrie.values()`

<!-- YAML
added: REPLACEME
-->

* Returns: {Iterator} The values, in insertion order.

### Pattern syntax functions

A function given as the `syntax` option of a [`PatternTrie`][] is called with
each pattern that is added, and returns the pattern as an array of tokens:

* A string is literal text, which can include separators. Strings next to each
  other are joined.
* `{ type: 'param', ... }` is a parameter, which matches the text from its
  position to the next separator, or to the end of the path. It can start in
  the middle of a segment, after a literal.
  * `name` {string} The key of the capture, which is the whole text.
  * `names` {string\[]} The keys of the captures, which are the capture groups
    of `pattern`, instead of `name`. `pattern` must have one group for each
    name, and a group that does not take part in the match captures
    `undefined`.
  * `pattern` {RegExp} If given, the text must match it, as by
    [`RegExp.prototype.exec()`][]. It is not anchored, so add `^` and `$` to
    match the whole text. The trie keeps a copy without the `g` and `y` flags,
    so later changes to `pattern` have no effect.
  * `minLength` {integer} The minimum length of each capture. **Default:**
    `1`.
  * `maxLength` {integer} The maximum length of each capture. **Default:**
    `Infinity`.
  * `priority` {integer} A 32-bit integer. **Default:** `0`.
* `{ type: 'tail', name, minSegments }` is a tail wildcard, which matches the
  rest of the path, including separators, and must be the last token.
  * `name` {string} The key of the capture.
  * `minSegments` {integer} `1`, or `0` to also match when the path ends just
    before the separator in front of the tail, which must then be the last
    code unit of the literal before it. **Default:** `1`.

The keys of the captures of a pattern must differ. The built-in syntaxes are
equivalent to these functions: in `'path'` syntax, `:id` is
`{ type: 'param', name: 'id' }` and `*` is `{ type: 'tail', name: '*' }`, and
in `'mqtt'` syntax, `+` is `{ type: 'param', name: '0', minLength: 0 }` and `#`
is `{ type: 'tail', name: '#', minSegments: 0 }`.

At each position, a literal comes before the parameters, which come before a
tail. The parameters are tried from the highest `priority` down, and with equal
priorities, those with a `pattern` before those without, and otherwise in the
order in which they were added. Parameters with the same `pattern` (source and
flags), number of captures, bounds and priority are the same parameter, so two
patterns that differ only in their keys conflict, and adding the second throws
[`ERR_INVALID_ARG_VALUE`][]. So does a token that is not valid. If the function
does not return an array, [`ERR_INVALID_RETURN_VALUE`][] is thrown, and for a
token property of the wrong type, [`ERR_INVALID_RETURN_PROPERTY_VALUE`][].

```mjs
import { PatternTrie } from 'node:structures/trie';

// '{name}' matches a segment, and '{name:regex}' one that matches the
// regular expression.
function syntax(pattern) {
  return pattern.split(/(\{[^}]+\})/).filter(Boolean).map((part) => {
    if (part[0] !== '{') return part;
    const [name, source] = part.slice(1, -1).split(':');
    if (source === undefined) return { type: 'param', name };
    return { type: 'param', name, pattern: new RegExp(`^${source}$`) };
  });
}

const routes = new PatternTrie(undefined, { syntax });
routes.set('/users/me', 'me');
routes.set('/users/{id:\\d+}', 'user');
routes.set('/users/{name}', 'profile');
const captures = [];
console.log(routes.match('/users/42', captures)); // 'user'
console.log(captures); // [ '42' ]
console.log(routes.match('/users/ada')); // 'profile'
console.log(routes.match('/users/me')); // 'me'
```

```cjs
const { PatternTrie } = require('node:structures/trie');

// '{name}' matches a segment, and '{name:regex}' one that matches the
// regular expression.
function syntax(pattern) {
  return pattern.split(/(\{[^}]+\})/).filter(Boolean).map((part) => {
    if (part[0] !== '{') return part;
    const [name, source] = part.slice(1, -1).split(':');
    if (source === undefined) return { type: 'param', name };
    return { type: 'param', name, pattern: new RegExp(`^${source}$`) };
  });
}

const routes = new PatternTrie(undefined, { syntax });
routes.set('/users/me', 'me');
routes.set('/users/{id:\\d+}', 'user');
routes.set('/users/{name}', 'profile');
const captures = [];
console.log(routes.match('/users/42', captures)); // 'user'
console.log(captures); // [ '42' ]
console.log(routes.match('/users/ada')); // 'profile'
console.log(routes.match('/users/me')); // 'me'
```

To match several parameters in one segment, such as `/:from-:to`, use one
parameter with `names` and a `pattern` with a group for each, such as
`/^(.+?)-(.+)$/`.

[MQTT topic filters]: https://docs.oasis-open.org/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html
[Pattern syntax functions]: #pattern-syntax-functions
[SIEVE]: https://www.usenix.org/conference/nsdi24/presentation/zhang-yazhuo
[SameValueZero]: https://tc39.es/ecma262/#sec-samevaluezero
[Sorted map ordering]: #sorted-map-ordering
[Sorted map ranges and iteration]: #sorted-map-ranges-and-iteration
[`--experimental-structures`]: cli.md#--experimental-structures
[`@nodejs/structures`]: https://github.com/jasnell/node-structures
[`Array.prototype.at()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/at
[`Array.prototype.sort()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/sort
[`BiMap`]: #class-bimap
[`BinaryFuseFilter.from()`]: #static-method-binaryfusefilterfromiterable
[`BinaryFuseFilter`]: #class-binaryfusefilter
[`BitSet`]: #class-bitset
[`BloomFilter`]: #class-bloomfilter
[`Channel`]: #class-channel
[`CountMinSketch`]: #class-countminsketch
[`Counter`]: #class-counter
[`CountingBloomFilter`]: #class-countingbloomfilter
[`DisjointSet`]: #class-disjointset
[`ERR_INVALID_ARG_TYPE`]: errors.md#err_invalid_arg_type
[`ERR_INVALID_ARG_VALUE`]: errors.md#err_invalid_arg_value
[`ERR_INVALID_RETURN_PROPERTY_VALUE`]: errors.md#err_invalid_return_property_value
[`ERR_INVALID_RETURN_VALUE`]: errors.md#err_invalid_return_value
[`ERR_INVALID_STATE`]: errors.md#err_invalid_state
[`ERR_OUT_OF_RANGE`]: errors.md#err_out_of_range
[`FenwickTree`]: #class-fenwicktree
[`Float64PriorityQueue`]: #class-float64priorityqueue
[`Float64RingBuffer`]: #class-float64ringbuffer
[`Float64SegmentTree`]: #class-float64segmenttree
[`FrozenTrie.from()`]: #static-method-frozentriefromentries
[`FrozenTrie`]: #class-frozentrie
[`HyperLogLog`]: #class-hyperloglog
[`IndexedPriorityQueue`]: #class-indexedpriorityqueue
[`IntervalTree`]: #class-intervaltree
[`KeyedDisjointSet`]: #class-keyeddisjointset
[`LRUCache`]: #class-lrucache
[`LinkedList`]: #class-linkedlist
[`Map.prototype.getOrInsertComputed()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map/getOrInsertComputed
[`MultiMap`]: #class-multimap
[`Object.is()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/is
[`ObjectPool`]: #class-objectpool
[`PatternTrie`]: #class-patterntrie
[`PersistentMapBuilder`]: #class-persistentmapbuilder
[`PersistentMap`]: #class-persistentmap
[`PersistentSetBuilder`]: #class-persistentsetbuilder
[`PersistentSet`]: #class-persistentset
[`PooledObject`]: #class-pooledobject
[`PriorityQueue`]: #class-priorityqueue
[`RegExp.prototype.exec()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp/exec
[`RingBuffer`]: #class-ringbuffer
[`SegmentTree`]: #class-segmenttree
[`SetMultiMap`]: #class-setmultimap
[`SieveCache`]: #class-sievecache
[`SlidingWindow`]: #class-slidingwindow
[`SortedMap`]: #class-sortedmap
[`SortedSet`]: #class-sortedset
[`Symbol.for()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/for
[`Trie`]: #class-trie
[`binaryFuseFilter.toUint8Array()`]: #binaryfusefiltertouint8array
[`bitSet.add()`]: #bitsetaddindex
[`bitSet.union()`]: #bitsetunionother
[`bitSet.values()`]: #bitsetvalues
[`bloomFilter.estimateSize()`]: #bloomfilterestimatesize
[`bloomFilter.toUint8Array()`]: #bloomfiltertouint8array
[`countMinSketch.add()`]: #countminsketchaddkey-count
[`countMinSketch.toUint8Array()`]: #countminsketchtouint8array
[`countingBloomFilter.toUint8Array()`]: #countingbloomfiltertouint8array
[`fenwickTree.lowerBound()`]: #fenwicktreelowerboundtarget
[`hyperLogLog.toUint8Array()`]: #hyperloglogtouint8array
[`intervalTree.overlapping()`]: #intervaltreeoverlappinglow-high
[`linkedList.has()`]: #linkedlisthashandle
[`lruCache.set()`]: #lrucachesetkey-value-options
[`multiMap.count()`]: #multimapcountkey
[`multiMap.get()`]: #multimapgetkey
[`multiMap.has()`]: #multimaphaskey-value
[`multiMap.valuesOf()`]: #multimapvaluesofkey
[`new BloomFilter()`]: #new-bloomfilteroptions
[`new Float64PriorityQueue()`]: #new-float64priorityqueueoptions
[`new IndexedPriorityQueue()`]: #new-indexedpriorityqueueoptions
[`new IntervalTree()`]: #new-intervaltreeoptions
[`new LRUCache()`]: #new-lrucacheoptions
[`new Map()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map/Map
[`new PriorityQueue()`]: #new-priorityqueueoptions
[`new RingBuffer()`]: #new-ringbufferoptions
[`new SlidingWindow()`]: #new-slidingwindowoptions
[`new SortedMap()`]: #new-sortedmapiterable-options
[`node:structures/filter`]: #membership-filters
[`objectPool.acquire()`]: #objectpoolacquire
[`objectPool.acquireDisposable()`]: #objectpoolacquiredisposable
[`objectPool.release()`]: #objectpoolreleaseobject
[`patternTrie.lookup()`]: #patterntrielookuppath-select
[`patternTrie.match()`]: #patterntriematchpath-captures-select
[`persistentMap.asMutable()`]: #persistentmapasmutable
[`set.entries()`]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Set/entries
[`setMultiMap.count()`]: #setmultimapcountkey
[`setMultiMap.get()`]: #setmultimapgetkey
[`setMultiMap.has()`]: #setmultimaphaskey-value
[`setMultiMap.valuesOf()`]: #setmultimapvaluesofkey
[`sortedMap.keysBetween()`]: #sortedmapkeysbetweenlow-high-options
[`sortedSet.values()`]: #sortedsetvalues
[`trie.freeze()`]: #triefreeze
