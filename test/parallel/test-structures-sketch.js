// Flags: --experimental-structures
'use strict';

const common = require('../common');
const assert = require('node:assert');
const { inspect } = require('node:util');

common.expectWarning(
  'ExperimentalWarning',
  'node:structures/sketch is an experimental feature and might change at ' +
  'any time');

const { CountMinSketch, HyperLogLog } = require('node:structures/sketch');

assert.throws(() => require('structures/sketch'),
              { code: 'MODULE_NOT_FOUND' });

// A deterministic pseudo-random number generator (mulberry32).
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const invalidKeys = [undefined, null, true, {}, Symbol('s')];

{
  // HyperLogLog construction and validation.
  const sketch = new HyperLogLog();
  assert.strictEqual(sketch.precision, 14);
  assert.strictEqual(sketch.seed, 0);
  assert.strictEqual(sketch.count(), 0);
  assert.strictEqual(new HyperLogLog({ precision: 4, seed: 9 }).seed, 9);
  for (const precision of [3, 19, 10.5]) {
    assert.throws(() => new HyperLogLog({ precision }),
                  { code: 'ERR_OUT_OF_RANGE' });
  }
  assert.throws(() => new HyperLogLog({ precision: '10' }),
                { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => new HyperLogLog(null), { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => new HyperLogLog({ seed: -1 }),
                { code: 'ERR_OUT_OF_RANGE' });
  for (const key of invalidKeys) {
    assert.throws(() => sketch.add(key), { code: 'ERR_INVALID_ARG_TYPE' });
  }
}

{
  // Small cardinalities are exact or nearly so.
  const sketch = new HyperLogLog();
  assert.strictEqual(sketch.add('a'), sketch);
  assert.strictEqual(sketch.count(), 1);
  sketch.add('a');
  assert.strictEqual(sketch.count(), 1);
  // Equal keys under SameValueZero count once.
  sketch.add(0).add(-0).add(NaN).add(Number('NaN'));
  assert.strictEqual(sketch.count(), 3);
  // Keys of different types are different keys.
  sketch.add(1n).add(new Uint8Array([1])).add('1').add(1);
  assert.strictEqual(sketch.count(), 7);
  for (let i = 0; i < 100; i++) sketch.add(`k${i}`);
  assert.strictEqual(sketch.count(), 107);
}

{
  // The relative error stays within a few standard errors
  // (1.04 / sqrt(2 ** precision)) across the whole range, including the
  // range where plain HyperLogLog needs linear counting or bias correction.
  for (const precision of [8, 12, 14]) {
    const standardError = 1.04 / Math.sqrt(2 ** precision);
    const sketch = new HyperLogLog({ precision });
    let added = 0;
    for (const target of [10, 100, 1000, 5000, 20000, 60000, 200000]) {
      while (added < target) sketch.add(`item:${added++}`);
      const error = Math.abs(sketch.count() - target) / target;
      assert.ok(error < Math.max(4 * standardError, 0.02),
                `precision ${precision}, ${target}: ${sketch.count()}`);
    }
  }

  // The mean over many seeds is unbiased.
  const precision = 10;
  for (const target of [500, 3000, 20000]) {
    let sum = 0;
    for (let seed = 0; seed < 30; seed++) {
      const sketch = new HyperLogLog({ precision, seed });
      for (let i = 0; i < target; i++) sketch.add(i);
      sum += sketch.count() / target;
    }
    const bias = sum / 30 - 1;
    assert.ok(Math.abs(bias) < 0.02, `bias ${bias} at ${target}`);
  }
}

{
  // HyperLogLog merge(), clear() and serialization.
  const a = new HyperLogLog({ precision: 12 });
  const b = new HyperLogLog({ precision: 12 });
  const all = new HyperLogLog({ precision: 12 });
  for (let i = 0; i < 30000; i++) {
    (i % 3 === 0 ? a : b).add(i);
    all.add(i);
  }
  // Overlapping keys.
  for (let i = 0; i < 5000; i++) a.add(i);
  assert.strictEqual(a.merge(b), a);
  assert.deepStrictEqual(a.toUint8Array(), all.toUint8Array());
  assert.strictEqual(a.count(), all.count());
  assert.throws(() => a.merge(new HyperLogLog({ precision: 13 })),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => a.merge(new HyperLogLog({ precision: 12, seed: 1 })),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => a.merge({}), { code: 'ERR_INVALID_ARG_TYPE' });

  const bytes = all.toUint8Array();
  assert.strictEqual(bytes.length, 8 + 4096);
  const copy = HyperLogLog.fromUint8Array(bytes);
  assert.strictEqual(copy.precision, 12);
  assert.strictEqual(copy.count(), all.count());
  const seeded = HyperLogLog.fromUint8Array(
    new HyperLogLog({ precision: 4, seed: 123 }).add('x').toUint8Array());
  assert.strictEqual(seeded.seed, 123);
  assert.strictEqual(seeded.count(), 1);
  assert.throws(() => HyperLogLog.fromUint8Array(bytes.subarray(1)),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => HyperLogLog.fromUint8Array(bytes.subarray(0, 100)),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => HyperLogLog.fromUint8Array(null),
                { code: 'ERR_INVALID_ARG_TYPE' });
  const corrupt = new Uint8Array(bytes);
  corrupt[10] = 60; // Larger than any rank for precision 12.
  assert.throws(() => HyperLogLog.fromUint8Array(corrupt),
                { code: 'ERR_INVALID_ARG_VALUE' });

  all.clear();
  assert.strictEqual(all.count(), 0);
  assert.ok(copy.count() > 0);
}

{
  // HyperLogLog inspection.
  const sketch = new HyperLogLog({ precision: 10 });
  assert.strictEqual(inspect(sketch), 'HyperLogLog { precision: 10 }');
  assert.strictEqual(inspect({ a: { b: sketch } }, { depth: 1 }),
                     '{ a: { b: [HyperLogLog] } }');
  assert.strictEqual(Object.prototype.toString.call(sketch),
                     '[object HyperLogLog]');
  assert.strictEqual(sketch[Symbol.iterator], undefined);
}

{
  // CountMinSketch construction and validation.
  const sized = new CountMinSketch({ epsilon: 0.01, delta: 0.01 });
  assert.strictEqual(sized.width, 272);
  assert.strictEqual(sized.depth, 5);
  assert.strictEqual(sized.update, 'standard');
  assert.strictEqual(sized.total, 0);
  const defaults = new CountMinSketch({ epsilon: 0.001 });
  assert.strictEqual(defaults.width, 2719);
  assert.strictEqual(defaults.depth, 5);
  const explicit = new CountMinSketch({ width: 100 });
  assert.strictEqual(explicit.width, 100);
  assert.strictEqual(explicit.depth, 4);
  const conservative = new CountMinSketch({ width: 10, depth: 2,
                                            update: 'conservative',
                                            seed: 3 });
  assert.strictEqual(conservative.update, 'conservative');
  assert.strictEqual(conservative.seed, 3);

  assert.throws(() => new CountMinSketch(), { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => new CountMinSketch({}),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => new CountMinSketch({ width: 10, epsilon: 0.1 }),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => new CountMinSketch({ depth: 2, delta: 0.1 }),
                { code: 'ERR_INVALID_ARG_VALUE' });
  for (const epsilon of [0, 1, -1, NaN]) {
    assert.throws(() => new CountMinSketch({ epsilon }),
                  { code: 'ERR_OUT_OF_RANGE' });
  }
  assert.throws(() => new CountMinSketch({ delta: 1 }),
                { code: 'ERR_OUT_OF_RANGE' });
  assert.throws(() => new CountMinSketch({ epsilon: '0.1' }),
                { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => new CountMinSketch({ width: 0 }),
                { code: 'ERR_OUT_OF_RANGE' });
  assert.throws(() => new CountMinSketch({ width: 10, depth: 33 }),
                { code: 'ERR_OUT_OF_RANGE' });
  assert.throws(() => new CountMinSketch({ width: 2 ** 27, depth: 4 }),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => new CountMinSketch({ width: 10, update: 'fast' }),
                { code: 'ERR_INVALID_ARG_VALUE' });

  for (const count of [-1, NaN, Infinity]) {
    assert.throws(() => explicit.add('a', count),
                  { code: 'ERR_OUT_OF_RANGE' });
  }
  assert.throws(() => explicit.add('a', '1'),
                { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => explicit.add('a', 1n),
                { code: 'ERR_INVALID_ARG_TYPE' });
  for (const key of invalidKeys) {
    assert.throws(() => explicit.add(key), { code: 'ERR_INVALID_ARG_TYPE' });
    assert.throws(() => explicit.estimate(key),
                  { code: 'ERR_INVALID_ARG_TYPE' });
  }
  assert.strictEqual(explicit.total, 0);
}

{
  // Basic counting.
  for (const update of ['standard', 'conservative']) {
    const sketch = new CountMinSketch({ width: 1000, depth: 4, update });
    assert.strictEqual(sketch.estimate('a'), 0);
    assert.strictEqual(sketch.add('a'), 1);
    assert.strictEqual(sketch.add('a', 2), 3);
    assert.strictEqual(sketch.add('b', 0.5), 0.5);
    assert.strictEqual(sketch.add(-0, 4), 4);
    assert.strictEqual(sketch.add(0), 5);
    assert.strictEqual(sketch.add(NaN), 1);
    assert.strictEqual(sketch.estimate('a'), 3);
    assert.strictEqual(sketch.estimate('b'), 0.5);
    assert.strictEqual(sketch.estimate(0), 5);
    assert.strictEqual(sketch.estimate(Number('NaN')), 1);
    assert.strictEqual(sketch.total, 9.5);
    sketch.clear();
    assert.strictEqual(sketch.total, 0);
    assert.strictEqual(sketch.estimate('a'), 0);
  }
}

{
  // Estimates on a skewed stream are never below the true count, and stay
  // within epsilon * total for nearly all keys (the guarantee is per key,
  // with probability 1 - delta). Conservative update is at least as
  // accurate.
  const epsilon = 0.002;
  const delta = 0.01;
  const standard = new CountMinSketch({ epsilon, delta });
  const conservative = new CountMinSketch({ epsilon, delta,
                                            update: 'conservative' });
  const truth = new Map();
  const rand = random(1);
  const total = 100000;
  for (let i = 0; i < total; i++) {
    // Zipf-like: small keys are frequent, and there is a long tail.
    const head = Math.floor(1 / (rand() + 1e-4));
    const key = `k${head + Math.floor(rand() * 50) * 10000}`;
    truth.set(key, (truth.get(key) ?? 0) + 1);
    standard.add(key);
    conservative.add(key);
  }
  assert.strictEqual(standard.total, total);
  let standardFailures = 0;
  let conservativeError = 0;
  let standardError = 0;
  for (const [key, count] of truth) {
    const s = standard.estimate(key);
    const c = conservative.estimate(key);
    assert.ok(s >= count);
    assert.ok(c >= count);
    assert.ok(c <= s);
    if (s - count > epsilon * total) standardFailures++;
    standardError += s - count;
    conservativeError += c - count;
  }
  assert.ok(standardFailures <= truth.size * delta,
            `${standardFailures} of ${truth.size}`);
  assert.ok(conservativeError <= standardError);
}

{
  // CountMinSketch merge() and serialization.
  const a = new CountMinSketch({ width: 500, depth: 3, seed: 8 });
  const b = new CountMinSketch({ width: 500, depth: 3, seed: 8 });
  const all = new CountMinSketch({ width: 500, depth: 3, seed: 8 });
  for (let i = 0; i < 5000; i++) {
    const key = i % 700;
    (i & 1 ? a : b).add(key, 2);
    all.add(key, 2);
  }
  assert.strictEqual(a.merge(b), a);
  assert.strictEqual(a.total, 10000);
  assert.deepStrictEqual(a.toUint8Array(), all.toUint8Array());
  assert.throws(() => a.merge(new CountMinSketch({ width: 500, depth: 4,
                                                   seed: 8 })),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => a.merge(new CountMinSketch({ width: 500, depth: 3 })),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => a.merge(new HyperLogLog()),
                { code: 'ERR_INVALID_ARG_TYPE' });

  const conservative = new CountMinSketch({ width: 50, depth: 2,
                                            update: 'conservative' });
  conservative.add('x', 3);
  for (const sketch of [all, conservative]) {
    const bytes = sketch.toUint8Array();
    assert.strictEqual(bytes.length, 24 + sketch.width * sketch.depth * 8);
    const copy = CountMinSketch.fromUint8Array(bytes);
    assert.strictEqual(copy.width, sketch.width);
    assert.strictEqual(copy.depth, sketch.depth);
    assert.strictEqual(copy.seed, sketch.seed);
    assert.strictEqual(copy.update, sketch.update);
    assert.strictEqual(copy.total, sketch.total);
    assert.deepStrictEqual(copy.toUint8Array(), bytes);
    const padded = Buffer.alloc(bytes.length + 1);
    padded.set(bytes, 1);
    assert.deepStrictEqual(
      CountMinSketch.fromUint8Array(padded.subarray(1)).toUint8Array(), bytes);
  }
  assert.strictEqual(
    CountMinSketch.fromUint8Array(all.toUint8Array()).estimate(5),
    all.estimate(5));
  const bytes = all.toUint8Array();
  assert.throws(() => CountMinSketch.fromUint8Array(bytes.subarray(8)),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => CountMinSketch.fromUint8Array(bytes.subarray(0, 100)),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(() => HyperLogLog.fromUint8Array(bytes),
                { code: 'ERR_INVALID_ARG_VALUE' });
  assert.throws(
    () => CountMinSketch.fromUint8Array(new HyperLogLog().toUint8Array()),
    { code: 'ERR_INVALID_ARG_VALUE' });
}

{
  // CountMinSketch inspection.
  const sketch = new CountMinSketch({ width: 10, depth: 2 });
  sketch.add('a', 3);
  assert.strictEqual(inspect(sketch),
                     'CountMinSketch { width: 10, depth: 2, total: 3 }');
  assert.strictEqual(inspect({ a: { b: sketch } }, { depth: 1 }),
                     '{ a: { b: [CountMinSketch] } }');
  assert.strictEqual(Object.prototype.toString.call(sketch),
                     '[object CountMinSketch]');
  assert.strictEqual(sketch[Symbol.iterator], undefined);
}

{
  // CountMinSketch.fromUint8Array() rejects counts that cannot occur.
  const bytes = new CountMinSketch({ width: 2, depth: 1 }).toUint8Array();
  const view = new DataView(bytes.buffer);
  for (const offset of [16, 24, 32]) {  // The total and the two counters
    for (const value of [NaN, -1]) {
      view.setFloat64(offset, value, true);
      assert.throws(() => CountMinSketch.fromUint8Array(bytes),
                    { code: 'ERR_INVALID_ARG_VALUE' });
    }
    view.setFloat64(offset, 0, true);
  }
  assert.strictEqual(CountMinSketch.fromUint8Array(bytes).total, 0);
}
