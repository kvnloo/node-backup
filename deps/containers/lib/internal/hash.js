'use strict';

// Fast non-cryptographic hashing for the probabilistic containers
// (node:containers/filter and node:containers/sketch).
//
// hashKey(key, seed) computes two independent 32-bit hashes of a key and
// stores them, as signed 32-bit integers, in hashes[0] and hashes[1]. Together
// they form a 64-bit hash, so they can be used for Kirsch-Mitzenmacher double
// hashing (g(i) = h1 + i * h2) and as a fingerprint. Results are written to a
// shared Int32Array instead of being returned in an object so that hashing
// does not allocate.
//
// The mixing is MurmurHash3 x86 style with two lanes that each consume one
// 32-bit word per block and are cross-mixed, followed by the MurmurHash3
// finalizer on each lane. Keys of different types are hashed with different
// initial states, so 1, 1n, '\x01' and Uint8Array [1] hash differently.
//
//   - Strings are hashed by UTF-16 code unit, two code units per word, with no
//     encoding step.
//   - Numbers that are int32 values are hashed as that integer (so -0 hashes
//     as 0), all NaN values hash the same, and other numbers are hashed by
//     their float64 bits. Equal numbers under SameValueZero hash the same.
//   - BigInts are hashed 32 bits at a time, least significant first.
//   - ArrayBufferViews are hashed by their bytes.

const {
  BigInt,
  BigIntAsUintN,
  DataViewPrototypeGetBuffer,
  DataViewPrototypeGetByteLength,
  DataViewPrototypeGetByteOffset,
  Float64Array,
  Int32Array,
  MathImul,
  Number,
  StringPrototypeCharCodeAt,
  TypedArrayPrototypeGetBuffer,
  TypedArrayPrototypeGetByteLength,
  TypedArrayPrototypeGetByteOffset,
  Uint32Array,
  Uint8Array,
} = require('./primordials');

const {
  codes: {
    ERR_INVALID_ARG_TYPE,
  },
} = require('./errors');
const {
  isArrayBufferView,
  isDataView,
  isUint8Array,
} = require('node:util/types');

const hashes = new Int32Array(2);

const kLittleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const float64 = new Float64Array(1);
const float64Words = new Uint32Array(float64.buffer);
const kLow = kLittleEndian ? 0 : 1;
const kHigh = kLittleEndian ? 1 : 0;

// The initial state of the second lane for each key type.
const kStringTag = 0x2545f491;
const kNumberTag = 0x6c62272e;
const kBigIntTag = 0x0b4611a5;
const kBytesTag = 0x7f4a7c15;

const C1 = 0xcc9e2d51 | 0;
const C2 = 0x1b873593;
const C3 = 0x38b34ae5;
const C4 = 0xa1e38b93 | 0;

const k32 = BigInt(32);
const kZero = BigInt(0);
const kMinusOne = BigInt(-1);

function fmix(h) {
  h ^= h >>> 16;
  h = MathImul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = MathImul(h, 0xc2b2ae35);
  return h ^ (h >>> 16);
}

// The lanes are kept in local variables and the mixing steps are written out
// in each function: module-level mutable variables would make each update
// allocate a HeapNumber, which makes hashing several times slower.
//
// One block mixes a word into each lane, as in MurmurHash3 x86_128:
//   k1 = rotl(w1 * C1, 15) * C2; h1 = (rotl(h1 ^ k1, 19) + h2) * 5 + A1
//   k2 = rotl(w2 * C3, 16) * C4; h2 = (rotl(h2 ^ k2, 17) + h1) * 5 + A2
// The tail mixes the remaining words without rotating the lanes. Finishing
// mixes in the length, cross-adds the lanes and applies fmix() to each.

const A1 = 0x561ccd1b;
const A2 = 0x0bcaa747;

