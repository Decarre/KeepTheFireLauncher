'use strict';
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { execFileSync } = require('child_process');
const { decodeMovie } = require('../src/main/assist-levels-swf');

const root = path.resolve(__dirname, '..');
if (!process.argv[2]) throw new Error('Usage: node scripts/build-filtered-practice.js <original NinjaPlugin.swf>');
const original = fs.readFileSync(process.argv[2]);
const decoded = decodeMovie(original);
const cache = path.join(root, '.cache/filtered-practice-build');
const jar = path.join(process.env.FFDEC_HOME || path.join(root, '../.cache/hide-players-review/ffdec'), 'ffdec.jar');
const input = path.join(cache, 'decoded.swf');
const helper = path.join(cache, 'helper.abc');
const output = path.join(root, 'src/flash/filtered-practice.swf');
const javaArgs = ['-Djava.awt.headless=true', '-cp', [cache, jar].join(path.delimiter)];
const run = (command, args) => execFileSync(command, args, { cwd: root, windowsHide: true, stdio: 'inherit' });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

fs.mkdirSync(cache, { recursive: true });
fs.writeFileSync(input, decoded);
run('javac', ['-cp', jar, '-d', cache, 'scripts/CompileVisibility.java', 'scripts/PatchFilteredPractice.java']);
run('java', [...javaArgs, 'CompileVisibility', 'src/flash/EasyFilteredPractice.as', helper]);
run('java', [...javaArgs, 'PatchFilteredPractice', input, helper, output]);
const manifest = { original: hash(original), decoded: hash(decoded), patched: hash(fs.readFileSync(output)) };
fs.writeFileSync(path.join(root, 'src/flash/filtered-practice.json'), JSON.stringify(manifest, null, 2) + '\n');
