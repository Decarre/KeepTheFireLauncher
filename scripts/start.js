'use strict';
const path = require('path');
const { spawn } = require('child_process');
const { prepareDevelopment } = require('./dev-data');
const root = path.resolve(__dirname, '..');
try {
  const keep = process.argv.includes('--keep-data');
  const session = prepareDevelopment(root, keep);
  const temp = path.join(session.data, 'temp');
  console.log((keep ? '复用' : '已重置') + '开发测试数据：' + session.data + '\n正式 data 和 dist 中的账号不受影响。');
  const env = { ...process.env, EASYLAUNCHER_DEV_SESSION: '1', TEMP: temp, TMP: temp }; delete env.ELECTRON_RUN_AS_NODE;
  const args = process.argv.slice(2).filter(value => value !== '--keep-data');
  const child = spawn(require('electron'), [root, ...args], { cwd: root, env, stdio: 'inherit', windowsHide: true });
  child.once('spawn', () => session.recordChild(child.pid));
  child.on('error', error => { session.release(); console.error(error.message); process.exitCode = 1; });
  child.on('exit', code => { session.release(); process.exitCode = code === null ? 1 : code; });
} catch (error) { console.error(error.message); process.exitCode = 1; }
