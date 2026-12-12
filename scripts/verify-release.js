'use strict';
// Run against a built app.asar. --release additionally requires committed PC sources.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const asar = require('asar');
const root = path.resolve(__dirname, '..');
const archive = path.resolve(process.argv[2] || 'dist/win-unpacked/resources/app.asar');
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const fail = (message) => {
  throw Error(message);
};
const { version } = require('../package.json');
const lock = require('../package-lock.json');
const packaged = JSON.parse(asar.extractFile(archive, 'package.json'));
if ([lock.version, lock.packages[''].version, packaged.version].some((v) => v !== version))
  fail('Version mismatch');
const headings = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').split(/\r?\n/);
if (!headings.includes('## v' + version)) fail('Missing changelog');
const expected = new Set(['main.js', 'THIRD-PARTY-NOTICES.md']);
function collect(dir) {
  for (const item of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const name = path.join(dir, item.name);
    if (item.isDirectory()) collect(name);
    else if (item.isFile()) expected.add(name);
    else fail('Unexpected linked source');
  }
}
collect('src');
for (const file of asar.listPackage(archive)) {
  const name = path.normalize(file.slice(1));
  if (
    asar.statFile(archive, name).files ||
    name.startsWith('node_modules' + path.sep) ||
    name === 'package.json'
  )
    continue;
  if (!expected.delete(name)) fail('Unexpected packaged file');
  if (!fs.readFileSync(path.join(root, name)).equals(asar.extractFile(archive, name)))
    fail('Outdated packaged source: ' + name);
}
if (expected.size) fail('Missing packaged sources: ' + expected.size);
if (process.argv.includes('--release')) {
  const paths = [
    'src',
    'main.js',
    'package.json',
    'package-lock.json',
    'CHANGELOG.md',
    'scripts',
    'tests',
    'THIRD-PARTY-NOTICES.md',
  ];
  if (git('status', '--porcelain', '--', ...paths).trim())
    fail('Commit or isolate pending PC changes before publishing');
  const tracked = new Set(
    git('ls-files', '-z', '--', 'src')
      .split('\0')
      .map((f) => path.normalize(f))
  );
  for (const file of asar.listPackage(archive)) {
    const name = path.normalize(file.slice(1));
    if (name.startsWith('src' + path.sep) && !asar.statFile(archive, name).files && !tracked.has(name))
      fail('Untracked packaged file');
  }
}
console.log('Verified package and source files for v' + version);
