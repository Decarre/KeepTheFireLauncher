'use strict';
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { execFileSync } = require('child_process');
const { decodeMovie } = require('../src/main/assist-levels-swf');

const root = path.resolve(__dirname, '..');
const original = process.argv[2];
if (!original) throw new Error('Usage: node scripts/build-map-player-isolation.js <original PlayerPlugin.swf>');
const bytes = fs.readFileSync(original);
const decoded = decodeMovie(bytes);
const cache = path.join(root, '.cache/map-player-isolation-build');
const jar = path.join(process.env.FFDEC_HOME || path.join(root, '../.cache/hide-players-review/ffdec'), 'ffdec.jar');
const classpath = [cache, jar].join(path.delimiter);
const decodedPath = path.join(cache, 'player.swf');
const helper = path.join(cache, 'helper.abc');
const run = (command, args) => execFileSync(command, args, { cwd: root, windowsHide: true, stdio: 'inherit' });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

fs.mkdirSync(cache, { recursive: true });
fs.writeFileSync(decodedPath, decoded);
run('javac', ['-cp', jar, '-d', cache, 'scripts/CompileVisibility.java', 'scripts/PatchMapPlayerIsolation.java']);
const source = 'src/flash/EasyMapPlayerIsolation.as';
function compileVariant(input, filename) {
  const output = path.join(root, 'src/flash', filename);
  run('java', ['-Djava.awt.headless=true', '-cp', classpath, 'CompileVisibility', input, helper]);
  run('java', ['-Djava.awt.headless=true', '-cp', classpath, 'PatchMapPlayerIsolation', decodedPath, helper, output]);
  return hash(fs.readFileSync(output));
}
const visible = compileVariant(source, 'map-player-isolation.swf');
const initialState = 'private static var isolated:Boolean = false;';
const helperSource = fs.readFileSync(path.join(root, source), 'utf8');
if (!helperSource.includes(initialState)) throw new Error('Missing default player visibility initializer');
const hiddenSource = path.join(cache, 'EasyMapPlayerIsolation.as');
fs.writeFileSync(hiddenSource, helperSource.replace(initialState, 'private static var isolated:Boolean = true;'));
const hidden = compileVariant(hiddenSource, 'map-player-isolation-hidden.swf');
const manifest = { original: hash(bytes), decoded: hash(decoded), visible, hidden };
fs.writeFileSync(path.join(root, 'src/flash/map-player-isolation.json'), JSON.stringify(manifest, null, 2) + '\n');
