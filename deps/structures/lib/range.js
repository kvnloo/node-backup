'use strict';

const {
  Array,
  ArrayPrototypePush,
  Float64Array,
  FunctionPrototypeCall,
  Int32Array,
  MathClz32,
  NumberIsNaN,
  SymbolIterator,
  TypedArrayPrototypeFill,
  TypedArrayPrototypeSet,
  TypedArrayPrototypeSlice,
  Uint8Array,
} = require('./internal/primordials');

const {
  codes: {
    ERR_INVALID_ARG_TYPE,
    ERR_INVALID_ARG_VALUE,
    ERR_OUT_OF_RANGE,
  },
} = require('./internal/errors');
const {
  validateFunction,
  validateInteger,
  validateObject,
  validateOneOf,
} = require('./internal/validators');
const {
  sortNumbers,
} = require('./internal/sort');
const {
  customInspectSymbol,
  kEmptyObject,
} = require('./internal/util');
const {
  defineMethodAlias,
  kEntries,
  kKeys,
  kMaxPowerOfTwo,
  kValues,
  sameValueZero,
  setToStringTag,
  setupIteratorClass,
} = require('./internal/structures');

// Shared helpers.

function inspectStructure(name, size, array, depth, options, inspect) {
  if (depth < 0) return options.stylize(`[${name}]`, 'special');
  const opts = {
    ...options,
    depth: options.depth == null ? null : options.depth - 1,
  };
  return `${name}(${size}) ${inspect(array, opts)}`;
}

function validateSize(size, name) {
  validateInteger(size, name, 0, kMaxPowerOfTwo);
}

// The slow path of the index checks below: throws the error for an index that
// is not an integer from 0 to max.
function throwIndex(name, value, max) {
  validateInteger(value, name);
  throw new ERR_OUT_OF_RANGE(name, `>= 0 && <= ${max}`, value);
}

// For a number, (x >>> 0) === x is false unless it is an integer from 0 to
// 2 ** 32 - 1.
function isUint32(value) {
  return typeof value === 'number' && (value >>> 0) === value;
}

// Checks that index is an integer from 0 to size - 1.
function checkIndex(index, size) {
  if (!isUint32(index) || index >= size) {
    throwIndex('index', index, size - 1);
  }
}

// Checks that 0 <= start <= end <= size.
function checkRange(start, end, size) {
  if (!isUint32(end) || end > size) throwIndex('end', end, size);
  if (!isUint32(start) || start > end) throwIndex('start', start, end);
}

function validateFinite(value, name) {
  if (typeof value !== 'number') {
    throw new ERR_INVALID_ARG_TYPE(name, 'number', value);
  }
  // value - value is NaN for NaN and the infinities.
  if (value - value !== 0) {
    throw new ERR_OUT_OF_RANGE(name, 'a finite number', value);
  }
}

function validateNotNaN(value, name) {
  if (typeof value !== 'number') {
    throw new ERR_INVALID_ARG_TYPE(name, 'number', value);
  }
  if (NumberIsNaN(value)) {
    throw new ERR_INVALID_ARG_VALUE(name, value, 'must not be NaN');
  }
}

function filledArray(n, value) {
  const array = [];
  for (let i = 0; i < n; i++) ArrayPrototypePush(array, value);
  return array;
}

// Iterates over the items of a structure with a fixed number of items that
// are addressed by index: FenwickTree and the segment trees. Their size never
// changes, so following the rules for Map iterators only means reading each
// item when it is reached, which makes iterators see updates to items they
// have not reached yet.
class IndexedIterator {
  #structure;
  #state;
  #kind = 0;
  #index = 0;

  constructor(structure, state, kind) {
    this.#structure = structure;
    this.#state = state;
    this.#kind = kind;
  }

  next() {
    const structure = this.#structure;
    if (structure === undefined) {
      return { value: undefined, done: true };
    }
    const index = this.#index;
    const state = this.#state;
    if (index >= state.size(structure)) {
      this.#structure = undefined;
      return { value: undefined, done: true };
    }
    this.#index = index + 1;
    let value;
    if (this.#kind === kValues) {
      value = state.value(structure, index);
    } else if (this.#kind === kKeys) {
      value = index;
    } else {
      value = [index, state.value(structure, index)];
    }
    return { value, done: false };
  }
}

setupIteratorClass(IndexedIterator, 'Range Iterator');

function indexedForEach(structure, state, callback, thisArg) {
  validateFunction(callback, 'callback');
  for (let i = 0; i < state.size(structure); i++) {
    FunctionPrototypeCall(callback, thisArg, state.value(structure, i), i,
                          structure);
  }
}

// Returns the largest power of two that is <= n, or 0 when n is 0.
function highestPowerOfTwo(n) {
  return n === 0 ? 0 : 2 ** (31 - MathClz32(n));
}

let fenwickTreeState;

// Loops over the input of a static from() are kept in functions of their own.
// When V8 optimizes the first long call on stack replacement, the optimized
// code would otherwise include the code after the loop, which has no type
// feedback yet, and deoptimize there on every later call.
function collectFinite(iterable) {
  const array = [];
  for (const value of iterable) {
    validateFinite(value, 'value');
    array[array.length] = value;
  }
  return array;
}

function collect(iterable) {
  const array = [];
  for (const value of iterable) array[array.length] = value;
  return array;
}

function collectNotNaN(iterable) {
  const array = [];
  for (const value of iterable) {
    validateNotNaN(value, 'value');
    array[array.length] = value;
  }
  return array;
}

// Copies the n leaves of a segment tree into tree[n..2n).
function copyLeaves(tree, array, n) {
  for (let i = 0; i < n; i++) tree[n + i] = array[i];
}

function combineLevels(tree, n, combine) {
  for (let i = n - 1; i > 0; i--) {
    tree[i] = combine(tree[2 * i], tree[2 * i + 1]);
  }
}

