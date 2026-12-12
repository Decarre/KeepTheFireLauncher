'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');

async function writeManifest(directory, version = require('../package.json').version) {
  directory = path.resolve(directory);
  const files = [];
  async function walk(folder) {
    for (const entry of await fs.promises.readdir(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (folder !== directory || entry.name !== 'data') await walk(file);
      } else if (entry.isFile()) files.push(file);
    }
  }
  await walk(directory);
  const lines = [];
  for (const file of files.sort()) {
    const digest = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
    lines.push(digest.digest('hex') + '|' + path.relative(directory, file));
  }
  const manifest = path.join(root, '.cache', 'installer-manifests', version + '.txt');
  await fs.promises.mkdir(path.dirname(manifest), { recursive: true });
  await fs.promises.writeFile(manifest, lines.join('\n') + '\n');
  return manifest;
}
// Run after executable metadata/signing has finalized the bytes, before installer compression.
module.exports = context => writeManifest(context.appOutDir);
module.exports.writeManifest = writeManifest;
