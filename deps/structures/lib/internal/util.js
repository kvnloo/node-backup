'use strict';

// A subset of Node.js core's internal/util, and the clock of
// internal/perf/utils.

const {
  ObjectFreeze,
  SymbolFor,
} = require('./primordials');

const { addAbortListener } = require('node:events');
const { performance } = require('node:perf_hooks');

// The symbol that util.inspect() looks up, as util.inspect.custom.
const customInspectSymbol = SymbolFor('nodejs.util.inspect.custom');

const kEmptyObject = ObjectFreeze({ __proto__: null });

// Core reads the internal state of a genuine AbortSignal rather than its
// public (and user-replaceable) getters. A package can only use the public
// API, which also covers objects that only look like an AbortSignal.

function isAborted(signal) {
  if (signal == null) return false;
  return signal.aborted === true;
}

function getAbortReason(signal) {
  if (signal == null) return undefined;
  return signal.reason;
}

// Adds `algorithm` as a once 'abort' listener that stopImmediatePropagation()
// in another listener can't prevent, like core's abort algorithms. Returns
// the handle to pass to removeAbortAlgorithm(), or undefined if `signal` is
// already aborted.
function addAbortAlgorithm(signal, algorithm) {
  if (signal == null || isAborted(signal)) return undefined;
  addAbortListener(signal, algorithm);
  return algorithm;
}

function removeAbortAlgorithm(signal, handle) {
  if (signal == null || handle === undefined) return;
  signal.removeEventListener('abort', handle);
}

// Milliseconds from an arbitrary origin, from a monotonic clock.
function now() {
  return performance.now();
}

module.exports = {
  addAbortAlgorithm,
  customInspectSymbol,
  getAbortReason,
  isAborted,
  kEmptyObject,
  now,
  removeAbortAlgorithm,
};