function combineFloat64Levels(tree, n, operation) {
  for (let i = n - 1; i > 0; i--) {
    const a = tree[2 * i];
    const b = tree[2 * i + 1];
    if (operation === kSum) tree[i] = a + b;
    else if (operation === kMin) tree[i] = a < b ? a : b;
    else tree[i] = a > b ? a : b;
  }
}

// Copies n values into values and into tree[1..n], and returns the number of
// negative values.
function copyValues(array, n, values, tree) {
  let negatives = 0;
  for (let i = 0; i < n; i++) {
    const value = array[i];
    values[i] = value;
    tree[i + 1] = value;
    if (value < 0) negatives++;
  }
  return negatives;
}

// Adds each node into its parent, in increasing order, so that every node is
// complete before it is added.
function buildFenwick(tree, n) {
  for (let i = 1; i <= n; i++) {
    const parent = i + (i & -i);
    if (parent <= n) tree[parent] += tree[i];
  }
}

/**
 * A Fenwick tree, or binary indexed tree, of numbers. Updating a value and
 * computing the sum of a range of values both take O(log n) time.
 */
class FenwickTree {
  // tree[i] for 1 <= i <= size holds the sum of values[i - (i & -i), i).
  #tree;
  // The values themselves, so that get() is O(1) and exact.
  #values;
  #size = 0;
  // The number of negative values. While it is 0, the prefix sums never
  // decrease, and lowerBound() and upperBound() can use a binary search.
  #negatives = 0;

  /**
   * @param {number} size The number of values, which all start at 0.
   */
  constructor(size) {
    validateSize(size, 'size');
    this.#size = size;
    this.#tree = new Float64Array(size + 1);
    this.#values = new Float64Array(size);
  }

  /**
   * Creates a FenwickTree that holds the numbers of an iterable, in O(n)
   * time.
   * @param {Iterable<number>} iterable
   * @returns {FenwickTree}
   */
  static from(iterable) {
    const array = collectFinite(iterable);
    const fenwick = new FenwickTree(array.length);
    fenwick.#load(array);
    return fenwick;
  }

