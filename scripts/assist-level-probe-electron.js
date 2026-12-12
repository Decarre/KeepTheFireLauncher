'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(root,'.cache/assist-level-review/probe/runtime-'+flavor));const settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
let win,guest;const bytes=fs.readFileSync(path.join(root,process.argv.includes('--original')?'.cache/assist-level-review/probe/original.swf':'.cache/assist-level-review/probe/fixture.swf'));
const server=http.createServer((req,res)=>{if(req.url==='/target.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(bytes);}else if(req.url==='/fixture.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(fs.readFileSync(path.join(root,'.cache/assist-level-review/probe/bootstrap.swf')));}else {res.setHeader('Content-Type','text/html');res.end('<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code).catch(e=>{throw new Error(code+': '+e.message);});
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Assistance test deadline')),30000);
app.whenReady().then(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
for(let i=0;i<100;i++){if(guest&&await guest.executeJavaScript('!!document.getElementById("movie")&&typeof document.getElementById("movie").assistTest==="function"'))break;await pause(50);}

console.log('Bootstrap:',await movie('assistError()'));
assert.equal(await movie('assistTest(4,2,13,true)'), '4|2/13|2');
assert.equal(await movie('assistTest(10,13,13,true)'), '10|13/13|2');
assert.equal(await movie('assistTest(5,0,15,true)'), '5|0/15|2');
assert.equal(await movie('assistTest(0,0,0,false)'), '||2');
assert.equal(await movie('assistTest(3,7,12,true)'), '3|7/12|2');
assert.equal(await movie('assistSummary(42)'), '7||17','summary initially omits node details');
await pause(400);
assert.equal(await movie('assistRead()'), '7|2/11|17','visible card fills without a click; level stays inside frame');
assert.equal(await movie('assistQueries()'), '1');
await movie('assistSummary(43)');await movie('assistSummary(44)');await pause(400);
assert.equal(await movie('assistQueries()'), '2','superseded card jobs are skipped');
assert.equal(await movie('assistRead()'), '7|2/11|17');
await movie('assistSummary(45)');await movie('assistDrop()');await pause(400);
assert.equal(await movie('assistQueries()'), '2','removing the card cancels queued work');
console.log('Flash '+flavor+': card setter, level, completed nodes, max level, level reset, locked cards and card reuse passed.');finish();}).catch(finish);
