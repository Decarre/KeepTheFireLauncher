'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('assert');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.resolve(__dirname, '..');
const { initializePaths } = require('../src/main/paths');
const { Settings } = require('../src/main/settings');
const { configureRuntime } = require('../src/main/game-runtime');
const { makeClockMovie } = require('./flash-fixture');
const { RequestRouter } = require('../src/main/request-router');
const attachRouter = RequestRouter.prototype.attach;
RequestRouter.prototype.attach = function (target) {
  // Local fixture requests must keep their own paths and cross-origin frames.
  this.policy = details => /^https:\/\//.test(details.url) ? { redirectURL: `http://127.0.0.1:${server.address().port}/` } : {};
  return attachRouter.call(this, target);
};
const paths = initializePaths(app, path.join(root, '.cache/quality-integration-'+process.pid));
let settings = new Settings(paths.settings);
settings.set('flashQuality', 'low');
if (process.argv.includes('--flash32')) settings.set('flashChoice', 'bundled');
else settings.set('flashChoice', 'system');
// Read from disk again: the integration must exercise persisted settings, not just an in-memory value.
settings = new Settings(paths.settings);
const resource = (...parts) => path.join(root, 'resources', ...parts);
configureRuntime(app, settings, resource);
const report = { flash: settings.get('flashChoice'), checks: [] };
let server, frameServer, guest, game;
const contexts = new Set();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) {
  for (let i = 0; i < 150; i++) { try { const result = await fn(); if (result) return result; } catch (_) {} await pause(100); }
  throw new Error('Timeout: ' + label);
}
const movie = makeClockMovie();
const handler = (req, res) => {
  if (req.url === '/clock.swf') { res.setHeader('Content-Type', 'application/x-shockwave-flash'); res.end(movie); return; }
  res.setHeader('Content-Type', 'text/html');
  if (req.url === '/frame') {
    res.end('<!doctype html><html><body><script>document.write(\'<embed id="framed" src="/clock.swf" type="application/x-shockwave-flash" quality="high" width="100" height="100" allowscriptaccess="always">\');</script></body></html>');
  } else {
    res.end('<!doctype html><html><body><embed id="static" src="/clock.swf" type="application/x-shockwave-flash" quality="high" width="100" height="100" allowscriptaccess="always">' +
      '<object id="param" type="application/x-shockwave-flash" data="/clock.swf" width="100" height="100"><param value="high" name="quality"><param name="allowScriptAccess" value="always"></object><div id="dynamic"></div><script>document.getElementById("dynamic").innerHTML=\'<embed id="missing" src="/clock.swf" type="application/x-shockwave-flash" width="100" height="100" allowscriptaccess="always">\';' +
      'const embed=document.createElement("embed");embed.id="dom";embed.setAttribute("src","/clock.swf");embed.setAttribute("type","application/x-shockwave-flash");embed.setAttribute("quality","high");embed.setAttribute("allowscriptaccess","always");document.body.appendChild(embed);</script>' +
      `<iframe src="http://127.0.0.1:${frameServer.address().port}/frame"></iframe></body></html>`);
  }
};
server = http.createServer(handler); frameServer = http.createServer(handler);
server.listen(0, '127.0.0.1'); frameServer.listen(0, '127.0.0.1');
app.on('web-contents-created', (_event, wc) => {
  if (wc.getType() !== 'webview') return;
  guest = wc;
  wc.debugger.on('message', (_event, method, params) => {
    if (method === 'Runtime.executionContextCreated' && params.context.auxData && params.context.auxData.isDefault) contexts.add(params.context.id);
    if (method === 'Runtime.executionContextDestroyed') contexts.delete(params.executionContextId);
    if (method === 'Runtime.executionContextsCleared') contexts.clear();
  });
});
require('../src/main/application').start({ app, paths, settings, resource });
const output = path.join(root, '.cache/verification/flash-quality-' + settings.get('flashChoice') + '.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
async function readAll() {
  const all = [];
  for (const contextId of contexts) {
    const result = await guest.debugger.sendCommand('Runtime.evaluate', { contextId, returnByValue: true,
      expression: 'Array.from(document.querySelectorAll("embed,object"), e => ({id:e.id,wmode:e.getAttribute("wmode"),param:e.tagName==="OBJECT"&&!!e.querySelector("param[name=wmode][value=direct]"),attribute:e.getAttribute("quality"),actual:typeof e.GetVariable === "function" ? e.GetVariable("reportedQuality") : null,clock:typeof e.GetVariable === "function" ? e.GetVariable("clock") : null,api:typeof e.GetVariable}))' });
    all.push(...(result.result.value || []));
  }
  return all;
}
async function expectQuality(quality, label) {
  const values = await until(async () => {
    const values = await readAll();
    return values.length === 5 && values.every(v => String(v.actual).toLowerCase() === quality) ? values : false;
  }, label);
  report.checks.push({ label, quality, values });
  if(process.argv.includes('--flash-direct'))assert(values.every(value=>value.wmode==='direct' && (value.id!=='param'||value.param)));
}
const deadline = setTimeout(() => { report.error = 'Overall timeout'; fs.writeFileSync(output, JSON.stringify(report, null, 2)); app.exit(1); }, 60000);
app.whenReady().then(async () => {
  const launcher = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('launcher.html')), 'launcher');
  await until(() => launcher.webContents.executeJavaScript('!!window.easyIPC'), 'bridge');
  assert.equal(await launcher.webContents.executeJavaScript('document.getElementById("h264Cache").checked'), true);
  await launcher.webContents.executeJavaScript('window.easyIPC.invoke("set-setting", "h264Cache", false)');
  await launcher.webContents.executeJavaScript('window.easyIPC.invoke("clear-video-cache")');
  await launcher.webContents.executeJavaScript('window.easyIPC.invoke("set-setting", "h264Cache", true)');
  report.videoSettings = 'production IPC toggle / clear / enable passed';
  await launcher.webContents.executeJavaScript('document.getElementById("launchGame").click()');
  game = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('game.html')), 'game');
  await until(() => game.webContents.executeJavaScript('!document.getElementById("empty-game-add").disabled'), 'empty ready');
  await game.webContents.executeJavaScript('document.getElementById("empty-game-add").click()');
  await until(() => guest, 'guest');
  await expectQuality('low', 'saved low at startup, static/dynamic/DOM/cross-origin iframe');
  await until(async () => {
    for (const contextId of contexts) {
      const response = await guest.debugger.sendCommand('Runtime.evaluate', { contextId, returnByValue: true,
        expression: 'Element.prototype.setAttribute.toString().includes("[native code]")' });
      if (response.result.value !== true) return false;
    }
    return true;
  }, 'initial quality hooks released');
  for (const contextId of contexts) {
    await guest.debugger.sendCommand('Runtime.evaluate', { contextId, expression: `
      for (const movie of document.querySelectorAll('embed,object')) movie.SetVariable('_quality','HIGH');
      document.body.appendChild(document.createElement('div'));
      (${require('../src/preload/flash-quality').installFlashQuality.toString()})('low');` });
  }
  await pause(1500);
  await expectQuality('high', 'manual runtime quality survives DOM updates and duplicate preload installation');
  for (const quality of ['medium', 'high', 'low']) {
    await launcher.webContents.executeJavaScript(`window.easyIPC.invoke('set-setting','flashQuality','${quality}')`);
    await expectQuality(quality, 'live setting ' + quality);
  }
  guest.reload(); await pause(1000);
  await expectQuality('low', 'low after reload');
  report.passed = true; clearTimeout(deadline); fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({flash:report.flash,checks:report.checks.map(c=>({label:c.label,actual:c.values.map(v=>v.actual)})),passed:report.passed}, null, 2)); server.close(); frameServer.close(); app.quit();
}).catch(async error => {
  report.error = error.stack;
  try { report.observed = await readAll(); report.metrics = app.getAppMetrics().map(m => ({type:m.type,pid:m.pid})); } catch (_) {}
  clearTimeout(deadline); fs.writeFileSync(output, JSON.stringify(report, null, 2)); console.error(report); server.close(); frameServer.close(); app.exit(1);
});
