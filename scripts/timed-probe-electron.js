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
const controls=process.argv.includes('--controls');
const bytes = controls ? require('../src/main/visibility-swf').injectBridge(
  fs.readFileSync(path.join(root,'.cache/timed-probe/buttons.swf'))) : require('./visibility-fixture').patchedVisibilityMovie();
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
      if(controls){
        const show=mode=>movie('mockControls("'+mode+'")');
        const detect=()=>movie('easyBossActivity("beast","control",31,"",0)');
        const press=view=>movie('easyBossActivity("beast","press",31,"'+view+'",7)');
        assert.equal(await movie('easyBossActivity("beast","state",0,"",0)'),'inside:31');
        for(const mode of ['duplicate','hidden']){
          await show(mode);assert.equal(await detect(),'unknown',mode);
        }
        for(const [mode,expected] of [['rich','map2'],['fraction','map1'],['invalid','countMissing'],['disabled','headBlocked2'],['noListener','headBlocked2'],['detached','headBlocked2'],['hiddenHead','headBlocked2'],['hollow','map2']]){
          await show(mode);assert.equal(await detect(),expected,mode);
          if(!expected.startsWith('map'))assert.equal(await press('map2'),'changed');
        }
        await show('blocked');assert.equal(await detect(),'map2');
        assert.equal(await press('map2'),'pressed');
        assert.equal(await press('map2'),'changed');
        assert.equal(await movie('mockClicks()'),'head');
        await show('empty');assert.equal(await detect(),'map0');assert.equal(await press('map0'),'changed');
        await show('map2');assert.equal(await detect(),'map2');
        await show('map2');assert.equal(await press('map2'),'changed');
        const snapshot=()=>movie('easyBossActivity("beast","snapshot",31,"",0)');
        assert.equal(await snapshot(),'live:31:0:0:0');
        const auto=(type=7)=>movie('easyBossActivity("beast","auto",31,"",'+type+')');
        await show('watch');assert.equal(await snapshot(),'replay');assert.equal(await auto(),'replay');assert.equal(await detect(),'replay');
        await show('loading');assert.equal(await auto(),'loading');
        await show('fight');assert.equal(await snapshot(),'live:31:1:1:7');assert.equal(await auto(9),'changed');
        const status=()=>movie('easyBossActivity("beast","autoStatus",31,"",7)');
        assert.equal(await status(),'disabled');assert.equal(await status(),'disabled');
        assert.equal(await auto(),'requested');assert.equal(await status(),'enabled');assert.equal(await auto(),'enabled');
        for(const mode of ['map2','fight','confirm','reward']){
          await show(mode);assert.equal(await detect(),mode,mode);
          assert.equal(await press(mode),'pressed');
          assert.equal(await press(mode),'changed');
        }
        assert.equal(await movie('mockClicks()'),'head,head,fight,confirm,reward');
        console.log('PASS actual Flash display objects and click listeners');
      }
      return finish();
    }
    if(i===99)throw Error('Registered: '+ready.join(','));
  }
}).catch(finish);
