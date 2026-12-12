'use strict';
const path = require('path');
const { spawn } = require('child_process');
const root = path.resolve(__dirname, '..');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(require('electron'), [path.join(__dirname, 'flash-speed-probe-electron.js'), ...process.argv.slice(2)], {
  cwd: root, env, windowsHide: true, stdio: 'inherit'
});
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code === null ? 1 : code; });
