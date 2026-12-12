'use strict';
const path = require('path');
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const cache = path.join(root, '.cache'); const temp = path.join(cache, 'temp'); fs.mkdirSync(temp, { recursive: true });
// Compile into an isolated release directory: a running development game may have
// the resources/native DLL mapped, and must not be stopped or overwritten to build.
const nativeOutput = path.join(cache, 'native-release', require('../package.json').version);
execFileSync(process.execPath, [path.join(__dirname, 'build-native.js'), '--output', nativeOutput], { cwd: root, stdio: 'inherit', windowsHide: true });
const config = { ...require('../package.json').build };
config.extraResources = config.extraResources.map(item => item.to === 'native' ? { ...item, from: nativeOutput } : item);
const configFile = path.join(nativeOutput, 'builder-config.json'); fs.writeFileSync(configFile, JSON.stringify(config));
const env = { ...process.env, TEMP: temp, TMP: temp, NO_UPDATE_NOTIFIER: '1', ELECTRON_CACHE: path.join(cache, 'electron'), ELECTRON_BUILDER_CACHE: path.join(cache, 'builder') };
const child = spawn(process.execPath, [require.resolve('electron-builder/cli'), '--config=' + configFile, '--win', '--publish', 'never', '--config.electronDist=node_modules/electron/dist', ...process.argv.slice(2)], { cwd: root, env, stdio: 'inherit', windowsHide: true });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code === null ? 1 : code; });
