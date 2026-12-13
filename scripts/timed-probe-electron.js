'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('assert'), fs = require('fs'), path = require('path'), http = require('http');
const { initializePaths } = require('../src/main/paths');
const { Settings } = require('../src/main/settings');
const { configureRuntime } = require('../src/main/game-runtime');
const root = path.resolve(__dirname, '..');
const paths = initializePaths(app, path.join(root, '.cache/timed-probe/runtime-' + (process.argv.includes('--flash32') ? '32' : '34')));
const settings = new Settings(paths.settings);
settings.set('flashChoice', process.argv.includes('--flash32') ? 'bundled' : 'system');
configureRuntime(app, settings, (...parts) => path.join(root, 'resources', ...parts));
const bytes = require('./visibility-fixture').patchedVisibilityMovie();
const server = http.createServer((req, res) => {
  if (req.url === '/fixture.swf') { res.setHeader('Content-Type', 'application/x-shockwave-flash'); res.end(bytes); }
  else res.end('<!doctype html><embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="400" height="300">');
});
let win, guest, counter = 0;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = expression => guest.executeJavaScript(expression);
const movie = expression => evaluate('document.getElementById("movie").' + expression);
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
  for(let i=0;i<100;i++){
    await pause(80);
    const ready=await evaluate(`['easyGvg','easyBossActivity','easyFairyActivity','easyBattleReplay','easySealedNinja'].filter(k=>typeof document.getElementById('movie')?.[k]==='function')`);
    if(ready.length===5){
      console.log(ready.join(','));
      return finish();
    }
    if(i===99)throw Error('Registered: '+ready.join(','));
  }
}).catch(finish);
