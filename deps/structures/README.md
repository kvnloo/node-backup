# @nodejs/structures

Collection data structures for Node.js: the queues, caches, heaps, sorted
maps, tries and filters that applications commonly implement for themselves.

> [!WARNING]
> This module is under active development. Until 1.0.0, breaking changes may
> happen in minor releases.

## Installation

```sh
npm install @nodejs/structures
```

Node.js 24.6.0 or later is required.

## Modules

Each data structure family is its own module, loaded from a subpath of the
package:

| Module                           | Data structures                            |
| -------------------------------- | ------------------------------------------ |
| `@nodejs/structures/ringbuffer`  | Double-ended queues and bounded windows    |
| `@nodejs/structures/cache`       | LRU and SIEVE caches                       |
| `@nodejs/structures/range`       | Fenwick, segment and interval trees        |
| `@nodejs/structures/heap`        | Priority queues                            |
| `@nodejs/structures/disjointset` | Disjoint sets (union-find)                 |
| `@nodejs/structures/channel`     | Asynchronous channels                      |
| `@nodejs/structures/persistent`  | Persistent (immutable) maps and sets       |
| `@nodejs/structures/sortedmap`   | Sorted maps and sets                       |
| `@nodejs/structures/linkedlist`  | Doubly linked lists                        |
| `@nodejs/structures/pool`        | Object pools                               |
| `@nodejs/structures/multimap`    | Multimaps, bidirectional maps and counters |
| `@nodejs/structures/bitset`      | Sets of small integers                     |
| `@nodejs/structures/filter`      | Bloom and binary fuse filters              |
| `@nodejs/structures/sketch`      | HyperLogLog and Count-Min sketches         |
| `@nodejs/structures/trie`        | Prefix trees and pattern matching          |

```cjs
const { RingBuffer } = require('@nodejs/structures/ringbuffer');

const queue = new RingBuffer();
queue.push(1);
queue.push(2);
console.log(queue.shift()); // 1
```

```mjs
import { LRUCache } from '@nodejs/structures/cache';

const cache = new LRUCache({ capacity: 2 });
cache.set('a', 1);
cache.set('b', 2);
cache.set('c', 3);
console.log(cache.has('a')); // false
```

The modules share a set of conventions:

* Keys and values are compared with the SameValueZero algorithm, as in `Map`
  and `Set`.
* Structures that can be iterated have `keys()`, `values()`, `entries()`,
  `forEach()` and `[Symbol.iterator]()` methods, and their iterators are live,
  following the rules for `Map` iterators.
* The size of a structure is its `size` property.
* Classes with a `Float64` prefix store numbers unboxed in typed arrays.
* Structures that are much faster when they cannot change are built from a
  mutable structure with `freeze()` or a static `from()` method.

## Documentation

See the [API reference](./doc/api.md), which starts with a guide to choosing a
structure.

## Development

```sh
npm install
npm test            # Run the tests
npm run test:types  # Check the TypeScript declarations
npm run lint        # Lint the code
npm run bench       # Run the benchmarks
```

Library code uses the built-ins captured in `lib/internal/primordials.js`,
and errors and validators that match those of Node.js core, following the
conventions of Node.js core, so that it can be vendored into Node.js.

## Code of Conduct

This project follows the [Node.js Code of Conduct](./CODE_OF_CONDUCT.md).

## License

[MIT](./LICENSE)
