'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { writeManifest } = require('../scripts/installer-manifest');

test('installer verifies every packaged file while excluding preserved account data', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'EasyLauncher-installer-'));
  let manifest;
  try {
    fs.mkdirSync(path.join(folder, 'resources'));
    fs.mkdirSync(path.join(folder, 'data'));
    fs.writeFileSync(path.join(folder, 'EasyLauncher.exe'), 'application');
    fs.writeFileSync(path.join(folder, 'resources', 'app.asar'), 'package');
    fs.writeFileSync(path.join(folder, 'data', 'accounts.enc'), 'private');
    manifest = await writeManifest(folder, 'test-' + process.pid);
    const lines = fs.readFileSync(manifest, 'utf8').trim().split('\n');
    assert.equal(lines.length, 2);
    for (const line of lines) {
      const [digest, relative] = line.split('|');
      assert.equal(digest, crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, relative))).digest('hex'));
      assert.equal(relative.startsWith('data'), false);
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
    if (manifest) fs.rmSync(manifest, { force: true });
  }
});
