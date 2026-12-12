'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('assert'), fs = require('fs'), path = require('path'), http = require('http');
const { initializePaths } = require('../src/main/paths');
const { Settings } = require('../src/main/settings');
const { configureRuntime } = require('../src/main/game-runtime');
const root = path.resolve(__dirname, '..');
const paths = initializePaths(app, path.join(root, '.cache/fairy-probe/runtime-' + (process.argv.includes('--flash32') ? '32' : '34')));
const settings = new Settings(paths.settings);
settings.set('flashChoice', process.argv.includes('--flash32') ? 'bundled' : 'system');
configureRuntime(app, settings, (...parts) => path.join(root, 'resources', ...parts));
const bytes = fs.readFileSync(path.join(root, '.cache/fairy-probe/fixture.swf'));
const server = http.createServer((req, res) => {
  if (req.url === '/fixture.swf') { res.setHeader('Content-Type', 'application/x-shockwave-flash'); res.end(bytes); }
  else res.end('<!doctype html><embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="400" height="300">');
});
let win, guest, counter = 0;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = expression => guest.executeJavaScript(expression);
const movie = expression => evaluate('document.getElementById("movie").' + expression);
const set = (key, value) => movie('fixtureSet(' + JSON.stringify(key) + ',' + value + ')');
const stats = async () => JSON.parse(await movie('fixtureStats()'));
async function call(kind, action, token = 'r' + ++counter) {
  const invoke = action => movie('easyFairyActivity(' + JSON.stringify(kind) + ',' + JSON.stringify(action) + ',' + JSON.stringify(token) + ')').then(JSON.parse);
  let value = await invoke(action);
  for (let i = 0; value.status === 'pending' && i < 40; i++) { await pause(50); value = await invoke('state'); }
  return value;
}
function finish(error) {
  if (error) console.error(error.stack);
  console.log('EASY_VISIBILITY_RESULT:' + (error ? 'FAIL' : 'PASS'));
  clearTimeout(deadline); server.close(); app.exit(error ? 1 : 0);
}
const deadline = setTimeout(() => finish(new Error('Fairy Flash probe timeout')), 35000);
app.whenReady().then(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  win = new BrowserWindow({ show: false, webPreferences: { webviewTag: true, nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('did-attach-webview', (_event, contents) => { guest = contents; });
  await win.loadURL('data:text/html,' + encodeURIComponent('<webview plugins src="http://127.0.0.1:' + server.address().port + '/"></webview>'));
  for (let i=0; !guest && i<50; i++) await pause(50);
  assert(guest, 'Guest attached');
  let loaded = false;
  for (let i = 0; i < 100; i++) {
    if (await evaluate('typeof document.getElementById("movie").easyFairyActivity === "function"')) { loaded = true; break; }
    await pause(50);
  }
  if (!loaded) console.log(await evaluate(`(() => {const m=document.getElementById('movie');return {boot:typeof m.fixtureBoot, error:typeof m.fixtureError==='function'?m.fixtureError():null, stats:typeof m.fixtureStats};})()`));
  assert(loaded, 'Flash bridge must load');
  for (const [kind, day, signup, opening] of [['arena', '2026-11-21', '15:31', '15:41'], ['battlefield', '2026-11-24', '19:31', '19:41']]) {
    await set('clock', Date.parse(day + 'T' + signup + ':00+08:00'));
    await set('phase', 1); await set('player', 0); await set('scene', 100); await set('busy', 0); await set('auto', 0);
    const before = await stats();
    let response = await call(kind, 'query');
    assert.equal(response.status, 'ok'); assert.equal(response.state.player, 0);
    const token = 'signup-' + kind;
    assert.equal((await call(kind, 'signup', token)).status, 'ok');
    assert.equal((await call(kind, 'signup', token)).status, 'ok');
    assert.equal((await stats()).signup, before.signup + 1, 'same token cannot sign up twice');
    response = await call(kind, 'query'); assert.equal(response.state.player, 1);
    assert.equal((await call(kind, 'auto')).status, 'ok');
    response = await call(kind, 'query'); assert.equal(response.state.auto, true);
    assert.equal((await call(kind, 'auto')).status, 'error', 'do not toggle an enabled switch');
    await set('clock', Date.parse(day + 'T' + opening + ':00+08:00')); await set('phase', 2); await set('cross', kind === 'arena' ? 1 : 0);
    response = await call(kind, 'query'); assert.equal(response.state.phase, 2);
    await set('busy', 1); assert.equal((await call(kind, 'enter')).status, 'blocked');
    await set('busy', 0); assert.equal((await call(kind, 'enter')).status, 'ok');
    assert.equal((await call(kind, 'query')).status, 'entered');
    const after = await stats(); assert.equal(after.enter, before.enter + 1); assert.equal(after.cross, kind === 'arena');
    await set('scene', 100); await set('phase', 1); await set('player', 0);
    assert.equal((await call(kind, 'signup')).status, 'closed', 'wall-clock cutoff independently prevents late signup');
  }
  console.log('Flash ' + settings.get('flashChoice') + ': both activities passed query/sign-up, idempotency, auto switch, busy gate, native/cross entrance, actual arrival and cutoff tests.');
  finish();
}).catch(finish);
