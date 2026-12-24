'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('assert');
const fs = require('fs'), path = require('path'), http = require('http');
const { initializePaths } = require('../src/main/paths');
const { Settings } = require('../src/main/settings');
const { configureRuntime } = require('../src/main/game-runtime');
const { FlashQuality } = require('../src/main/flash-quality');
const { PlayerVisibility } = require('../src/main/player-visibility');
const { injectBridge } = require('../src/main/visibility-swf');
const { makeVisibilityMovie } = require('./visibility-fixture');
const root = path.resolve(__dirname, '..');
const paths = initializePaths(app, path.join(root, '.cache/visibility-integration' + (process.argv.includes('--flash32') ? '-32' : '-34')));
const settings = new Settings(paths.settings); settings.set('flashChoice', process.argv.includes('--flash32') ? 'bundled' : 'system');
settings.set('combatChangeDetails', true);
configureRuntime(app, settings, (...parts) => path.join(root, 'resources', ...parts));
const report = { flash: settings.get('flashChoice'), checks: [], log: [], patched: 0 };
const original = makeVisibilityMovie();
const serve = (req, res) => {
  if (req.url.startsWith('/entry.swf')) { res.setHeader('Content-Type', 'application/x-shockwave-flash'); res.end(original); }
  else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><embed id="movie" src="/entry.swf" type="application/x-shockwave-flash" width="400" height="300" allowscriptaccess="always">' + (req.url === '/' ? '<iframe src="http://127.0.0.1:' + frameServer.address().port + '/frame"></iframe>' : '')); }
};
const server = http.createServer(serve), frameServer = http.createServer(serve);
let win, guest, controller;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) {
  for (let i = 0; i < 120; i++) { const value = await fn(); if (value) return value; await pause(100); }
  throw new Error('Timeout: ' + label);
}
const evaluate = expression => guest.executeJavaScript(expression);
const state = () => evaluate('JSON.parse(document.getElementById("movie").fixtureRead())');
function finish(error) {
  if (error) { report.error = error.stack; process.exitCode = 1; }
  report.passed = !error;
  fs.mkdirSync(path.join(root, '.cache/verification'), { recursive: true });
  fs.writeFileSync(path.join(root, '.cache/verification/visibility-' + settings.get('flashChoice') + '.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log('EASY_VISIBILITY_RESULT:' + (error ? 'FAIL' : 'PASS'));
  clearTimeout(deadline); if (controller) controller.stop(); server.close(); frameServer.close(); app.exit(error ? 1 : 0);
}
const deadline = setTimeout(() => finish(new Error('Overall timeout')), 45000);
app.whenReady().then(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await new Promise(resolve => frameServer.listen(0, '127.0.0.1', resolve));
  win = new BrowserWindow({ show: false, webPreferences: { webviewTag: true, nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('did-attach-webview', (_event, wc) => {
    guest = wc;
    guest.capturePage = () => { throw new Error('Screenshots forbidden'); };
    guest.sendInputEvent = () => { throw new Error('Simulated input forbidden'); };
    new FlashQuality(guest, 'low', message => report.log.push(message));
    controller = new PlayerVisibility(guest, message => report.log.push(message), {
    hosts: ['127.0.0.1'], fragmentDetailsEnabled: () => false, skillTooltipScrollEnabled: () => false,
    combatChangeDetailsEnabled: () => settings.get('combatChangeDetails'),
    resource: { patterns: ['http://127.0.0.1:*/entry.swf*'], target: url => new URL(url).pathname === '/entry.swf', patch: movie => {
      assert(movie.equals(original)); report.patched++; return injectBridge(movie);
    } }
    });
  });
  await win.loadURL('data:text/html,' + encodeURIComponent('<webview plugins src="http://127.0.0.1:' + server.address().port + '/" style="width:800px;height:600px"></webview>'));
  await until(() => controller, 'webview attachment');
  await controller.resource.ready;
  await until(() => evaluate('typeof document.getElementById("movie").fixtureRead === "function" && typeof document.getElementById("movie").easyVisibilityReady === "function"'), 'real Flash callbacks after resource interception');
  assert.equal(await evaluate('document.getElementById("movie").easyVisibilityReady()'), 'EasyLauncher.visibility.1');
  assert.equal(await evaluate('JSON.parse(document.getElementById("movie").easyFairyActivity("invalid","query","load-test")).status'), 'error');
  assert.equal(await evaluate('JSON.parse(document.getElementById("movie").easyArena("state","casual","load-test")).status'), 'stopped');
  report.checks.push('published bridge resolves the separate fairy activity class without affecting existing callbacks');
  await controller.check(); assert.equal((await state()).sets, 0); assert.equal(controller.hasAuthenticatedPlayer(), false);
  report.checks.push('real AS3 callbacks loaded via intercepted plugin response; waits for self player');
  await until(async () => {
    for (const contextId of controller.contexts) {
      const result = await guest.debugger.sendCommand('Runtime.evaluate', { contextId, returnByValue: true, expression: 'location.port === "' + frameServer.address().port + '" && typeof document.getElementById("movie").fixtureEnter === "function" && (document.getElementById("movie").fixtureEnter(), true)' });
      if (result.result.value === true) return true;
    }
    return false;
  }, 'cross-origin iframe Flash');
  await until(async () => {
    await controller.check();
    for (const contextId of controller.contexts) {
      const result = await guest.debugger.sendCommand('Runtime.evaluate', { contextId, returnByValue: true, expression: 'location.port === "' + frameServer.address().port + '" && typeof document.getElementById("movie").fixtureRead === "function" && JSON.parse(document.getElementById("movie").easyVisibilityRead()).status === "ready"' });
      if (result.result.value === true) return true;
    }
    return false;
  }, 'cross-origin iframe ready state');
  report.checks.push('webview and cross-origin iframe run same bridge with Flash quality controller attached');
  await evaluate('document.getElementById("movie").fixtureEnter()');
  await until(async () => { await controller.check(); return controller.hasAuthenticatedPlayer(); }, 'player ready');
  assert.equal((await state()).visible, true);
  assert.equal((await state()).sets, 0);
  assert.equal(await evaluate('typeof document.getElementById("movie").easyVisibilitySet'), 'undefined');
  assert.equal(await evaluate('document.getElementById("movie").fixtureHudReady()'), 'ready');
  assert.equal(await evaluate('document.getElementById("movie").fixtureCombatChangeClick()'), 1);
  for (const contextId of controller.contexts) {
    await guest.debugger.sendCommand('Runtime.evaluate', { contextId, expression: 'document.getElementById("movie")?.fixtureHudReady?.()' });
  }
  await controller.check();
  assert.equal(controller.timer, null);
  report.checks.push('bridge initialization stops polling without modifying player visibility');
  assert.equal(await evaluate('document.getElementById("movie").fixtureCombatChangeClick()'), 1, 'recreated HUD keeps the original button and click handler');
  settings.set('combatChangeDetails', false);
  controller.updateDisplaySettings();
  await until(() => evaluate('document.getElementById("movie").easyVisibilityReady()').then(() => !controller.busy), 'combat details switch applied');
  assert.equal(await evaluate('document.getElementById("movie").fixtureCombatChangeClick()'), 1, 'disabled button no longer opens history');
  assert.equal(await evaluate('document.getElementById("movie").fixtureHudReady()'), 'ready');
  assert.equal(await evaluate('document.getElementById("movie").fixtureCombatChangeClick()'), 0, 'recreated HUD stays hidden while disabled');
  settings.set('combatChangeDetails', true);
  controller.updateDisplaySettings();
  await until(async () => !controller.busy, 'combat details switch restored');
  assert.equal(await evaluate('document.getElementById("movie").fixtureCombatChangeClick()'), 1, 'switch reopens access without a reload');
  report.checks.push('combat change details default on and apply live across HUD recreation');
  await evaluate('document.getElementById("movie").fixtureManual(false)');
  await controller.check();
  assert.equal((await state()).visible, false);
  assert.equal((await state()).sets, 0);
  report.checks.push('manual player visibility remains intact');
  guest.reload(); await pause(500);
  await until(() => evaluate('typeof document.getElementById("movie").fixtureRead === "function"'), 'reload callbacks');
  await evaluate('document.getElementById("movie").fixtureEnter()');
  await until(async () => { await controller.check(); return controller.hasAuthenticatedPlayer(); }, 'reload readiness');
  report.checks.push('navigation reload installs bridge again');
  const { OnlineGifts } = require('../src/main/online-gifts');
  const giftsLog = [];
  const giftsController = new OnlineGifts(guest.debugger, () => [...controller.readyContexts], text => giftsLog.push(text));
  giftsController.start();
  try {
    await until(() => giftsLog.some(text => text.includes('停止检查')), 'automatic online gifts');
    assert.equal(await evaluate('document.getElementById("movie").fixtureGiftClaims()'), '0,2');
    assert.equal(await evaluate('document.getElementById("movie").fixtureGiftHall()'), false, 'hall dismissed for both immediate and delayed award popups');
    assert.equal(giftsController.timer, null);
  } finally { giftsController.stop(); }
  await pause(4050); // Allow the previous claim's popup watch to expire.
  assert.equal(await evaluate('document.getElementById("movie").fixtureGiftHall(true)'), true);
  await evaluate('document.getElementById("movie").easyOnlineGift("claim",0,"manual-hall")');
  await until(async () => (await evaluate('JSON.parse(document.getElementById("movie").easyOnlineGift("state",0,"manual-hall")).status')) === 'ok', 'claim with manually opened hall');
  assert.equal(await evaluate('document.getElementById("movie").fixtureGiftHall()'), true);
  report.checks.push('online gifts use asynchronous Flash command replies, skip claimed tier, confirm remaining claims and stop');
  const potionRoot = fs.mkdtempSync(path.join(paths.root, 'potion-probe-'));
  const writePotionLog = require('../src/main/potion-gain-log').createPotionGainLog(potionRoot, assert.fail);
  const potionFile = path.join(potionRoot, '体力药水日志', '12345678-884区.log');
  guest.debugger.on('message', (_event, method, params) => {
    if (method === 'Runtime.bindingCalled' && params.name === 'easyLauncherPotionGain') {
      const value = JSON.parse(params.payload);
      writePotionLog(JSON.stringify({ ...value, url: 'https://game.huoying.qq.com/main.html?zone_id=884' }));
    }
  });
  await guest.debugger.sendCommand('Runtime.addBinding', { name: 'easyLauncherPotionGain' });
  await evaluate('window.easyReportPotionGains = (qq, gains) => window.easyLauncherPotionGain(JSON.stringify({ qq, gains })); true');
  assert.equal(await evaluate('document.getElementById("movie").easyWatchPotionGains()'), true);
  assert(!fs.existsSync(potionFile));
  await evaluate(`const movie = document.getElementById("movie");
    movie.fixturePotionCount(6); movie.fixturePotionCount(6); movie.fixturePotionCount(5);
    movie.easyStopPotionGains(); movie.fixturePotionCount(7);`);
  await until(() => fs.existsSync(potionFile) && fs.readFileSync(potionFile, 'utf8').includes('\t+2\n'), 'potion gain log');
  await pause(150);
  assert.match(fs.readFileSync(potionFile,'utf8'), /^[^\n]+\t体力药水\t\+2\n$/);
  report.checks.push('real Flash inventory update records +2, with no repeats, decreases or disabled writes');
  await evaluate(`window.samples=[]; window.easyReportGameFeature=(kind,v,raw)=>{if(kind==='fps')window.samples.push([v,raw])};true;`);
  for(const on of [true,true])assert.equal(await evaluate('document.getElementById("movie").easyWatchFps('+on+')'),true);
  await until(()=>evaluate('window.samples.length>=2'),'frame samples');
  const batch=await evaluate('window.samples.slice(0,2)');
  assert.equal(batch[1][1].split(',').length,batch[1][0]-batch[0][0]);
  assert(batch[1][1].split(',').every(d=>Number.isFinite(Number(d))&&Number(d)>=0));
  assert.equal(await evaluate('document.getElementById("movie").easyWatchFps(false)'),true);
  report.checks.push('real Flash ENTER_FRAME timings batched once, repeated watch and stop');
  report.bridgeReadAverageMs=await evaluate('(() => {const movie=document.getElementById("movie"),start=performance.now();for(let i=0;i<100;i++)movie.easyVisibilityRead();return (performance.now()-start)/100;})()');
  finish();
}).catch(finish);

