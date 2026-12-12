'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const assert = require('assert');
const root = path.resolve(__dirname, '..');
const project = require('../package.json');
const exe = path.resolve(process.argv[2] || path.join(root, 'dist/win-unpacked', project.build.productName + '.exe'));
const output = path.join(root, '.cache/verification'); fs.mkdirSync(output, { recursive: true });
const port = 19427;
const checkViewport = process.argv.includes('--viewport');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const args = ['--remote-debugging-port=' + port, '--remote-debugging-address=127.0.0.1'];
if (checkViewport) args.push('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
const child = spawn(exe, args, { cwd: output, env, stdio: 'pipe', windowsHide: true });
let socket, gameSocket, fixtureServer, exit = false; child.on('exit', () => { exit = true; });
child.on('error', error => { console.error(error); process.exitCode = 1; });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function connect() {
  let noticeAccepted = false;
  for (let i = 0; i < 150; i++) {
    if (exit) throw new Error('Packaged app exited before the launcher loaded');
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const tab = tabs.find(t => t.url.endsWith('launcher.html'));
      if (tab) return tab.webSocketDebuggerUrl;
      const notice = tabs.find(t => t.url.includes('/usage-notice.html?'));
      if (notice && !noticeAccepted) {
        const noticeSocket = new WebSocket(notice.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          noticeSocket.addEventListener('open', resolve);
          noticeSocket.addEventListener('error', reject);
        });
        await new Promise(resolve => {
          noticeSocket.addEventListener('message', event => {
            const reply = JSON.parse(event.data);
            if (reply.id !== 1) return;
            noticeAccepted = reply.result?.result?.value === true;
            resolve();
          });
          noticeSocket.addEventListener('close', resolve);
          noticeSocket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
            expression: '!!window.usageNotice && !!document.getElementById("accept") && (document.getElementById("accept").click(), true)',
            returnByValue: true
          } }));
        });
        noticeSocket.close();
      }
    } catch (_) {}
    await pause(100);
  }
  throw new Error('Timed out waiting for packaged launcher');
}
async function main() {
  socket = new WebSocket(await connect());
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve); socket.addEventListener('error', reject); });
  let serial = 0; const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data); const handler = pending.get(message.id);
    if (handler) { pending.delete(message.id); message.error ? handler.reject(new Error(message.error.message)) : handler.resolve(message.result); }
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  let state;
  for (let i = 0; i < 100; i++) {
    try { state = await evaluate('window.easyIPC.invoke("launcher-state")'); if (state) break; } catch (_) {}
    await pause(100);
  }
  assert(state); assert.equal(state.dataPath, path.join(path.dirname(exe), 'data'));
  assert.equal(state.version,require('../package.json').version);
  for(let i=0;i<100&&await evaluate('document.getElementById("appVersion").textContent')!=='v'+state.version;i++)await pause(100);
  assert.equal(await evaluate('document.getElementById("appVersion").textContent'),'v'+state.version);
  assert.equal(state.development,false);
  assert.equal(await evaluate('typeof require'), 'undefined');
  assert(fs.existsSync(path.join(state.dataPath, 'profile')));
  const qualityChecks = [], speedChecks = [], viewportChecks = [];
  if (process.argv.includes('--quality') || process.argv.includes('--speed-mode') || checkViewport) {
    const movie = require('./flash-fixture').makeClockMovie();
    const tag=require('../src/main/visibility-swf').tag;
    const attrs=Buffer.alloc(4);attrs.writeUInt32LE(8);
    const body=Buffer.concat([Buffer.from([0x08,0,0,24,1,0]),tag(69,attrs),tag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('SpeedProbe\0'),fs.readFileSync(path.join(root,'tests/fixtures/speed-probe.abc'))])),tag(1,Buffer.alloc(0)),tag(0,Buffer.alloc(0))]);
    const header=Buffer.from([70,87,83,17,0,0,0,0]);header.writeUInt32LE(body.length+8,4);const speedMovie=Buffer.concat([header,body]);
    fixtureServer = require('http').createServer((req, res) => {
      if (req.url === '/movie.swf') { res.setHeader('Content-Type', 'application/x-shockwave-flash'); res.end(movie); }
      else if(req.url==='/speed.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(speedMovie);}
      else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><body><embed id="flash" type="application/x-shockwave-flash" src="'+(req.url==='/speed'?'/speed.swf':'/movie.swf')+'" quality="high" allowscriptaccess="always" width="400" height="300"></body></html>'); }
    });
    await new Promise(resolve => fixtureServer.listen(0, '127.0.0.1', resolve));
    await evaluate('window.easyIPC.invoke("set-setting","flashQuality","low")');
    await evaluate('document.getElementById("launchGame").click()');
    let gameTarget;
    for (let i = 0; i < 100; i++) {
      gameTarget = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.url.endsWith('game.html'));
      if (gameTarget) break; await pause(100);
    }
    assert(gameTarget);
    gameSocket = new WebSocket(gameTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { gameSocket.addEventListener('open', resolve); gameSocket.addEventListener('error', reject); });
    let gameSerial = 0; const gamePending = new Map();
    gameSocket.addEventListener('message', event => {
      const message = JSON.parse(event.data), handler = gamePending.get(message.id);
      if (handler) { gamePending.delete(message.id); handler(message); }
    });
    const gameEvaluate = expression => new Promise((resolve, reject) => {
      const id = ++gameSerial;
      gamePending.set(id, message => {
        if (message.error || message.result.exceptionDetails) reject(new Error(JSON.stringify(message)));
        else resolve(message.result.result.value);
      });
      gameSocket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    for(let i=0;i<100&&!await gameEvaluate('!!document.getElementById("empty-game-add")&&!document.getElementById("empty-game-add").disabled');i++)await pause(100);
    assert.equal(await gameEvaluate('document.querySelectorAll("webview").length'),0);
    assert.equal(await gameEvaluate('accounts.length'),0);
    await gameEvaluate(`currentGame.url='http://127.0.0.1:${fixtureServer.address().port}/';document.getElementById('empty-game-add').click()`);
    for (let i = 0; i < 100 && !await gameEvaluate('!!document.querySelector("webview")'); i++) await pause(100);
    await gameEvaluate(`document.querySelector('webview').loadURL('http://127.0.0.1:${fixtureServer.address().port}/')`);
    for (const quality of ['low', 'medium', 'high', 'low']) {
      await evaluate(`window.easyIPC.invoke('set-setting','flashQuality','${quality}')`);
      let actual;
      for (let i = 0; i < 100; i++) {
        try { actual = await gameEvaluate('document.querySelector("webview").executeJavaScript(\'document.getElementById("flash").GetVariable("reportedQuality")\')'); } catch (_) {}
        if (actual === quality.toUpperCase()) break; await pause(100);
      }
      assert.equal(actual, quality.toUpperCase()); qualityChecks.push({ requested: quality, actual });
    }
    await evaluate(`window.easyIPC.invoke('set-setting','flashQuality',${JSON.stringify(state.settings.flashQuality)})`);
    if (checkViewport) {
      const setSetting = (key, value) => evaluate('window.easyIPC.invoke("set-setting",' + JSON.stringify(key) + ',' + JSON.stringify(value) + ')');
      const guestDensity = 'document.querySelector("webview").executeJavaScript("devicePixelRatio")';
      const nativeDensity = await gameEvaluate(guestDensity);
      assert(Number.isFinite(nativeDensity) && nativeDensity > 0);
      const waitForViewport = async (expression, matches, label) => {
        for (let i = 0; i < 50; i++) {
          const actual = await gameEvaluate(expression);
          if (matches(actual)) return actual;
          await pause(100);
        }
        assert.fail('Viewport did not settle: ' + label);
      };
      try {
        for (const [setting, expected] of [[0.75, 0.75], ['auto', nativeDensity]]) {
          await setSetting('gameRenderDensity', setting);
          const actual = await waitForViewport(guestDensity, value => Number.isFinite(value) && Math.abs(value - expected) < 0.01, 'density ' + setting);
          viewportChecks.push({ density: setting, actual });
        }
        for (const width of [1600, 1920, 'auto']) {
          await setSetting('renderWidth', width);
          const limit = width === 'auto' ? null : width;
          const actual = await waitForViewport('window.__easyLauncherViewport', value => value?.limit === limit && value.status === 'matched', 'resolution ' + width);
          viewportChecks.push({ renderWidth: width, actual });
        }
      } finally {
        await setSetting('renderWidth', state.settings.renderWidth);
        await setSetting('gameRenderDensity', state.settings.gameRenderDensity);
      }
    }
    if(process.argv.includes('--speed-mode')){
      assert.equal(state.settings.speedMode,'tab');
      const speedUrl='http://127.0.0.1:'+fixtureServer.address().port+'/speed';
      await gameEvaluate(`currentGame.url=${JSON.stringify(speedUrl)};document.querySelector('webview').loadURL(currentGame.url)`);
      const clocksExpression=`Promise.all(Array.from(document.querySelectorAll('webview'),view=>view.executeJavaScript('document.getElementById("flash").speedProbeClock()')))`;
      async function readyClocks(count){for(let i=0;i<100;i++){try{const values=await gameEvaluate(clocksExpression);if(values.length===count && values.every(v=>typeof v==='number'))return;}catch(_){}await pause(100);}throw new Error('Packaged AS3 clocks unavailable');}
      await readyClocks(1);
      for (let i = 1; i <= 2; i++) {
        await gameEvaluate("document.getElementById('tab-add-h').click()");
        const view = 'document.querySelectorAll("webview")[' + i + ']';
        for (let attempt = 0; attempt < 100; attempt++) {
          const attached = await gameEvaluate('(() => { try { return Boolean(' + view + '?.getWebContentsId()); } catch (_) { return false; } })()');
          if (attached) break;
          await pause(100);
        }
        // The application selects its normal entry for new tabs. Route each test tab to the fixture.
        await gameEvaluate(view + '.loadURL(' + JSON.stringify(speedUrl) + ')');
        await readyClocks(i + 1);
      }
      async function menu(rate){await gameEvaluate(`document.getElementById('speed-select').click();document.querySelector('#speedMenu [data-rate="${rate}"]').click()`);await displayed(rate);}
      async function displayed(rate){for(let i=0;i<100;i++){if(await gameEvaluate(`Number(document.getElementById('speed-select').value)===${rate}`))return;await pause(100);}throw new Error('Packaged toolbar did not reach '+rate);}
      async function measure(rates){const a=await gameEvaluate(clocksExpression),start=process.hrtime();await pause(650);const b=await gameEvaluate(clocksExpression),elapsed=process.hrtime(start),ms=elapsed[0]*1000+elapsed[1]/1e6;
        const ratios=b.map((value,i)=>(value-a[i])/ms);ratios.forEach((value,i)=>assert(Math.abs(value-rates[i])<Math.max(0.15,rates[i]*0.18),'Packaged tab '+i+' expected '+rates[i]+' got '+value));speedChecks.push({rates,ratios});}
      await menu(2);await measure([1,1,2]);
      await evaluate(`window.easyIPC.invoke('set-setting','speedMode','global')`);await displayed(1);
      await menu(2);await measure([2,2,2]);
      await evaluate(`window.easyIPC.invoke('set-setting','speedMode','tab')`);await displayed(1);await measure([1,1,1]);
      await gameEvaluate('switchTab(tabs[0].id)');await menu(2);await measure([2,1,1]);
      await gameEvaluate('switchTab(tabs[1].id)');await menu(4);await measure([2,4,1]);
      await gameEvaluate('switchTab(tabs[0].id)');await displayed(2);
      await gameEvaluate(`window.easyIPC.send('toggle-game-speed',activeGuestId())`);await displayed(1);await measure([1,4,1]);
      await gameEvaluate(`window.easyIPC.send('toggle-game-speed',activeGuestId())`);await displayed(10);await measure([10,4,1]);
      await evaluate(`window.easyIPC.invoke('set-setting','speedMode','global')`);await displayed(1);await measure([1,1,1]);
    }
    gameSocket.close();
  }
  const shot = await call('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(output, 'packaged-launcher.png'), Buffer.from(shot.data, 'base64'));
  fs.writeFileSync(path.join(output, 'package.json'), JSON.stringify({ executable: exe, cwd: output, state, qualityChecks, speedChecks, viewportChecks, passed: true }, null, 2));
  socket.send(JSON.stringify({ id: ++serial, method: 'Runtime.evaluate', params: { expression: 'window.easyIPC.invoke("quit")' } }));
  await pause(1000); socket.close();
  console.log('Packaged launcher passed: ' + exe);
}
function terminate() {
  if (exit || !child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 3500 });
  } else child.kill('SIGKILL');
}
const deadline = setTimeout(() => { console.error('Packaged verification timeout'); terminate(); process.exit(1); }, 60000);
main().catch(error => { console.error(error); process.exitCode = 1; if (socket) socket.close(); terminate(); })
  .finally(async () => { clearTimeout(deadline); if (fixtureServer) fixtureServer.close(); if (gameSocket) gameSocket.close(); child.stdout.destroy(); child.stderr.destroy();
    await pause(1500); terminate();
  });