function finish(h1, h2, length) {
  h1 ^= length;
  h2 ^= length;
  h1 = (h1 + h2) | 0;
  h2 = (h2 + h1) | 0;
  h1 = fmix(h1);
  h2 = fmix(h2);
  h1 = (h1 + h2) | 0;
  hashes[0] = h1;
  hashes[1] = (h2 + h1) | 0;
}

// Hashes one block of two words, for numbers.
function hashBlock(w1, w2, seed, tag, length) {
  let h1 = seed | 0;
  let h2 = (seed ^ tag) | 0;
  let k1 = MathImul(w1, C1);
  k1 = (k1 << 15) | (k1 >>> 17);
  h1 ^= MathImul(k1, C2);
  h1 = (h1 << 19) | (h1 >>> 13);
  h1 = (h1 + h2) | 0;
  h1 = (MathImul(h1, 5) + A1) | 0;
  let k2 = MathImul(w2, C3);
  k2 = (k2 << 16) | (k2 >>> 16);
  h2 ^= MathImul(k2, C4);
  h2 = (h2 << 17) | (h2 >>> 15);
  h2 = (h2 + h1) | 0;
  h2 = (MathImul(h2, 5) + A2) | 0;
  finish(h1, h2, length);
}

function hashString(key, seed) {
  let h1 = seed | 0;
  let h2 = (seed ^ kStringTag) | 0;
  const length = key.length;
  const end = length & ~3;
  let i = 0;
  let k1;
  let k2;
  for (; i < end; i += 4) {
    k1 = MathImul(StringPrototypeCharCodeAt(key, i) |
                  (StringPrototypeCharCodeAt(key, i + 1) << 16), C1);
    k1 = (k1 << 15) | (k1 >>> 17);
    h1 ^= MathImul(k1, C2);
    h1 = (h1 << 19) | (h1 >>> 13);
    h1 = (h1 + h2) | 0;
    h1 = (MathImul(h1, 5) + A1) | 0;
    k2 = MathImul(StringPrototypeCharCodeAt(key, i + 2) |
                  (StringPrototypeCharCodeAt(key, i + 3) << 16), C3);
    k2 = (k2 << 16) | (k2 >>> 16);
    h2 ^= MathImul(k2, C4);
    h2 = (h2 << 17) | (h2 >>> 15);
    h2 = (h2 + h1) | 0;
    h2 = (MathImul(h2, 5) + A2) | 0;
  }
  if (i < length) {
    let w1 = StringPrototypeCharCodeAt(key, i);
    let w2 = 0;
    if (i + 1 < length) w1 |= StringPrototypeCharCodeAt(key, i + 1) << 16;
    if (i + 2 < length) w2 = StringPrototypeCharCodeAt(key, i + 2);
    k1 = MathImul(w1, C1);
    k1 = (k1 << 15) | (k1 >>> 17);
    h1 ^= MathImul(k1, C2);
    k2 = MathImul(w2, C3);
    k2 = (k2 << 16) | (k2 >>> 16);
    h2 ^= MathImul(k2, C4);
  }
  finish(h1, h2, length);
}

function hashNumber(key, seed) {
  if ((key | 0) === key) {
    // Also covers -0, as (-0 | 0) is 0.
    hashBlock(key | 0, 0, seed, kNumberTag, 4);
  } else if (key === key) { // eslint-disable-line no-self-compare
    float64[0] = key;
    hashBlock(float64Words[kLow] | 0, float64Words[kHigh] | 0,
              seed, kNumberTag, 8);
  } else {
    // All NaN values hash the same.
    hashBlock(0, 0x7ff80000, seed, kNumberTag, 8);
  }
}

