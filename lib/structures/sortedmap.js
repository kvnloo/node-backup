'use strict';

// The implementation lives in deps/structures, vendored from
// https://github.com/jasnell/node-structures.

const { emitExperimentalWarning } = require('internal/util');

emitExperimentalWarning('node:structures/sortedmap');

module.exports = require('internal/deps/structures/lib/sortedmap');
