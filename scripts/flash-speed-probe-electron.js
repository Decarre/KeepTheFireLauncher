'use strict';
// Integration test of the actual Flash clock, not JavaScript performance.now(). No game account or remote site.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.resolve(__dirname, '..');
const { initializePaths } = require('../src/main/paths');
const { configureRuntime } = require('../src/main/game-runtime');
const { SpeedControl } = require('../src/main/speed');
const token = 'ELTAB_' + require('crypto').randomBytes(16).toString('hex');
const choice = process.argv.includes('--flash32') ? 'bundled' : 'system';
const baseline = process.argv.includes('--sandbox-baseline');
const directory = path.join(root, '.cache/flash-integration', choice + (baseline ? '-sandbox' : ''));
const paths = initializePaths(app, directory);
// Electron 11 has no removeSwitch(). The negative control filters just this one switch at configuration time.
const runtimeApp = baseline ? {
  commandLine: { appendSwitch(name, ...args) { if (name !== 'no-sandbox') app.commandLine.appendSwitch(name, ...args); } },
  disableHardwareAcceleration() { app.disableHardwareAcceleration(); },
  set userAgentFallback(value) { app.userAgentFallback = value; }
} : app;
configureRuntime(runtimeApp, { get: key => ({ flashChoice: choice, forceGpu: true })[key] }, (...parts) => path.join(root, 'resources', ...parts));
const report = { flash: choice === 'bundled' ? '32' : '34', sandboxBaseline: baseline, securitySettingsChanged: false, stages: [], log: [] };
const output = path.join(root, '.cache/verification', `flash-speed-${report.flash}${baseline ? '-sandbox-baseline' : ''}.json`);
fs.mkdirSync(path.dirname(output), { recursive: true });

// A two-frame AVM1 movie continuously publishes Flash's native getTimer() into the clock variable.
const { makeClockMovie } = require('./flash-fixture');

let server, win, guest, speed;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) {
  for (let i = 0; i < 150; i++) { try { if (await fn()) return; } catch (_) {} await pause(100); }
  throw new Error('Timeout: ' + label);
}
async function measure(rate) {
  const expression = '[Number(document.getElementById("flash").GetVariable("clock")),performance.now()]';
  const a = await guest.executeJavaScript(expression);
  const wall = process.hrtime(); await pause(1000);
  const b = await guest.executeJavaScript(expression);
  const elapsed = process.hrtime(wall); const ms = elapsed[0] * 1000 + elapsed[1] / 1e6;
  return { requestedRate: rate, flashMilliseconds: b[0] - a[0], wallMilliseconds: ms, ratio: (b[0] - a[0]) / ms, rendererRatio: (b[1]-a[1])/ms };
}
async function finish(code) {
  if (speed) { try { await speed.set(1); } catch (_) {} speed.stop(); }
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ flash: report.flash, sandboxBaseline: baseline, stages: report.stages, passed: report.passed, error: report.error }, null, 2));
  if (server) server.close(); app.exit(code);
}
const deadline = setTimeout(() => { report.error = 'Overall timeout'; finish(1); }, 45000);
app.whenReady().then(async () => {
  const movie = makeClockMovie();
  server = http.createServer((req, res) => {
    if (req.url === '/clock.swf') { res.setHeader('Content-Type', 'application/x-shockwave-flash'); res.end(movie); }
    else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><body><embed id="flash" src="/clock.swf" type="application/x-shockwave-flash" width="500" height="300" allowscriptaccess="always"></body></html>'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const host = path.join(directory, 'host.html');
  fs.writeFileSync(host, '<!doctype html><html><body><webview id="guest" plugins style="width:600px;height:400px"></webview></body></html>');
  win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, webviewTag: true } });
  win.webContents.on('will-attach-webview', (_event, prefs) => {
    prefs.nodeIntegration = false; prefs.sandbox = false; prefs.contextIsolation = false;
    prefs.preload = path.join(root,'src/preload/flash-quality.js');
    prefs.additionalArguments = ['--easylauncher-flash-quality=low','--easylauncher-speed-token='+token];
  });
  win.webContents.on('did-attach-webview', (_event, contents) => { guest = contents; });
  await win.loadFile(host);
  await win.webContents.executeJavaScript(`document.getElementById('guest').src='http://127.0.0.1:${server.address().port}/'; true`);
  await until(() => guest, 'guest attach');
  await until(() => guest.executeJavaScript('document.getElementById("flash") && typeof document.getElementById("flash").GetVariable === "function" && Number(document.getElementById("flash").GetVariable("clock")) > 0'), 'Flash clock');
  report.metrics = app.getAppMetrics().map(m => ({ pid: m.pid, type: m.type, sandboxed: m.sandboxed }));
  const binaries = process.env.EASYLAUNCHER_TEST_NATIVE_DIR || path.join(root, 'resources/native');
  speed = new SpeedControl(app, (_directory, file) => path.join(binaries, file), paths.temp, text => report.log.push(text));
  report.identify = [];
  report.markerDom = await guest.executeJavaScript('(() => {const el=document.getElementById("flash");el.SetVariable("__easyLauncherTab",'+JSON.stringify(token)+');return el.GetVariable("__easyLauncherTab");})()');
  for (const pid of speed.targets()) {
    const {stdout} = await require('util').promisify(require('child_process').execFile)(speed.executable,['identify',String(pid),String(process.pid),token],{windowsHide:true});
    report.identify.push(JSON.parse(stdout));
  }
  if (!report.identify.some(item=>item.found)) throw new Error('Flash tab marker was not found');
  speed.track(guest);
  for (const rate of [1, 0.5, 2, 10, 20, 1]) { await speed.set(rate); await pause(200); report.stages.push(await measure(rate)); }
  report.injectedPids = [...speed.injected];
  report.rendererPid = guest.getOSProcessId();
  report.passed = !speed.injected.has(report.rendererPid) && report.stages.every(stage =>
    Math.abs(stage.ratio - stage.requestedRate) < stage.requestedRate * 0.2 && Math.abs(stage.rendererRatio-1)<0.15);
  clearTimeout(deadline); await finish(report.passed ? 0 : 1);
}).catch(async error => { report.error = error.stack; clearTimeout(deadline); await finish(1); });
