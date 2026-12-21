'use strict';

const {
  DataView,
  DataViewPrototypeGetFloat64,
  DataViewPrototypeGetUint32,
  DataViewPrototypeSetFloat64,
  DataViewPrototypeSetUint32,
  Float64Array,
  MathCeil,
  MathClz32,
  MathE,
  MathFloor,
  MathImul,
  MathLog,
  MathRound,
  MathSqrt,
  TypedArrayPrototypeFill,
  TypedArrayPrototypeGetBuffer,
  TypedArrayPrototypeGetByteLength,
  TypedArrayPrototypeGetByteOffset,
  TypedArrayPrototypeSet,
  TypedArrayPrototypeSubarray,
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
  validateInteger,
  validateNumber,
  validateObject,
  validateOneOf,
} = require('./internal/validators');
const {
  customInspectSymbol,
  kEmptyObject,
} = require('./internal/util');
const { isUint8Array } = require('node:util/types');
const {
  setToStringTag,
} = require('./internal/structures');
const {
  createKeys,
  hashKey,
  hashes,
  kLittleEndian,
  restoreKeys,
  sameKeys,
  withoutSecret,
} = require('./internal/hash');

const kTwo32 = 2 ** 32;

// Serialized sketches start with a header:
//   byte 0: 0x4e ('N'), byte 1: the sketch type, byte 2: the format version,
//   byte 3: a type-specific byte,
// followed by little-endian fields that depend on the type. The type is a
// capital letter for a sketch with a seed, and a small letter for one with a
// secret, which has a tag that depends on the secret in place of the seed.
const kMagic = 0x4e;
const kVersion = 1;
const kHyperLogLogType = 0x48; // 'H'
const kCountMinType = 0x4d; // 'M'
const kHyperLogLogHeaderLength = 8; // + seed
const kCountMinHeaderLength = 24; // + width, depth, seed, total
const kSecretFlag = 0x20;

function inspectSketch(name, fields, depth, options, inspect) {
  if (depth < 0) return options.stylize(`[${name}]`, 'special');
  return `${name} ${inspect(fields, options)}`;
}

function newHeader(length, type, extra, keys) {
  const bytes = new Uint8Array(length);
  bytes[0] = kMagic;
  bytes[1] = keys.seed === undefined ? type | kSecretFlag : type;
  bytes[2] = kVersion;
  bytes[3] = extra;
  return bytes;
}

function dataView(bytes) {
  return new DataView(TypedArrayPrototypeGetBuffer(bytes),
                      TypedArrayPrototypeGetByteOffset(bytes),
                      TypedArrayPrototypeGetByteLength(bytes));
}

function readKeys(bytes, view, offset, options) {
  return restoreKeys(bytes, (bytes[1] & kSecretFlag) !== 0,
                     DataViewPrototypeGetUint32(view, offset, true), options);
}

function invalidBytes(bytes, reason) {
  return new ERR_INVALID_ARG_VALUE('bytes', bytes, reason);
}

function checkHeader(bytes, type, minLength) {
  if (!isUint8Array(bytes)) {
    throw new ERR_INVALID_ARG_TYPE('bytes', 'Uint8Array', bytes);
  }
  if (bytes.length < minLength || bytes[0] !== kMagic ||
      (bytes[1] & ~kSecretFlag) !== type) {
    throw invalidBytes(bytes, 'is not a serialized sketch of this type');
  }
  if (bytes[2] !== kVersion) {
    throw invalidBytes(bytes, 'has an unsupported format version');
  }
}

// The estimator of Otmar Ertl, "New cardinality estimation algorithms for
// HyperLogLog sketches" (2017), section 4 ("improved raw estimator"). It is
// accurate over the whole range of cardinalities without the empirical bias
// tables of HyperLogLog++ or a switch to linear counting.
function sigma(x) {
  if (x === 1) return Infinity;
  let y = 1;
  let z = x;
  let previous;
  do {
    x *= x;
    previous = z;
    z += x * y;
    y += y;
  } while (z !== previous);
  return z;
}

