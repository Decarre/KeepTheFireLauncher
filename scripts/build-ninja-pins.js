'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { decodeMovie } = require('../src/main/assist-levels-swf');
const { readActivityCode } = require('../src/main/activity-code-swf');
const practice = require('../src/flash/filtered-practice.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

if (!process.argv[2]) throw new Error('Usage: node scripts/build-ninja-pins.js <official NinjaPlugin.swf>');
const root = path.resolve(__dirname, '..');
const cache = path.join(root, '.cache/ninja-pins-build');
const jar = path.join(process.env.FFDEC_HOME || path.join(root, '.cache/tools/ffdec-26.6.0/portable'), 'ffdec.jar');
const run = (program, args) => execFileSync(program, args, { cwd: root, windowsHide: true, stdio: 'inherit' });
const java = (name, args) => run('java', ['-Djava.awt.headless=true', '-cp', cache + path.delimiter + jar, name, ...args]);
const official = decodeMovie(fs.readFileSync(process.argv[2]));
if (hash(official) !== practice.decoded) throw new Error('Unsupported official NinjaPlugin for the initial pin patch');
const existingPatch = fs.readFileSync(path.join(root, 'src/flash/filtered-practice.swf'));
if (hash(existingPatch) !== practice.patched) throw new Error('Filtered practice patch failed verification');

// Only the changed ABC spans and our independently compiled helper ship with the app.
function changes(original, modified) {
  const edits = [];
  let a = 0, b = 0;
  const anchorSize = 32;
  while (a < original.length || b < modified.length) {
    if (a < original.length && b < modified.length && original[a] === modified[b]) { a++; b++; continue; }
    let nextA = original.length, nextB = modified.length;
    let distance = Infinity;
    for (let step = 0; step < Math.min(512, distance) && a + step + anchorSize <= original.length; step++) {
      const probe = original.subarray(a + step, a + step + anchorSize);
      const found = modified.indexOf(probe, b);
      if (found < 0 || step + found - b >= distance) continue;
      nextA = a + step;
      nextB = found;
      distance = step + found - b;
    }
    edits.push([a, nextA - a, modified.subarray(b, nextB).toString('base64')]);
    a = nextA;
    b = nextB;
  }
  return edits;
}

fs.mkdirSync(cache, { recursive: true });
run('javac', ['-cp', jar, '-d', cache, 'scripts/CompileVisibility.java', 'scripts/PatchNinjaPins.java']);
java('CompileVisibility', ['src/flash/EasyNinjaPins.as', 'src/flash/ninja-pins.abc']);
const profiles = {};
for (const [name, bytes] of [['official', official], ['practice', existingPatch]]) {
  const input = path.join(cache, name + '.swf'), output = path.join(cache, name + '-patched.swf');
  fs.writeFileSync(input, bytes);
  java('PatchNinjaPins', [input, output]);
  const before = readActivityCode(bytes), after = readActivityCode(fs.readFileSync(output));
  if (!before || !after || before.symbols !== after.symbols || before.code.length !== after.code.length)
    throw new Error('Unexpected symbol or tag changes');
  const patches = {};
  before.code.forEach(({ data }, index) => {
    const patched = after.code[index].data;
    if (!patched.equals(data)) patches[hash(data)] = { patched: hash(patched), edits: changes(data, patched) };
  });
  if (Object.keys(patches).length !== 1) throw new Error('Unexpected code changes');
  profiles[hash(bytes)] = patches;
}
fs.writeFileSync(path.join(root, 'src/flash/ninja-pins.json'), JSON.stringify(profiles, null, 2) + '\n');
