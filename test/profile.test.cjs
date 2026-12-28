'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { profileDirectory } = require('../desktop/profile.cjs');
const { productName } = require('../package.json');

test('new installs use the current name, upgrades preserve the most recent existing profile', t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'dengleme-test-'));
  t.after(() => fs.rmSync(parent, {recursive: true, force: true}));
  const current = path.join(parent, productName);
  assert.equal(productName, '蹬了么');
  assert.equal(profileDirectory(current,parent), current);
  fs.mkdirSync(current);
  for (const name of ['余刻','重置了没',productName]) {
    const dir = path.join(parent, name);
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'state.json'), '{}');
    assert.equal(profileDirectory(current,parent), dir);
  }
});