function hashBigInt(key, seed) {
  let h1 = seed | 0;
  let h2 = (seed ^ kBigIntTag) | 0;
  let words = 0;
  let w1 = 0;
  let k1;
  let k2;
  // Two's complement words, least significant first, until only sign
  // extension is left. The sign is mixed in with the length.
  do {
    const word = Number(BigIntAsUintN(32, key)) | 0;
    key >>= k32;
    if ((words & 1) === 0) {
      w1 = word;
    } else {
      k1 = MathImul(w1, C1);
      k1 = (k1 << 15) | (k1 >>> 17);
      h1 ^= MathImul(k1, C2);
      h1 = (h1 << 19) | (h1 >>> 13);
      h1 = (h1 + h2) | 0;
      h1 = (MathImul(h1, 5) + A1) | 0;
      k2 = MathImul(word, C3);
      k2 = (k2 << 16) | (k2 >>> 16);
      h2 ^= MathImul(k2, C4);
      h2 = (h2 << 17) | (h2 >>> 15);
      h2 = (h2 + h1) | 0;
      h2 = (MathImul(h2, 5) + A2) | 0;
    }
    words++;
  } while (key !== kZero && key !== kMinusOne);
  if ((words & 1) === 1) {
    k1 = MathImul(w1, C1);
    k1 = (k1 << 15) | (k1 >>> 17);
    h1 ^= MathImul(k1, C2);
  }
  finish(h1, h2, key === kZero ? words : ~words);
}

function hashBytes(bytes, seed) {
  let h1 = seed | 0;
  let h2 = (seed ^ kBytesTag) | 0;
  const length = bytes.length;
  const end = length & ~7;
  let i = 0;
  let k1;
  let k2;
  for (; i < end; i += 8) {
    k1 = MathImul(bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) |
                  (bytes[i + 3] << 24), C1);
    k1 = (k1 << 15) | (k1 >>> 17);
    h1 ^= MathImul(k1, C2);
    h1 = (h1 << 19) | (h1 >>> 13);
    h1 = (h1 + h2) | 0;
    h1 = (MathImul(h1, 5) + A1) | 0;
    k2 = MathImul(bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) |
                  (bytes[i + 7] << 24), C3);
    k2 = (k2 << 16) | (k2 >>> 16);
    h2 ^= MathImul(k2, C4);
    h2 = (h2 << 17) | (h2 >>> 15);
    h2 = (h2 + h1) | 0;
    h2 = (MathImul(h2, 5) + A2) | 0;
  }
  if (i < length) {
    let w1 = 0;
    let w2 = 0;
    for (let shift = 0; i < length; i++, shift += 8) {
      if (shift < 32) {
        w1 |= bytes[i] << shift;
      } else {
        w2 |= bytes[i] << (shift - 32);
      }
    }
    k1 = MathImul(w1, C1);
    k1 = (k1 << 15) | (k1 >>> 17);
    h1 ^= MathImul(k1, C2);
    k2 = MathImul(w2, C3);
    k2 = (k2 << 16) | (k2 >>> 16);
    h2 ^= MathImul(k2, C4);
  }
  finish(h1, h2, length);
}

function toBytes(view) {
  if (isUint8Array(view)) return view;
  if (isDataView(view)) {
    return new Uint8Array(DataViewPrototypeGetBuffer(view),
                          DataViewPrototypeGetByteOffset(view),
                          DataViewPrototypeGetByteLength(view));
  }
  return new Uint8Array(TypedArrayPrototypeGetBuffer(view),
                        TypedArrayPrototypeGetByteOffset(view),
                        TypedArrayPrototypeGetByteLength(view));
}

/**
 * Hashes a key, storing two independent 32-bit hashes in hashes[0] and
 * hashes[1].
 * @param {string|number|bigint|ArrayBufferView} key
 * @param {number} seed A 32-bit seed.
 */
function hashKey(key, seed) {
  if (typeof key === 'string') {
    hashString(key, seed);
  } else if (typeof key === 'number') {
    hashNumber(key, seed);
  } else if (typeof key === 'bigint') {
    hashBigInt(key, seed);
  } else if (isArrayBufferView(key)) {
    hashBytes(toBytes(key), seed);
  } else {
    throw new ERR_INVALID_ARG_TYPE(
      'key', ['string', 'number', 'bigint', 'ArrayBufferView'], key);
  }
}

module.exports = {
  fmix,
  hashKey,
  hashes,
  kLittleEndian,
};