  #load(array) {
    const n = this.#size;
    const tree = this.#tree;
    this.#negatives = copyValues(array, n, this.#values, tree);
    buildFenwick(tree, n);
  }

  /** @type {number} */
  get size() {
    return this.#size;
  }

  #update(index, old, value) {
    const delta = value - old;
    if (delta - delta !== 0 || value - value !== 0) {
      throw new ERR_OUT_OF_RANGE('value', 'a finite number', value);
    }
    this.#values[index] = value;
    if ((old < 0) !== (value < 0)) this.#negatives += value < 0 ? 1 : -1;
    const tree = this.#tree;
    const n = this.#size;
    for (let i = index + 1; i <= n; i += i & -i) tree[i] += delta;
  }

  /**
   * Adds delta to the value at index.
   * @param {number} index
   * @param {number} delta
   */
  add(index, delta) {
    checkIndex(index, this.#size);
    validateFinite(delta, 'delta');
    const old = this.#values[index];
    this.#update(index, old, old + delta);
  }

  /**
   * Replaces the value at index.
   * @param {number} index
   * @param {number} value
   */
  set(index, value) {
    checkIndex(index, this.#size);
    validateFinite(value, 'value');
    this.#update(index, this.#values[index], value);
  }

  /**
   * @param {number} index
   * @returns {number} The value at index.
   */
  get(index) {
    checkIndex(index, this.#size);
    return this.#values[index];
  }

  /**
   * Returns the sum of the values at the indices from 0 up to, but not
   * including, end.
   * @param {number} end
   * @returns {number}
   */
  prefixSum(end) {
    const n = this.#size;
    if (!isUint32(end) || end > n) throwIndex('end', end, n);
    const tree = this.#tree;
    let sum = 0;
    for (let i = end; i > 0; i &= i - 1) sum += tree[i];
    return sum;
  }

  /**
   * Returns the sum of the values at the indices from start up to, but not
   * including, end.
   * @param {number} start
   * @param {number} end
   * @returns {number}
   */
  sum(start, end) {
    checkRange(start, end, this.#size);
    const tree = this.#tree;
    // prefixSum(end) - prefixSum(start), but the two walks stop where they
    // meet, as the rest of them is the same.
    let sum = 0;
    let i = end;
    let j = start;
    while (i > j) {
      sum += tree[i];
      i &= i - 1;
    }
    while (j > i) {
      sum -= tree[j];
      j &= j - 1;
    }
    return sum;
  }

  /**
   * Returns the smallest index for which prefixSum(index + 1) >= target, or
   * size when there is none. This takes O(log n) time while no value is
   * negative, and O(n) time otherwise.
   * @param {number} target
   * @returns {number}
   */
  lowerBound(target) {
    validateNotNaN(target, 'target');
    if (this.#negatives !== 0) return this.#scan(target, 0);
    const tree = this.#tree;
    const n = this.#size;
    // Find the largest position whose prefix sum is less than target.
    let position = 0;
    for (let step = highestPowerOfTwo(n); step > 0; step >>= 1) {
      const next = position + step;
      if (next <= n && tree[next] < target) {
        position = next;
        target -= tree[next];
      }
    }
    return position;
  }

  /**
   * Returns the smallest index for which prefixSum(index + 1) > target, or
   * size when there is none. This takes O(log n) time while no value is
   * negative, and O(n) time otherwise.
   * @param {number} target
   * @returns {number}
   */
  upperBound(target) {
    validateNotNaN(target, 'target');
    if (this.#negatives !== 0) return this.#scan(target, 1);
    const tree = this.#tree;
    const n = this.#size;
    let position = 0;
    for (let step = highestPowerOfTwo(n); step > 0; step >>= 1) {
      const next = position + step;
      if (next <= n && tree[next] <= target) {
        position = next;
        target -= tree[next];
      }
    }
    return position;
  }

  // A linear search, for when the prefix sums are not sorted.
  #scan(target, strict) {
    const values = this.#values;
    const n = this.#size;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += values[i];
      if (strict ? sum > target : sum >= target) return i;
    }
    return n;
  }

  /** @returns {number[]} The values. */
  toArray() {
    const values = this.#values;
    const array = [];
    for (let i = 0; i < this.#size; i++) ArrayPrototypePush(array, values[i]);
    return array;
  }

  /** @returns {Float64Array} A copy of the values. */
  toFloat64Array() {
    return TypedArrayPrototypeSlice(this.#values);
  }

  /**
   * Calls callback(value, index, tree) for each value.
   * @param {Function} callback
   * @param {any} [thisArg]
   */
  forEach(callback, thisArg) {
    indexedForEach(this, fenwickTreeState, callback, thisArg);
  }

  /** @returns {Iterator<number>} The indices. */
  keys() {
    return new IndexedIterator(this, fenwickTreeState, kKeys);
  }

  /** @returns {Iterator<number>} The values. */
  values() {
    return new IndexedIterator(this, fenwickTreeState, kValues);
  }

  /** @returns {Iterator<[number, number]>} [index, value] pairs. */
  entries() {
    return new IndexedIterator(this, fenwickTreeState, kEntries);
  }

  [customInspectSymbol](depth, options, inspect) {
    return inspectStructure('FenwickTree', this.#size, this.toArray(),
                            depth, options, inspect);
  }

  static {
    // Not __proto__: null, which would put the object in dictionary mode,
    // where V8 cannot inline the accessors.
    fenwickTreeState = {
      size: (fenwick) => fenwick.#size,
      value: (fenwick, index) => fenwick.#values[index],
    };
  }
}

defineMethodAlias(FenwickTree, SymbolIterator, 'values');
setToStringTag(FenwickTree, 'FenwickTree');

// Both segment trees store the tree in one array of 2 * size slots. The
// values are the leaves, at size + index, and slot i, for 1 <= i < size, holds
// the combination of slots 2 * i and 2 * i + 1. When size is not a power of
// two, some slots combine values that are not next to each other, but the
// queries never read those slots, so the order of the values that reach
// combine() is always the order of their indices.

let segmentTreeState;

/**
 * A segment tree that combines values with any associative function, such
 * as a sum, a minimum or a greatest common divisor. Replacing a value and
 * combining the values in a range both take O(log n) time.
 */
class SegmentTree {
  #tree;
  #size = 0;
  #combine;
  #identity;

  /**
   * @param {{
   *   size: number,
   *   combine: (a: any, b: any) => any,
   *   identity: any,
   * }} options
   */
  constructor(options) {
    validateObject(options, 'options');
    const { size, combine, identity } = options;
    validateSize(size, 'options.size');
    validateFunction(combine, 'options.combine');
    this.#size = size;
    this.#combine = combine;
    this.#identity = identity;
    this.#tree = filledArray(2 * size, identity);
  }

  /**
   * Creates a SegmentTree that holds the values of an iterable, in O(n) time.
   * @param {Iterable<any>} iterable
   * @param {{ combine: Function, identity: any }} options
   * @returns {SegmentTree}
   */
  static from(iterable, options) {
    validateObject(options, 'options');
    const { combine, identity } = options;
    const array = collect(iterable);
    const n = array.length;
    const segment = new SegmentTree({ size: n, combine, identity });
    const tree = segment.#tree;
    copyLeaves(tree, array, n);
    combineLevels(tree, n, combine);
    return segment;
  }

  /** @type {number} */
  get size() {
    return this.#size;
  }

  /**
   * @param {number} index
   * @returns {any} The value at index.
   */
  get(index) {
    checkIndex(index, this.#size);
    return this.#tree[this.#size + index];
  }

  /**
   * Replaces the value at index.
   * @param {number} index
   * @param {any} value
   */
  set(index, value) {
    checkIndex(index, this.#size);
    const tree = this.#tree;
    const combine = this.#combine;
    let i = this.#size + index;
    tree[i] = value;
    for (i >>= 1; i > 0; i >>= 1) {
      tree[i] = combine(tree[2 * i], tree[2 * i + 1]);
    }
  }

  /**
   * Combines the values at the indices from start up to, but not including,
   * end, in order.
   * @param {number} start
   * @param {number} end
   * @returns {any} The combination, or the identity when start === end.
   */
  query(start, end) {
    const n = this.#size;
    checkRange(start, end, n);
    const identity = this.#identity;
    if (start === end) return identity;
    const tree = this.#tree;
    const combine = this.#combine;
    let left = identity;
    let right = identity;
    for (let l = start + n, r = end + n; l < r; l >>= 1, r >>= 1) {
      if (l & 1) left = combine(left, tree[l++]);
      if (r & 1) right = combine(tree[--r], right);
    }
    return combine(left, right);
  }

  /** @returns {any[]} The values. */
  toArray() {
    const n = this.#size;
    const tree = this.#tree;
    const array = [];
    for (let i = 0; i < n; i++) ArrayPrototypePush(array, tree[n + i]);
    return array;
  }

  /**
   * Calls callback(value, index, tree) for each value.
   * @param {Function} callback
   * @param {any} [thisArg]
   */
  forEach(callback, thisArg) {
    indexedForEach(this, segmentTreeState, callback, thisArg);
  }

  /** @returns {Iterator<number>} The indices. */
  keys() {
    return new IndexedIterator(this, segmentTreeState, kKeys);
  }

  /** @returns {Iterator<any>} The values. */
  values() {
    return new IndexedIterator(this, segmentTreeState, kValues);
  }

  /** @returns {Iterator<[number, any]>} [index, value] pairs. */
  entries() {
    return new IndexedIterator(this, segmentTreeState, kEntries);
  }

  [customInspectSymbol](depth, options, inspect) {
    return inspectStructure('SegmentTree', this.#size, this.toArray(),
                            depth, options, inspect);
  }

  static {
    // Not __proto__: null, which would put the object in dictionary mode,
    // where V8 cannot inline the accessors.
    segmentTreeState = {
      size: (segment) => segment.#size,
      value: (segment, index) => segment.#tree[segment.#size + index],
    };
  }
}

defineMethodAlias(SegmentTree, SymbolIterator, 'values');
setToStringTag(SegmentTree, 'SegmentTree');

const kSum = 0;
const kMin = 1;
const kMax = 2;
const kOperations = ['sum', 'min', 'max'];
const kIdentities = [0, Infinity, -Infinity];

let float64SegmentTreeState;

/**
 * A segment tree of numbers, stored in a Float64Array, that computes sums,
 * minimums or maximums. The operation is built in, so it does not call a
 * function for each step.
 */
class Float64SegmentTree {
  #tree;
  #size = 0;
  #operation = 0;

  /**
   * @param {{ size: number, operation?: 'sum' | 'min' | 'max' }} options
   */
  constructor(options) {
    validateObject(options, 'options');
    const { size, operation = 'sum' } = options;
    validateSize(size, 'options.size');
    validateOneOf(operation, 'options.operation', kOperations);
    this.#size = size;
    this.#operation = operation === 'sum' ? kSum :
      operation === 'min' ? kMin : kMax;
    this.#tree = new Float64Array(2 * size);
    if (this.#operation !== kSum) {
      TypedArrayPrototypeFill(this.#tree, kIdentities[this.#operation]);
    }
  }

  /**
   * Creates a Float64SegmentTree that holds the numbers of an iterable, in
   * O(n) time.
   * @param {Iterable<number>} iterable
   * @param {{ operation?: 'sum' | 'min' | 'max' }} [options]
   * @returns {Float64SegmentTree}
   */
  static from(iterable, options = kEmptyObject) {
    validateObject(options, 'options');
    const array = collectNotNaN(iterable);
    const n = array.length;
    const segment = new Float64SegmentTree({
      size: n,
      operation: options.operation,
    });
    const tree = segment.#tree;
    copyLeaves(tree, array, n);
    combineFloat64Levels(tree, n, segment.#operation);
    return segment;
  }

  /** @type {number} */
  get size() {
    return this.#size;
  }

  /** @type {'sum' | 'min' | 'max'} */
  get operation() {
    return kOperations[this.#operation];
  }

  /**
   * @param {number} index
   * @returns {number} The value at index.
   */
  get(index) {
    checkIndex(index, this.#size);
    return this.#tree[this.#size + index];
  }

  /**
   * Replaces the value at index.
   * @param {number} index
   * @param {number} value
   */
  set(index, value) {
    checkIndex(index, this.#size);
    validateNotNaN(value, 'value');
    const tree = this.#tree;
    let i = this.#size + index;
    tree[i] = value;
    // For min and max, the slots above one that does not change do not change
    // either.
    switch (this.#operation) {
      case kSum:
        for (i >>= 1; i > 0; i >>= 1) tree[i] = tree[2 * i] + tree[2 * i + 1];
        break;
      case kMin:
        for (i >>= 1; i > 0; i >>= 1) {
          const a = tree[2 * i];
          const b = tree[2 * i + 1];
          const min = a < b ? a : b;
          if (tree[i] === min) return;
          tree[i] = min;
        }
        break;
      default:
        for (i >>= 1; i > 0; i >>= 1) {
          const a = tree[2 * i];
          const b = tree[2 * i + 1];
          const max = a > b ? a : b;
          if (tree[i] === max) return;
          tree[i] = max;
        }
    }
  }

  /**
   * Returns the sum, minimum or maximum of the values at the indices from
   * start up to, but not including, end.
   * @param {number} start
   * @param {number} end
   * @returns {number} The result, or 0, Infinity or -Infinity when
   *   start === end.
   */
  query(start, end) {
    const n = this.#size;
    checkRange(start, end, n);
    const tree = this.#tree;
    let l = start + n;
    let r = end + n;
    switch (this.#operation) {
      case kSum: {
        let sum = 0;
        for (; l < r; l >>= 1, r >>= 1) {
          if (l & 1) sum += tree[l++];
          if (r & 1) sum += tree[--r];
        }
        return sum;
      }
      case kMin: {
        let min = Infinity;
        for (; l < r; l >>= 1, r >>= 1) {
          if (l & 1) {
            const x = tree[l++];
            if (x < min) min = x;
          }
          if (r & 1) {
            const x = tree[--r];
            if (x < min) min = x;
          }
        }
        return min;
      }
      default: {
        let max = -Infinity;
        for (; l < r; l >>= 1, r >>= 1) {
          if (l & 1) {
            const x = tree[l++];
            if (x > max) max = x;
          }
          if (r & 1) {
            const x = tree[--r];
            if (x > max) max = x;
          }
        }
        return max;
      }
    }
  }

  /** @returns {number[]} The values. */
  toArray() {
    const n = this.#size;
    const tree = this.#tree;
    const array = [];
    for (let i = 0; i < n; i++) ArrayPrototypePush(array, tree[n + i]);
    return array;
  }

  /** @returns {Float64Array} A copy of the values. */
  toFloat64Array() {
    return TypedArrayPrototypeSlice(this.#tree, this.#size);
  }

  /**
   * Calls callback(value, index, tree) for each value.
   * @param {Function} callback
   * @param {any} [thisArg]
   */
  forEach(callback, thisArg) {
    indexedForEach(this, float64SegmentTreeState, callback, thisArg);
  }

  /** @returns {Iterator<number>} The indices. */
  keys() {
    return new IndexedIterator(this, float64SegmentTreeState, kKeys);
  }

  /** @returns {Iterator<number>} The values. */
  values() {
    return new IndexedIterator(this, float64SegmentTreeState, kValues);
  }

  /** @returns {Iterator<[number, number]>} [index, value] pairs. */
  entries() {
    return new IndexedIterator(this, float64SegmentTreeState, kEntries);
  }

  [customInspectSymbol](depth, options, inspect) {
    return inspectStructure('Float64SegmentTree', this.#size, this.toArray(),
                            depth, options, inspect);
  }

  static {
    // Not __proto__: null, which would put the object in dictionary mode,
    // where V8 cannot inline the accessors.
    float64SegmentTreeState = {
      size: (segment) => segment.#size,
      value: (segment, index) => segment.#tree[segment.#size + index],
    };
  }
}

defineMethodAlias(Float64SegmentTree, SymbolIterator, 'values');
setToStringTag(Float64SegmentTree, 'Float64SegmentTree');

// IntervalTree is an AVL tree ordered by (low, high, sequence number), where
// the sequence number is the order in which the intervals were added, so that
// every interval has a distinct key and equal intervals stay in the order they
// were added. Each node also holds the largest high in its subtree, which lets
// queries skip the subtrees that cannot overlap. The nodes are integer handles
// into parallel typed arrays, and freed nodes are kept in a free list that is
// linked through the left array.

const kNone = -1;
// Typed arrays of up to 64 bytes are allocated on the JavaScript heap; larger
// ones need a separate backing store, which takes about 50 times as long to
// allocate. So the store starts with 8 nodes.
const kInitialCapacity = 8;
// An AVL tree of 2 ** 30 nodes is at most 44 levels high. The scratch stacks
// hold one path from the root.
const kMaxDepth = 64;

const kEmptyFloat64Array = new Float64Array(0);
const kEmptyInt32Array = new Int32Array(0);
const kEmptyUint8Array = new Uint8Array(0);

function allocateSmiArray(n) {
  const array = new Array(n);
  for (let i = 0; i < n; i++) array[i] = 0;
  return array;
}

// Scratch space for one path from the root, and for the stack of a walk. No
// user code runs while they are in use, so all the trees can share them. They
// are arrays of small integers rather than Int32Arrays, which at this length
// would need a separate backing store.
const sharedPath = allocateSmiArray(kMaxDepth);
const sharedStack = allocateSmiArray(kMaxDepth);

// Returns the order of n intervals by (low, high, index), or undefined when
// they are already in that order.
function sortIntervals(lows, highs, n) {
  let i = 1;
  while (i < n && (lows[i - 1] < lows[i] ||
                   (lows[i - 1] === lows[i] && highs[i - 1] <= highs[i]))) {
    i++;
  }
  if (i >= n) return undefined;
  const order = sortNumbers(lows, n);
  // Sort each run of intervals with the same low by high.
  for (let start = 0; start < n;) {
    const low = lows[order[start]];
    let end = start + 1;
    while (end < n && lows[order[end]] === low) end++;
    const length = end - start;
    if (length > 1) {
      const runHighs = [];
      for (let k = start; k < end; k++) {
        ArrayPrototypePush(runHighs, highs[order[k]]);
      }
      const runOrder = sortNumbers(runHighs, length);
      for (let k = 0; k < length; k++) runOrder[k] = order[start + runOrder[k]];
      TypedArrayPrototypeSet(order, runOrder, start);
    }
    start = end;
  }
  return order;
}

class IntervalStore {
  constructor() {
    // A store with no capacity shares empty arrays, which are never written:
    // grow() replaces them before the first node is added.
    this.capacity = 0;
    this.low = kEmptyFloat64Array;
    this.high = kEmptyFloat64Array;
    this.max = kEmptyFloat64Array;
    this.seq = kEmptyFloat64Array;
    this.left = kEmptyInt32Array;
    this.right = kEmptyInt32Array;
    this.height = kEmptyUint8Array;
    this.values = [];
    this.root = kNone;
    this.size = 0;
    this.used = 0;
    this.free = kNone;
    this.nextSeq = 0;
    // Incremented by every change, so that iterators know when to find their
    // place again.
    this.version = 0;
  }

  grow(capacity) {
    if (capacity > kMaxPowerOfTwo) {
      throw new ERR_OUT_OF_RANGE('size', `<= ${kMaxPowerOfTwo}`, capacity);
    }
    const grow = (Type, array) => {
      const grown = new Type(capacity);
      TypedArrayPrototypeSet(grown, array);
      return grown;
    };
    this.low = grow(Float64Array, this.low);
    this.high = grow(Float64Array, this.high);
    this.max = grow(Float64Array, this.max);
    this.seq = grow(Float64Array, this.seq);
    this.left = grow(Int32Array, this.left);
    this.right = grow(Int32Array, this.right);
    this.height = grow(Uint8Array, this.height);
    const values = this.values;
    for (let i = this.capacity; i < capacity; i++) {
      ArrayPrototypePush(values, undefined);
    }
    this.capacity = capacity;
  }

  // Adds the intervals to the store, which must be empty, as inserting them in
  // turn would, but into a tree that is as low as possible.
  load(lows, highs, values) {
    const n = values.length;
    let capacity = kInitialCapacity;
    while (capacity < n) capacity *= 2;
    this.grow(capacity);
    const order = sortIntervals(lows, highs, n);
    for (let node = 0; node < n; node++) {
      const index = order === undefined ? node : order[node];
      this.low[node] = lows[index];
      this.high[node] = highs[index];
      this.seq[node] = index;
      this.values[node] = values[index];
    }
    this.root = this.build(0, n);
    this.size = n;
    this.used = n;
    this.nextSeq = n;
    this.version++;
  }

  // Links the nodes from start to end - 1, which are in order, into a tree and
  // returns its root.
  build(start, end) {
    if (start === end) return kNone;
    const node = (start + end) >>> 1;
    this.left[node] = this.build(start, node);
    this.right[node] = this.build(node + 1, end);
    this.update(node);
    return node;
  }

  allocate() {
    let node = this.free;
    if (node !== kNone) {
      this.free = this.left[node];
      return node;
    }
    if (this.used === this.capacity) {
      this.grow(this.capacity === 0 ? kInitialCapacity : this.capacity * 2);
    }
    node = this.used++;
    return node;
  }

  update(node) {
    const left = this.left[node];
    const right = this.right[node];
    const height = this.height;
    const max = this.max;
    const hl = left === kNone ? 0 : height[left];
    const hr = right === kNone ? 0 : height[right];
    height[node] = (hl > hr ? hl : hr) + 1;
    let m = this.high[node];
    if (left !== kNone && max[left] > m) m = max[left];
    if (right !== kNone && max[right] > m) m = max[right];
    max[node] = m;
  }

  heightOf(node) {
    return node === kNone ? 0 : this.height[node];
  }

  rotateLeft(node) {
    const right = this.right[node];
    this.right[node] = this.left[right];
    this.left[right] = node;
    this.update(node);
    this.update(right);
    return right;
  }

  rotateRight(node) {
    const left = this.left[node];
    this.left[node] = this.right[left];
    this.right[left] = node;
    this.update(node);
    this.update(left);
    return left;
  }

  // Restores the balance of node, whose subtrees are balanced, and returns
  // the root of the subtree.
  rebalance(node) {
    const left = this.left[node];
    const right = this.right[node];
    const hl = this.heightOf(left);
    const hr = this.heightOf(right);
    if (hl > hr + 1) {
      if (this.heightOf(this.left[left]) < this.heightOf(this.right[left])) {
        this.left[node] = this.rotateLeft(left);
      }
      return this.rotateRight(node);
    }
    if (hr > hl + 1) {
      if (this.heightOf(this.right[right]) < this.heightOf(this.left[right])) {
        this.right[node] = this.rotateRight(right);
      }
      return this.rotateLeft(node);
    }
    this.update(node);
    return node;
  }

  // Rebalances the nodes path[depth - 1] up to path[0], the root. Stops early
  // at a subtree whose height and max did not change, as nothing changes above
  // it, but not before path[changed], a node whose own interval was replaced.
  fixPath(depth, changed) {
    const path = sharedPath;
    for (let k = depth - 1; k >= 0; k--) {
      const node = path[k];
      const height = this.height[node];
      const max = this.max[node];
      const root = this.rebalance(node);
      if (root !== node) {
        if (k === 0) {
          this.root = root;
        } else {
          const parent = path[k - 1];
          if (this.left[parent] === node) this.left[parent] = root;
          else this.right[parent] = root;
        }
      }
      if (k <= changed && this.height[root] === height &&
          this.max[root] === max) {
        return;
      }
    }
  }

  insert(lo, hi, value) {
    const node = this.allocate();
    const low = this.low;
    const high = this.high;
    const left = this.left;
    const right = this.right;
    const path = sharedPath;
    low[node] = lo;
    high[node] = hi;
    this.max[node] = hi;
    this.seq[node] = this.nextSeq++;
    left[node] = kNone;
    right[node] = kNone;
    this.height[node] = 1;
    this.values[node] = value;
    let depth = 0;
    let parent = kNone;
    let goLeft = false;
    let current = this.root;
    // The new node has the largest sequence number, so it goes after the
    // intervals that are equal to it.
    while (current !== kNone) {
      path[depth++] = parent = current;
      const l = low[current];
      goLeft = lo < l || (lo === l && hi < high[current]);
      current = goLeft ? left[current] : right[current];
    }
    if (parent === kNone) {
      this.root = node;
    } else if (goLeft) {
      left[parent] = node;
    } else {
      right[parent] = node;
    }
    this.fixPath(depth, depth);
    this.size++;
    this.version++;
  }

  // Returns the first node that holds [lo, hi] and a value that is the same as
  // value, or kNone.
  find(lo, hi, value) {
    const low = this.low;
    const high = this.high;
    const left = this.left;
    const right = this.right;
    const stack = sharedStack;
    let top = 0;
    // Stack the nodes whose key is at least (lo, hi), as an in-order walk
    // that starts at the first of them.
    let node = this.root;
    while (node !== kNone) {
      const l = low[node];
      if (l > lo || (l === lo && high[node] >= hi)) {
        stack[top++] = node;
        node = left[node];
      } else {
        node = right[node];
      }
    }
    while (top > 0) {
      node = stack[--top];
      if (low[node] !== lo || high[node] !== hi) return kNone;
      if (sameValueZero(this.values[node], value)) return node;
      for (let child = right[node]; child !== kNone; child = left[child]) {
        stack[top++] = child;
      }
    }
    return kNone;
  }

  // Removes node, which must be in the tree.
  remove(node) {
    const low = this.low;
    const high = this.high;
    const seq = this.seq;
    const left = this.left;
    const right = this.right;
    const path = sharedPath;
    const lo = low[node];
    const hi = high[node];
    const sq = seq[node];
    // Find the path to node.
    let depth = 0;
    let current = this.root;
    for (;;) {
      path[depth++] = current;
      if (current === node) break;
      const l = low[current];
      const h = high[current];
      const goLeft = lo < l || (lo === l && (hi < h ||
                                             (hi === h && sq < seq[current])));
      current = goLeft ? left[current] : right[current];
    }
    const changed = depth - 1;
    let target = node;
    if (left[node] !== kNone && right[node] !== kNone) {
      // Move the next interval into node, and remove its node instead.
      target = right[node];
      path[depth++] = target;
      while (left[target] !== kNone) {
        target = left[target];
        path[depth++] = target;
      }
      low[node] = low[target];
      high[node] = high[target];
      seq[node] = seq[target];
      this.values[node] = this.values[target];
    }
    const child = left[target] !== kNone ? left[target] : right[target];
    depth--;
    if (depth === 0) {
      this.root = child;
    } else {
      const parent = path[depth - 1];
      if (left[parent] === target) left[parent] = child;
      else right[parent] = child;
    }
    this.values[target] = undefined;
    left[target] = this.free;
    this.free = target;
    this.fixPath(depth, changed);
    this.size--;
    this.version++;
  }

  clear() {
    const values = this.values;
    for (let i = 0; i < this.used; i++) values[i] = undefined;
    this.root = kNone;
    this.size = 0;
    this.used = 0;
    this.free = kNone;
    this.version++;
  }
}

// Iterates over the intervals that match a query, in order. Each step of an
// in-order walk is amortized O(1). The walk is kept on a stack of nodes, which
// is only valid while the tree is not changed, so the iterator remembers the
// key of the last interval it returned, and when the tree has changed it
// finds the next interval after that key in O(log n) time. This makes
// iterators live: an interval that is added and sorts after the last interval
// returned is visited, and one that is removed before it is reached is not.
//
// An interval matches when low < lowLimit (or <= when lowInclusive) and
// high > highLimit (or >= when highInclusive), and, when nonEmpty is set,
// low < high.
let advanceIterator;

class IntervalTreeIterator {
  #store;
  #kind = 0;
  #lowLimit = 0;
  #lowInclusive;
  #highLimit = 0;
  #highInclusive;
  #nonEmpty;
  #stack = [];
  #top = 0;
  // -1 forces the first call to next() to find the start.
  #version = -1;
  #lastLow = -Infinity;
  #lastHigh = -Infinity;
  #lastSeq = -1;

  constructor(store, kind, lowLimit, lowInclusive, highLimit,
              highInclusive, nonEmpty) {
    this.#store = store;
    this.#kind = kind;
    this.#lowLimit = lowLimit;
    this.#lowInclusive = lowInclusive;
    this.#highLimit = highLimit;
    this.#highInclusive = highInclusive;
    this.#nonEmpty = nonEmpty;
  }

  #lowMatches(low) {
    return this.#lowInclusive ? low <= this.#lowLimit : low < this.#lowLimit;
  }

  #highMatches(high) {
    return this.#highInclusive ?
      high >= this.#highLimit : high > this.#highLimit;
  }

  // Stacks node and the nodes on its left spine, skipping the subtrees that
  // have no match and the nodes whose low is too large.
  #pushLeft(store, node) {
    const max = store.max;
    const low = store.low;
    const left = store.left;
    const stack = this.#stack;
    while (node !== kNone && this.#highMatches(max[node])) {
      if (this.#lowMatches(low[node])) stack[this.#top++] = node;
      node = left[node];
    }
  }

  // Rebuilds the stack so that its top is the first candidate after the last
  // interval returned.
  #seek(store) {
    const low = store.low;
    const high = store.high;
    const seq = store.seq;
    const max = store.max;
    const left = store.left;
    const right = store.right;
    const stack = this.#stack;
    const lastLow = this.#lastLow;
    const lastHigh = this.#lastHigh;
    const lastSeq = this.#lastSeq;
    this.#top = 0;
    let node = store.root;
    while (node !== kNone && this.#highMatches(max[node])) {
      const l = low[node];
      const h = high[node];
      if (l > lastLow || (l === lastLow && (h > lastHigh ||
                                            (h === lastHigh &&
                                             seq[node] > lastSeq)))) {
        if (this.#lowMatches(l)) stack[this.#top++] = node;
        node = left[node];
      } else {
        node = right[node];
      }
    }
  }

  // Returns the next matching node, or kNone when the iterator is done.
  #advance() {
    const store = this.#store;
    if (store === undefined) return kNone;
    if (this.#version !== store.version) {
      this.#seek(store);
      this.#version = store.version;
    }
    const stack = this.#stack;
    const low = store.low;
    const high = store.high;
    while (this.#top > 0) {
      const node = stack[--this.#top];
      this.#pushLeft(store, store.right[node]);
      const l = low[node];
      const h = high[node];
      if (this.#highMatches(h) && (!this.#nonEmpty || l < h)) {
        this.#lastLow = l;
        this.#lastHigh = h;
        this.#lastSeq = store.seq[node];
        return node;
      }
    }
    this.#store = undefined;
    this.#stack = undefined;
    return kNone;
  }

  next() {
    const store = this.#store;
    const node = this.#advance();
    if (node === kNone) return { value: undefined, done: true };
    let value;
    if (this.#kind === kValues) {
      value = store.values[node];
    } else if (this.#kind === kEntries) {
      value = [store.low[node], store.high[node], store.values[node]];
    } else {
      value = [store.low[node], store.high[node]];
    }
    return { value, done: false };
  }

  static {
    advanceIterator = (iterator) => iterator.#advance();
  }
}

setupIteratorClass(IntervalTreeIterator, 'IntervalTree Iterator');

function validateInterval(low, high) {
  validateNotNaN(low, 'low');
  validateNotNaN(high, 'high');
  if (low > high) throw new ERR_OUT_OF_RANGE('low', `<= ${high}`, low);
}

// Validates the [low, high, value] entries of an iterable. Kept apart from the
// code that follows it, like collectFinite().
function collectIntervals(iterable) {
  const lows = [];
  const highs = [];
  const values = [];
  let n = 0;
  for (const entry of iterable) {
    if (entry === null || typeof entry !== 'object') {
      throw new ERR_INVALID_ARG_TYPE('entry', 'Array', entry);
    }
    const low = entry[0];
    const high = entry[1];
    validateInterval(low, high);
    lows[n] = low;
    highs[n] = high;
    values[n++] = entry[2];
  }
  return { lows, highs, values };
}

/**
 * A set of intervals of numbers, each with a value, that finds the intervals
 * that overlap an interval or contain a point in O(log n + k) time for k
 * results. The same interval can be added more than once.
 */
class IntervalTree {
  #store = new IntervalStore();
  #halfOpen;

  /**
   * @param {{ bounds?: 'closed' | 'half-open' }} [options]
   */
  constructor(options = kEmptyObject) {
    validateObject(options, 'options');
    const { bounds = 'closed' } = options;
    validateOneOf(bounds, 'options.bounds', ['closed', 'half-open']);
    this.#halfOpen = bounds === 'half-open';
  }

  /**
   * Creates an IntervalTree that holds the [low, high, value] entries of an
   * iterable.
   * @param {Iterable<[number, number, any]>} iterable
   * @param {{ bounds?: 'closed' | 'half-open' }} [options]
   * @returns {IntervalTree}
   */
  static from(iterable, options) {
    const tree = new IntervalTree(options);
    const { lows, highs, values } = collectIntervals(iterable);
    if (values.length > 0) tree.#store.load(lows, highs, values);
    return tree;
  }

  /** @type {number} */
  get size() {
    return this.#store.size;
  }

  /** @type {'closed' | 'half-open'} */
  get bounds() {
    return this.#halfOpen ? 'half-open' : 'closed';
  }

  /**
   * Adds the interval from low to high, with a value. An interval that is
   * already in the tree is added again.
   * @param {number} low
   * @param {number} high
   * @param {any} [value]
   * @returns {IntervalTree} The tree.
   */
  add(low, high, value) {
    validateInterval(low, high);
    this.#store.insert(low, high, value);
    return this;
  }

  /**
   * Returns whether the tree holds the interval from low to high with a value
   * that is the same as value, as by the SameValueZero algorithm.
   * @param {number} low
   * @param {number} high
   * @param {any} [value]
   * @returns {boolean}
   */
  has(low, high, value) {
    validateInterval(low, high);
    return this.#store.find(low, high, value) !== kNone;
  }

  /**
   * Removes the first interval from low to high with a value that is the same
   * as value, as by the SameValueZero algorithm.
   * @param {number} low
   * @param {number} high
   * @param {any} [value]
   * @returns {boolean} Whether an interval was removed.
   */
  delete(low, high, value) {
    validateInterval(low, high);
    const store = this.#store;
    const node = store.find(low, high, value);
    if (node === kNone) return false;
    store.remove(node);
    return true;
  }

  /** Removes all intervals. */
  clear() {
    this.#store.clear();
  }

  /**
   * Returns the intervals that overlap the interval from low to high, in
   * order.
   * @param {number} low
   * @param {number} high
   * @returns {Iterator<[number, number, any]>} [low, high, value] entries.
   */
  overlapping(low, high) {
    validateInterval(low, high);
    if (this.#halfOpen) {
      // [a, b) and [low, high) overlap when a < high and b > low, and
      // neither is empty. An empty query matches nothing: the limits below
      // reject every interval.
      if (low === high) high = -Infinity;
      return new IntervalTreeIterator(this.#store, kEntries,
                                      high, false, low, false, true);
    }
    return new IntervalTreeIterator(this.#store, kEntries,
                                    high, true, low, true, false);
  }

  /**
   * Returns the intervals that contain a point, in order.
   * @param {number} point
   * @returns {Iterator<[number, number, any]>} [low, high, value] entries.
   */
  containing(point) {
    validateNotNaN(point, 'point');
    return new IntervalTreeIterator(this.#store, kEntries,
                                    point, true, point, !this.#halfOpen,
                                    false);
  }

  #all(kind) {
    return new IntervalTreeIterator(this.#store, kind,
                                    Infinity, true, -Infinity, true, false);
  }

  /**
   * @returns {Array<[number, number, any]>} The [low, high, value] entries,
   *   in order.
   */
  toArray() {
    const store = this.#store;
    const iterator = this.#all(kEntries);
    const array = [];
    for (let node = advanceIterator(iterator); node !== kNone;
      node = advanceIterator(iterator)) {
      ArrayPrototypePush(array,
                         [store.low[node], store.high[node], store.values[node]]);
    }
    return array;
  }

  /**
   * Calls callback(value, low, high, tree) for each interval, in order.
   * @param {Function} callback
   * @param {any} [thisArg]
   */
  forEach(callback, thisArg) {
    validateFunction(callback, 'callback');
    const store = this.#store;
    const iterator = this.#all(kEntries);
    for (let node = advanceIterator(iterator); node !== kNone;
      node = advanceIterator(iterator)) {
      FunctionPrototypeCall(callback, thisArg, store.values[node],
                            store.low[node], store.high[node], this);
    }
  }

  /** @returns {Iterator<[number, number]>} The [low, high] intervals. */
  keys() {
    return this.#all(kKeys);
  }

  /** @returns {Iterator<any>} The values. */
  values() {
    return this.#all(kValues);
  }

  /** @returns {Iterator<[number, number, any]>} [low, high, value] entries. */
  entries() {
    return this.#all(kEntries);
  }

  [customInspectSymbol](depth, options, inspect) {
    return inspectStructure('IntervalTree', this.#store.size, this.toArray(),
                            depth, options, inspect);
  }
}

defineMethodAlias(IntervalTree, SymbolIterator, 'entries');
setToStringTag(IntervalTree, 'IntervalTree');

module.exports = {
  FenwickTree,
  Float64SegmentTree,
  IntervalTree,
  SegmentTree,
};