function tau(x) {
  if (x === 0 || x === 1) return 0;
  let y = 1;
  let z = 1 - x;
  let previous;
  do {
    x = MathSqrt(x);
    previous = z;
    y *= 0.5;
    z -= (1 - x) * (1 - x) * y;
  } while (z !== previous);
  return z / 3;
}

const kAlphaInfinity = 0.5 / MathLog(2);

/**
 * A HyperLogLog sketch, which estimates the number of distinct keys added to
 * it in a fixed amount of memory: 2 ** precision bytes, with a relative
 * standard error of about 1.04 / sqrt(2 ** precision).
 */
class HyperLogLog {
  #registers;
  #precision = 0;
  #keys;

  /**
   * @param {{
   *   precision?: number,
   *   seed?: number,
   *   secret?: ArrayBuffer|TypedArray,
   * }} [options]
   */
  constructor(options = kEmptyObject) {
    validateObject(options, 'options');
    const { precision = 14 } = options;
    validateInteger(precision, 'options.precision', 4, 18);
    this.#keys = createKeys(options);
    this.#precision = precision;
    this.#registers = new Uint8Array(1 << precision);
  }

  /** @type {number} */
  get precision() {
    return this.#precision;
  }

  /**
   * The seed, or undefined for a sketch with a secret.
   * @type {number | undefined}
   */
  get seed() {
    return this.#keys.seed;
  }

