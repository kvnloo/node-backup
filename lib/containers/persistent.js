'use strict';

// The implementation lives in deps/containers, vendored from
// https://github.com/jasnell/node-containers.

const { emitExperimentalWarning } = require('internal/util');

emitExperimentalWarning('node:containers/persistent');

module.exports = require('internal/deps/containers/lib/persistent');
