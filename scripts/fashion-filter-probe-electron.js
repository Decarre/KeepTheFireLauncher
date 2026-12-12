'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(root,'.cache/fashion-filter-review/probe/runtime-'+flavor));const settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
let win,guest;const bytes=fs.readFileSync(path.join(root,process.argv.includes('--original')?'.cache/fashion-filter-review/probe/original.swf':'.cache/fashion-filter-review/probe/fixture.swf'));
const server=http.createServer((req,res)=>{if(req.url==='/target.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(bytes);}else if(req.url==='/fixture.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(fs.readFileSync(path.join(root,'.cache/fashion-filter-review/probe/bootstrap.swf')));}else {res.setHeader('Content-Type','text/html');res.end('<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code).catch(e=>{throw new Error(code+': '+e.message);});
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Fashion test deadline')),30000);
app.whenReady().then(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
for(let i=0;i<100;i++){if(guest&&await guest.executeJavaScript('!!document.getElementById("movie")&&typeof document.getElementById("movie").fashionOpen==="function"'))break;await pause(50);}
console.log('Bootstrap:',await movie('fashionError()'));
assert.equal(await movie('fashionRead("controls")'),'none','no fashion UI before opening');
for(const page of [0,1,2]){
assert.equal(await movie('fashionOpen('+page+')'),'ok');assert.equal(await movie('fashionRead("controls")'),'2','both controls installed by patched native initUI');assert.equal(await movie('fashionRead("sameSkin")'),'yes','tag and attribute controls use the same native skin class');assert.equal(await movie('fashionRead("options")'),'3','all plus only configured tags');assert.equal(await movie('fashionRead("rows")'),'1,2,3,4');
assert.equal(await movie('fashionSelect(5,-1,"")'),'ok');assert.equal(await movie('fashionRead("rows")'),'1,2','native tag item click immediately refreshes selection');
await movie('fashionSelect(-1,6,"")');assert.equal(await movie('fashionRead("rows")'),'1,3');
await movie('fashionSelect(5,6,"Red")');assert.equal(await movie('fashionRead("rows")'),'1');
await movie('fashionSelect(9,2,"")');assert.equal(await movie('fashionRead("rows")'),'','AND conditions produce empty results');
await movie('fashionSelect(-1,0,"Red")');assert.equal(await movie('fashionRead("rows")'),'1,3');
await movie('fashionSelect(-1,0,"")');assert.equal(await movie('fashionRead("rows")'),'1,2,3,4');
await movie('fashionClose()');assert.equal(await movie('fashionRead("controls")'),'0','patched destruction cleans up both controls');}
console.log('Flash '+flavor+': native bytecode init/filter/destroy hooks, tags, attributes, combined name search, empty results, reset, reopen and lazy UI passed.');finish();}).catch(finish);
