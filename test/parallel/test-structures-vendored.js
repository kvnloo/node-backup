// Flags: --experimental-structures --expose-internals --no-warnings
'use strict';

// Each node:structures/* module re-exports the implementation vendored in
// deps/structures, which must also run outside of core, as the
// @nodejs/structures package does.

require('../common');
const assert = require('node:assert');
const path = require('node:path');
const { internalBinding } = require('internal/test/binding');

const ids = internalBinding('builtins').builtinIds
  .filter((id) => id.startsWith('structures/'));
assert.ok(ids.length > 0);

for (const id of ids) {
  const name = id.slice('structures/'.length);
  const builtin = require(`node:${id}`);
  assert.strictEqual(builtin, require(`internal/deps/structures/lib/${name}`));

  const copy = require(
    path.resolve(__dirname, `../../deps/structures/lib/${name}.js`));
  assert.notStrictEqual(copy, builtin);
  assert.deepStrictEqual(Object.keys(copy), Object.keys(builtin));
}
