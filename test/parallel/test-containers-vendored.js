// Flags: --experimental-containers --expose-internals --no-warnings
'use strict';

// Each node:containers/* module re-exports the implementation vendored in
// deps/containers, which must also run outside of core, as the
// @nodejs/containers package does.

require('../common');
const assert = require('node:assert');
const path = require('node:path');
const { internalBinding } = require('internal/test/binding');

const ids = internalBinding('builtins').builtinIds
  .filter((id) => id.startsWith('containers/'));
assert.ok(ids.length > 0);

for (const id of ids) {
  const name = id.slice('containers/'.length);
  const builtin = require(`node:${id}`);
  assert.strictEqual(builtin, require(`internal/deps/containers/lib/${name}`));

  const copy = require(
    path.resolve(__dirname, `../../deps/containers/lib/${name}.js`));
  assert.notStrictEqual(copy, builtin);
  assert.deepStrictEqual(Object.keys(copy), Object.keys(builtin));
}
