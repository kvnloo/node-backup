'use strict';

// The implementation lives in deps/structures, vendored from
// https://github.com/jasnell/node-structures.

const { emitExperimentalWarning } = require('internal/util');

emitExperimentalWarning('node:structures/cache');

module.exports = require('internal/deps/structures/lib/cache');
