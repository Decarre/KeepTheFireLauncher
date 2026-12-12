'use strict';
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs'), path = require('path'), http = require('http'), assert = require('assert');
const { initializePaths } = require('../src/main/paths');
const { Settings } = require('../src/main/settings');
const { configureRuntime } = require('../src/main/game-runtime');
const { VideoCache } = require('../src/main/video-cache');
const { RequestRouter } = require('../src/main/request-router');
const { tag } = require('../src/main/visibility-swf');
const root = path.resolve(__dirname, '..'), flash32 = process.argv.includes('--flash32');
const paths = initializePaths(app, path.join(root, '.cache/video-integration-' + (flash32 ? '32' : '34')));
const settings = new Settings(paths.settings); settings.set('flashChoice', flash32 ? 'bundled' : 'system');
configureRuntime(app, settings, (...parts) => path.join(root, 'resources', ...parts));
let bits = '01111' + [0, 12800, 0, 7200].map(n => n.toString(2).padStart(15, '0')).join(''); bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
const rect = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
const body = Buffer.concat([rect, Buffer.from([0, 24, 1, 0]), tag(69, Buffer.from([8, 0, 0, 0])), tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('probe\0'), fs.readFileSync(path.join(root, 'tests/fixtures/video-probe.abc'))])), tag(76, Buffer.concat([Buffer.from([1, 0, 0, 0]), Buffer.from('VideoProbe\0')])), tag(1, Buffer.alloc(0)), tag(0, Buffer.alloc(0))]);
const header = Buffer.from([70, 87, 83, 17, 0, 0, 0, 0]); header.writeUInt32LE(body.length + 8, 4); const movie = Buffer.concat([header, body]);
const report = { flash: settings.get('flashChoice'), checks: [], log: [] };
const cache = new VideoCache({ directory: paths.media, resources: path.join(root, 'resources/videos'), log: m => report.log.push(m) });
const router = new RequestRouter(cache);
let win, guest, finished = false;
const server = http.createServer((req, res) => {
  if (req.url === '/probe.swf') { res.setHeader('Content-Type', 'application/x-shockwave-flash'); res.end(movie); }
  else { res.setHeader('Content-Type', 'text/html'); res.end('<embed id="probe" src="/probe.swf" type="application/x-shockwave-flash" width="640" height="360" allowscriptaccess="always">'); }
});
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) { for (let i = 0; i < 150; i++) { try { const value = await fn(); if (value) return value; } catch (_) {} await pause(100); } throw new Error('Timeout: ' + label); }
function finish(error) {
  if (finished) return; finished = true; clearTimeout(deadline);
  report.passed = !error; if (error) report.error = error.stack;
  fs.writeFileSync(path.join(root, '.cache/verification/video-' + settings.get('flashChoice') + '.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2)); console.log('EASY_VISIBILITY_RESULT:' + (error ? 'FAIL' : 'PASS'));
  if (win && !win.isDestroyed()) win.destroy(); server.close(); cache.stop(); app.exit(error ? 1 : 0);
}
const deadline = setTimeout(() => finish(new Error('Video test timeout')), 40000);
app.whenReady().then(async () => {
  await cache.start(); assert.equal(cache.entries.size, 50);
  const source = cache.manifest.find(i => i.file === '3kksswlq.flv').source;
  const a = session.fromPartition('video-test-a'), b = session.fromPartition('video-test-b'); router.attach(a); router.attach(b);
  const sharedUrl = cache.match(source); assert(sharedUrl); assert.equal(cache.entries.size, 50);
  report.checks.push('50 validated H.264 files in one shared data/media/ultimate directory; two sessions share routing');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  win = new BrowserWindow({ show: false, webPreferences: { webviewTag: true, contextIsolation: true, nodeIntegration: false } });
  win.webContents.on('did-attach-webview', (_event, wc) => { guest = wc; router.attach(wc.session); wc.setAudioMuted(true); });
  await win.loadURL('data:text/html,' + encodeURIComponent('<webview plugins src="http://127.0.0.1:' + server.address().port + '/"></webview>'));
  await until(() => guest, 'guest');
  await until(() => guest.executeJavaScript('typeof document.getElementById("probe").videoPlay === "function"'), 'Flash video callbacks');
  const routed = [];
  const match = cache.match.bind(cache);
  cache.match = url => { routed.push(url); return match(url); };
  // Keep the rejected test requests away from the CDN.
  guest.session.webRequest.onBeforeSendHeaders({ urls: ['https://res.huoying.qq.com/*'] }, (_details, callback) => callback({ cancel: true }));
  const otherAssets = ['assets/scene/map/10001/map.xml', 'assets/battle/video/preview.png', 'assets/music/town.mp3'];
  await guest.executeJavaScript('Promise.all(' + JSON.stringify(otherAssets.map(asset => 'https://res.huoying.qq.com/NarutoBeta999Build999/' + asset)) +
    '.map(url => fetch(url).catch(() => null))).then(() => true)');
  assert.deepEqual(routed, [], 'ordinary CDN resources should bypass the request listener');
  report.checks.push('map, image and sound requests bypass the main-process video filter');
  report.playback = [];
  for (const name of ['3kksswlq.flv', 'DatongmuYintuoluoSSQL.flv', 'PeienTD_dibaotianxing.flv']) {
    const url = cache.manifest.find(i => i.file === name).source + '?qa=filter';
    await guest.executeJavaScript('document.getElementById("probe").videoPlay(' + JSON.stringify(url) + ')');
    const state = await until(async () => {
      const observed = await guest.executeJavaScript('JSON.parse(document.getElementById("probe").videoState())');
      report.lastObserved = observed; return observed.time > 0.4 && observed.decoded > 0 ? observed : false;
    }, 'real H.264 decoded frames: ' + name);
    report.playback.push({ name, ...state });
  }
  assert(report.log.some(m => m.includes('命中 3kksswlq.flv')));
  assert.equal(new Set(routed.filter(url => url.endsWith('?qa=filter'))).size, 3);
  report.checks.push('real Flash NetStream plays original CDN URL via local redirect; decoded frames and advancing time observed');
  cache.enabled = false; assert.equal(cache.match(source), null); cache.enabled = true;
  assert.equal(cache.match(source.replace(/NarutoBeta[^/]+/, 'NarutoBeta999Build999')), null);
  report.checks.push('disable and unknown build bypass local route');
  finish();
}).catch(finish);
