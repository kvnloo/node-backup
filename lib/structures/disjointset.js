'use strict';

// The implementation lives in deps/structures, vendored from
// https://github.com/jasnell/node-structures.

const { emitExperimentalWarning } = require('internal/util');

emitExperimentalWarning('node:structures/disjointset');

module.exports = require('internal/deps/structures/lib/disjointset');