  /**
   * Adds a key.
   * @param {string|number|bigint|ArrayBufferView} key
   * @returns {HyperLogLog} The sketch.
   */
  add(key) {
    hashKey(key, this.#keys);
    const h1 = hashes[0];
    const p = this.#precision;
    // The first p bits of the 64-bit hash select a register; the register
    // keeps the largest position of the first 1 bit in the other 64 - p.
    const index = h1 >>> (32 - p);
    const rest = h1 << p;
    const rank = rest !== 0 ? MathClz32(rest) + 1 :
      33 - p + MathClz32(hashes[1]);
    const registers = this.#registers;
    if (rank > registers[index]) registers[index] = rank;
    return this;
  }

  /**
   * Estimates the number of distinct keys that have been added.
   * @returns {number}
   */
  count() {
    const registers = this.#registers;
    const m = registers.length;
    const q = 64 - this.#precision;
    const histogram = new Float64Array(q + 2);
    for (let i = 0; i < m; i++) histogram[registers[i]]++;
    let z = m * tau((m - histogram[q + 1]) / m);
    for (let k = q; k >= 1; k--) z = 0.5 * (z + histogram[k]);
    z += m * sigma(histogram[0] / m);
    return MathRound(kAlphaInfinity * m * m / z);
  }

  /** Removes all keys. */
  clear() {
    TypedArrayPrototypeFill(this.#registers, 0);
  }

  /**
   * Adds the keys of another sketch with the same precision and seed or
   * secret. Afterwards the sketch is the same as one that had all the keys of
   * both sketches added.
   * @param {HyperLogLog} other
   * @returns {HyperLogLog} The sketch.
   */
  merge(other) {
    if (typeof other !== 'object' || other === null ||
        !(#registers in other)) {
      throw new ERR_INVALID_ARG_TYPE('other', 'HyperLogLog', other);
    }
    if (other.#precision !== this.#precision ||
        !sameKeys(other.#keys, this.#keys)) {
      throw new ERR_INVALID_ARG_VALUE(
        'other', other, 'must have the same precision and seed or secret');
    }
    const registers = this.#registers;
    const from = other.#registers;
    for (let i = 0; i < registers.length; i++) {
      if (from[i] > registers[i]) registers[i] = from[i];
    }
    return this;
  }

  /**
   * Serializes the sketch.
   * @returns {Uint8Array}
   */
  toUint8Array() {
    const registers = this.#registers;
    const bytes = newHeader(kHyperLogLogHeaderLength + registers.length,
                            kHyperLogLogType, this.#precision, this.#keys);
    DataViewPrototypeSetUint32(dataView(bytes), 4, this.#keys.tag, true);
    TypedArrayPrototypeSet(bytes, registers, kHyperLogLogHeaderLength);
    return bytes;
  }

  /**
   * Creates a sketch from the result of toUint8Array().
   * @param {Uint8Array} bytes
   * @param {{ secret?: ArrayBuffer|TypedArray }} [options] The secret of the
   *   sketch, if it has one.
   * @returns {HyperLogLog}
   */
  static fromUint8Array(bytes, options) {
    checkHeader(bytes, kHyperLogLogType, kHyperLogLogHeaderLength);
    const precision = bytes[3];
    if (precision < 4 || precision > 18 ||
        bytes.length !== kHyperLogLogHeaderLength + (1 << precision)) {
      throw invalidBytes(bytes, 'is not a valid serialized HyperLogLog');
    }
    const sketch = new HyperLogLog({ precision });
    sketch.#keys = readKeys(bytes, dataView(bytes), 4, options);
    const registers = sketch.#registers;
    const maxRank = 65 - precision;
    TypedArrayPrototypeSet(
      registers,
      TypedArrayPrototypeSubarray(bytes, kHyperLogLogHeaderLength));
    for (let i = 0; i < registers.length; i++) {
      if (registers[i] > maxRank) {
        throw invalidBytes(bytes, 'is not a valid serialized HyperLogLog');
      }
    }
    return sketch;
  }

  [customInspectSymbol](depth, options, inspect) {
    return inspectSketch('HyperLogLog', {
      precision: this.#precision,
    }, depth, options, inspect);
  }
}

setToStringTag(HyperLogLog, 'HyperLogLog');

const kMaxDepth = 32;
const kMaxCells = 2 ** 28;

function validateCount(count) {
  if (typeof count !== 'number') {
    throw new ERR_INVALID_ARG_TYPE('count', 'number', count);
  }
  if (!(count >= 0 && count !== Infinity)) {
    throw new ERR_OUT_OF_RANGE('count', '>= 0 and finite', count);
  }
}

/**
 * A Count-Min sketch, which estimates how many times each key has been
 * added (or the sum of the counts added for it) in a fixed amount of
 * memory. An estimate is never less than the true count, and with
 * probability 1 - delta it is at most epsilon * total more.
 */
class CountMinSketch {
  // The counters: `depth` rows of `width` counters, row after row.
  #counters;
  #width = 0;
  #depth = 0;
  #scale = 0;
  #keys;
  #conservative;
  #total = 0;

  /**
   * @param {{
   *   width?: number,
   *   depth?: number,
   *   epsilon?: number,
   *   delta?: number,
   *   update?: 'standard' | 'conservative',
   *   seed?: number,
   *   secret?: ArrayBuffer|TypedArray,
   * }} options
   */
  constructor(options) {
    validateObject(options, 'options');
    const {
      width,
      depth,
      epsilon,
      delta,
      update = 'standard',
    } = options;
    validateOneOf(update, 'options.update', ['standard', 'conservative']);
    const keys = createKeys(options);
    let w;
    let d;
    if (epsilon !== undefined || delta !== undefined) {
      if (width !== undefined || depth !== undefined) {
        throw new ERR_INVALID_ARG_VALUE(
          'options', withoutSecret(options),
          'cannot have both epsilon or delta and width or depth');
      }
      const e = epsilon === undefined ? 0.001 : epsilon;
      const p = delta === undefined ? 0.01 : delta;
      validateNumber(e, 'options.epsilon');
      validateNumber(p, 'options.delta');
      if (!(e > 0 && e < 1)) {
        throw new ERR_OUT_OF_RANGE('options.epsilon', '> 0 and < 1', e);
      }
      if (!(p > 0 && p < 1)) {
        throw new ERR_OUT_OF_RANGE('options.delta', '> 0 and < 1', p);
      }
      // width = e / epsilon and depth = ln(1 / delta), as in Cormode and
      // Muthukrishnan.
      w = MathCeil(MathE / e);
      d = MathCeil(MathLog(1 / p));
      if (d > kMaxDepth) d = kMaxDepth;
    } else {
      if (width === undefined) {
        throw new ERR_INVALID_ARG_VALUE(
          'options', withoutSecret(options), 'must have width or epsilon');
      }
      w = width;
      d = depth === undefined ? 4 : depth;
      validateInteger(w, 'options.width', 1);
      validateInteger(d, 'options.depth', 1, kMaxDepth);
    }
    if (w * d > kMaxCells) {
      throw new ERR_INVALID_ARG_VALUE(
        'options', withoutSecret(options), `needs more than 2 ** 28 counters`);
    }
    this.#width = w;
    this.#depth = d;
    this.#scale = w / kTwo32;
    this.#keys = keys;
    this.#conservative = update === 'conservative';
    this.#counters = new Float64Array(w * d);
  }

  /**
   * The number of counters in each row.
   * @type {number}
   */
  get width() {
    return this.#width;
  }

  /**
   * The number of rows.
   * @type {number}
   */
  get depth() {
    return this.#depth;
  }

  /** @type {'standard' | 'conservative'} */
  get update() {
    return this.#conservative ? 'conservative' : 'standard';
  }

  /**
   * The seed, or undefined for a sketch with a secret.
   * @type {number | undefined}
   */
  get seed() {
    return this.#keys.seed;
  }

  /**
   * The sum of all counts that have been added.
   * @type {number}
   */
  get total() {
    return this.#total;
  }

  /**
   * Adds count to the count of a key.
   * @param {string|number|bigint|ArrayBufferView} key
   * @param {number} [count]
   * @returns {number} The new estimate for the key.
   */
  add(key, count = 1) {
    validateCount(count);
    hashKey(key, this.#keys);
    const h1 = hashes[0];
    const h2 = hashes[1] | 1;
    const counters = this.#counters;
    const width = this.#width;
    const scale = this.#scale;
    const depth = this.#depth;
    this.#total += count;
    let estimate = Infinity;
    if (this.#conservative) {
      // Conservative update: raise each counter only as far as the new
      // estimate, which reduces the overestimate.
      for (let i = 0; i < depth; i++) {
        const c = counters[i * width +
          MathFloor(((h1 + MathImul(i, h2)) >>> 0) * scale)];
        if (c < estimate) estimate = c;
      }
      estimate += count;
      for (let i = 0; i < depth; i++) {
        const index = i * width +
          MathFloor(((h1 + MathImul(i, h2)) >>> 0) * scale);
        if (counters[index] < estimate) counters[index] = estimate;
      }
      return estimate;
    }
    for (let i = 0; i < depth; i++) {
      const index = i * width +
        MathFloor(((h1 + MathImul(i, h2)) >>> 0) * scale);
      const c = (counters[index] += count);
      if (c < estimate) estimate = c;
    }
    return estimate;
  }

  /**
   * @param {string|number|bigint|ArrayBufferView} key
   * @returns {number} The estimated count of the key: never less than its
   *   true count.
   */
  estimate(key) {
    hashKey(key, this.#keys);
    const h1 = hashes[0];
    const h2 = hashes[1] | 1;
    const counters = this.#counters;
    const width = this.#width;
    const scale = this.#scale;
    let estimate = Infinity;
    for (let i = 0, depth = this.#depth; i < depth; i++) {
      const c = counters[i * width +
        MathFloor(((h1 + MathImul(i, h2)) >>> 0) * scale)];
      if (c < estimate) estimate = c;
    }
    return estimate;
  }

  /** Removes all counts. */
  clear() {
    TypedArrayPrototypeFill(this.#counters, 0);
    this.#total = 0;
  }

  /**
   * Adds the counts of another sketch with the same width, depth and seed
   * or secret.
   * @param {CountMinSketch} other
   * @returns {CountMinSketch} The sketch.
   */
  merge(other) {
    if (typeof other !== 'object' || other === null ||
        !(#counters in other)) {
      throw new ERR_INVALID_ARG_TYPE('other', 'CountMinSketch', other);
    }
    if (other.#width !== this.#width || other.#depth !== this.#depth ||
        !sameKeys(other.#keys, this.#keys)) {
      throw new ERR_INVALID_ARG_VALUE(
        'other', other, 'must have the same width, depth and seed or secret');
    }
    const counters = this.#counters;
    const from = other.#counters;
    for (let i = 0; i < counters.length; i++) counters[i] += from[i];
    this.#total += other.#total;
    return this;
  }

  /**
   * Serializes the sketch.
   * @returns {Uint8Array}
   */
  toUint8Array() {
    const counters = this.#counters;
    const bytes = newHeader(kCountMinHeaderLength + counters.length * 8,
                            kCountMinType, this.#conservative ? 1 : 0,
                            this.#keys);
    const view = dataView(bytes);
    DataViewPrototypeSetUint32(view, 4, this.#width, true);
    DataViewPrototypeSetUint32(view, 8, this.#depth, true);
    DataViewPrototypeSetUint32(view, 12, this.#keys.tag, true);
    DataViewPrototypeSetFloat64(view, 16, this.#total, true);
    if (kLittleEndian) {
      TypedArrayPrototypeSet(
        bytes,
        new Uint8Array(TypedArrayPrototypeGetBuffer(counters)),
        kCountMinHeaderLength);
    } else {
      for (let i = 0; i < counters.length; i++) {
        DataViewPrototypeSetFloat64(view, kCountMinHeaderLength + i * 8,
                                    counters[i], true);
      }
    }
    return bytes;
  }

  /**
   * Creates a sketch from the result of toUint8Array().
   * @param {Uint8Array} bytes
   * @param {{ secret?: ArrayBuffer|TypedArray }} [options] The secret of the
   *   sketch, if it has one.
   * @returns {CountMinSketch}
   */
  static fromUint8Array(bytes, options) {
    checkHeader(bytes, kCountMinType, kCountMinHeaderLength);
    const view = dataView(bytes);
    const width = DataViewPrototypeGetUint32(view, 4, true);
    const depth = DataViewPrototypeGetUint32(view, 8, true);
    if (width < 1 || depth < 1 || depth > kMaxDepth ||
        width * depth > kMaxCells || bytes[3] > 1 ||
        bytes.length !== kCountMinHeaderLength + width * depth * 8) {
      throw invalidBytes(bytes, 'is not a valid serialized CountMinSketch');
    }
    const sketch = new CountMinSketch({
      width,
      depth,
      update: bytes[3] === 1 ? 'conservative' : 'standard',
    });
    sketch.#keys = readKeys(bytes, view, 12, options);
    sketch.#total = DataViewPrototypeGetFloat64(view, 16, true);
    const counters = sketch.#counters;
    if (kLittleEndian) {
      TypedArrayPrototypeSet(
        new Uint8Array(TypedArrayPrototypeGetBuffer(counters)),
        TypedArrayPrototypeSubarray(bytes, kCountMinHeaderLength));
    } else {
      for (let i = 0; i < counters.length; i++) {
        counters[i] = DataViewPrototypeGetFloat64(
          view, kCountMinHeaderLength + i * 8, true);
      }
    }
    // A comparison with NaN is false.
    let valid = sketch.#total >= 0;
    for (let i = 0; valid && i < counters.length; i++) valid = counters[i] >= 0;
    if (!valid) {
      throw invalidBytes(bytes, 'is not a valid serialized CountMinSketch');
    }
    return sketch;
  }

  [customInspectSymbol](depth, options, inspect) {
    return inspectSketch('CountMinSketch', {
      width: this.#width,
      depth: this.#depth,
      total: this.#total,
    }, depth, options, inspect);
  }
}

setToStringTag(CountMinSketch, 'CountMinSketch');

module.exports = {
  CountMinSketch,
  HyperLogLog,
};
