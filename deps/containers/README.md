# @nodejs/containers

Collection data structures for Node.js: the queues, caches, heaps, sorted
maps, tries and filters that applications commonly implement for themselves.

> [!WARNING]
> This module is under active development. Until 1.0.0, breaking changes may
> happen in minor releases.

## Installation

```sh
npm install @nodejs/containers
```

Node.js 24.6.0 or later is required.

## Modules

Each data structure family is its own module, loaded from a subpath of the
package:

| Module                           | Data structures                            |
| -------------------------------- | ------------------------------------------ |
| `@nodejs/containers/ringbuffer`  | Double-ended queues and bounded windows    |
| `@nodejs/containers/cache`       | LRU and SIEVE caches                       |
| `@nodejs/containers/range`       | Fenwick, segment and interval trees        |
| `@nodejs/containers/heap`        | Priority queues                            |
| `@nodejs/containers/disjointset` | Disjoint sets (union-find)                 |
| `@nodejs/containers/channel`     | Asynchronous channels                      |
| `@nodejs/containers/persistent`  | Persistent (immutable) maps and sets       |
| `@nodejs/containers/sortedmap`   | Sorted maps and sets                       |
| `@nodejs/containers/linkedlist`  | Doubly linked lists                        |
| `@nodejs/containers/pool`        | Object pools                               |
| `@nodejs/containers/multimap`    | Multimaps, bidirectional maps and counters |
| `@nodejs/containers/bitset`      | Sets of small integers                     |
| `@nodejs/containers/filter`      | Bloom and binary fuse filters              |
| `@nodejs/containers/sketch`      | HyperLogLog and Count-Min sketches         |
| `@nodejs/containers/trie`        | Prefix trees and pattern matching          |

```cjs
const { RingBuffer } = require('@nodejs/containers/ringbuffer');

const queue = new RingBuffer();
queue.push(1);
queue.push(2);
console.log(queue.shift()); // 1
```

```mjs
import { LRUCache } from '@nodejs/containers/cache';

const cache = new LRUCache({ capacity: 2 });
cache.set('a', 1);
cache.set('b', 2);
cache.set('c', 3);
console.log(cache.has('a')); // false
```

The modules share a set of conventions:

* Keys and values are compared with the SameValueZero algorithm, as in `Map`
  and `Set`.
* Containers that can be iterated have `keys()`, `values()`, `entries()`,
  `forEach()` and `[Symbol.iterator]()` methods, and their iterators are live,
  following the rules for `Map` iterators.
* The size of a container is its `size` property.
* Classes with a `Float64` prefix store numbers unboxed in typed arrays.
* Structures that are much faster when they cannot change are built from a
  mutable container with `freeze()` or a static `from()` method.

## Documentation

See the [API reference](./doc/api.md), which starts with a guide to choosing a
container.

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
