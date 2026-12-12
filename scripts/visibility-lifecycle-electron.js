'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('assert');
const path = require('path'), fs = require('fs');
const { initializePaths } = require('../src/main/paths');
const { FlashQuality } = require('../src/main/flash-quality');
const { PlayerVisibility } = require('../src/main/player-visibility');
initializePaths(app, path.resolve(__dirname, '../.cache/visibility-lifecycle'));
const report = { checks: [] }; let finished = false;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function finish(error) {
  if (finished) return; finished = true; clearTimeout(deadline);
  report.passed = !error; if (error) report.error = error.stack;
  fs.writeFileSync(path.resolve(__dirname, '../.cache/verification/visibility-lifecycle.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report)); console.log('EASY_VISIBILITY_RESULT:' + (error ? 'FAIL' : 'PASS')); app.exit(error ? 1 : 0);
}
const deadline = setTimeout(() => finish(new Error('Lifecycle timeout')), 30000);
process.on('uncaughtException', finish); process.on('unhandledRejection', finish);
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  for (const mode of ['tab', 'window', 'immediate']) {
    const controllers = [];
    const win = new BrowserWindow({ show: false, webPreferences: { webviewTag: true, contextIsolation: true, nodeIntegration: false } });
    win.webContents.on('did-attach-webview', (_event, guest) => {
      new FlashQuality(guest, 'low', () => {});
      const controller = new PlayerVisibility(guest, () => {}); controllers.push(controller);
      if (mode === 'immediate') win.destroy();
    });
    try { await win.loadURL('data:text/html,' + encodeURIComponent('<webview id="game" src="about:blank"></webview>')); }
    catch (error) { if (mode !== 'immediate') throw error; }
    for (let i = 0; i < 100 && !controllers.length; i++) await pause(20);
    assert.equal(controllers.length, 1);
    if (mode === 'tab') await win.webContents.executeJavaScript('document.getElementById("game").remove()');
    if (mode === 'window') win.close();
    for (let i = 0; i < 100 && !controllers[0].stopped; i++) await pause(20);
    assert(controllers[0].stopped); assert(controllers[0].resource.stopped);
    assert.equal(controllers[0].api.listenerCount('message'), 1); // Only the independent quality listener remains.
    if (!win.isDestroyed()) win.destroy();
    await pause(100); report.checks.push(mode + ': guest destroyed without uncaught exception');
  }
  finish();
}).catch(finish);
