'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { Settings } = require('../src/main/settings');
const { confirmUsage } = require('../src/main/usage-notice');

test('only accepting with the box checked suppresses the notice on later starts', async t => {
  const cache = path.resolve(__dirname, '../.cache');
  fs.mkdirSync(cache, { recursive: true });
  const directory = fs.mkdtempSync(path.join(cache, 'usage-notice-'));
  const file = path.join(directory, 'settings.json');
  t.after(() => {
    fs.rmSync(file, { force: true });
    fs.rmdirSync(directory);
  });

  assert.equal(await confirmUsage(new Settings(file), async () => null), false);
  assert.equal(await confirmUsage(new Settings(file), async () => ({ remember: false })), true);
  assert.equal(new Settings(file).get('skipUsageNotice'), false);
  assert.equal(await confirmUsage(new Settings(file), async () => ({ remember: true })), true);
  assert.equal(await confirmUsage(new Settings(file), () => assert.fail('The notice was already accepted')), true);
});
