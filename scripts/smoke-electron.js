'use strict';
// Run with Electron, not Node. Exercises the real isolated renderer and IPC without signing in.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.resolve(__dirname, '..');
const { RequestRouter } = require('../src/main/request-router');
const attachRouter = RequestRouter.prototype.attach;
RequestRouter.prototype.attach = function (target) { this.policy = () => ({ cancel: true }); return attachRouter.call(this, target); };
const output = path.join(root, '.cache/verification'); fs.mkdirSync(output, { recursive: true });
const errors = [];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, label) {
  for (let i = 0; i < 150; i++) { const value = await predicate(); if (value) return value; await pause(100); }
  throw new Error('Timeout: ' + label);
}
// Suppress network requests in the test, including newly created account sessions.
app.on('web-contents-created', (_event, wc) => {
  wc.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(message); });
});
require('../src/main/usage-notice').showNotice = async () => ({ remember: false });
require('../main');
const deadline = setTimeout(() => { fs.writeFileSync(path.join(output, 'smoke-error.txt'), 'Overall timeout'); app.exit(1); }, 45000);
app.whenReady().then(async () => {
  const launcher = await until(() => BrowserWindow.getAllWindows().find(w => /launcher\.html$/.test(w.webContents.getURL())), 'launcher');
  await until(() => launcher.webContents.executeJavaScript('document.getElementById("theme").options.length > 0'), 'launcher initialization');
  const paths = {};
  for (const key of ['appData', 'userData', 'cache', 'logs', 'temp', 'crashDumps']) { paths[key] = app.getPath(key); assert(paths[key].startsWith(path.join(root, 'data') + path.sep)); }
  for (const key of ['APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP']) assert(process.env[key].startsWith(path.join(root, 'data') + path.sep));
  assert.equal(await launcher.webContents.executeJavaScript('typeof require'), 'undefined');
  const state = await launcher.webContents.executeJavaScript('window.easyIPC.invoke("launcher-state")');
  assert.equal(state.dataPath, path.join(root, 'data'));
  fs.writeFileSync(path.join(output, 'launcher.png'), (await launcher.webContents.capturePage()).toPNG());
  await launcher.webContents.executeJavaScript('document.getElementById("launchGame").click()');
  const game = await until(() => BrowserWindow.getAllWindows().find(w => /game\.html$/.test(w.webContents.getURL())), 'game window');
  await until(() => game.webContents.executeJavaScript('document.querySelectorAll("webview").length === 1'), 'first game tab');
  assert.equal(await game.webContents.executeJavaScript('typeof require'), 'undefined');
  await game.webContents.executeJavaScript('addTab("Smoke second tab"); true');
  await until(() => game.webContents.executeJavaScript('document.querySelectorAll("webview").length === 2'), 'second tab');
  const partitions = await game.webContents.executeJavaScript('Array.from(document.querySelectorAll("webview"), x => x.getAttribute("partition"))');
  assert.equal(new Set(partitions).size, 2);
  const accountId = await game.webContents.executeJavaScript(`new Promise(resolve => { window.easyIPC.once('accounts-update', (_event, list) => resolve(list.find(a => a.qq === '12345678901').id)); window.easyIPC.send('add-account', {qq:'12345678901',password:'smoke-secret',windowName:'Smoke test'}); })`);
  assert(!fs.readFileSync(path.join(root, 'data/accounts.enc'), 'utf8').includes('smoke-secret'));
  await game.webContents.executeJavaScript(`new Promise(resolve => { window.easyIPC.once('accounts-update', (_event, list) => resolve(list.length)); window.easyIPC.send('remove-account', ${JSON.stringify(accountId)}); })`);
  await game.webContents.executeJavaScript('window.easyIPC.send("toggle-fullscreen")'); await pause(300);
  assert(game.isFullScreen());
  await game.webContents.executeJavaScript('window.easyIPC.send("toggle-fullscreen")'); await pause(300);
  fs.writeFileSync(path.join(output, 'game.png'), (await game.webContents.capturePage()).toPNG());
  game.close(); await pause(300);
  await launcher.webContents.executeJavaScript('window.easyIPC.invoke("clear-cache")');
  // Ignore expected blocked web requests; all host JavaScript failures remain fatal.
  const unexpected = errors.filter(message => !/ERR_BLOCKED_BY_CLIENT|ERR_ABORTED|Failed to load resource/.test(message));
  assert.deepEqual(unexpected, []);
  fs.writeFileSync(path.join(output, 'smoke.json'), JSON.stringify({ paths, partitions, errors: unexpected, passed: true }, null, 2));
  clearTimeout(deadline); app.quit();
}).catch(error => { clearTimeout(deadline); fs.writeFileSync(path.join(output, 'smoke-error.txt'), error.stack); app.exit(1); });
