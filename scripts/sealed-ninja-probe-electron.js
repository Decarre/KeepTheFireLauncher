'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(root,'.cache/sealed-ninja-review/probe/runtime-'+flavor));const settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
let win,guest;const bytes=fs.readFileSync(path.join(root,process.argv.includes('--original')?'.cache/sealed-ninja-review/probe/original.swf':'.cache/sealed-ninja-review/probe/fixture.swf'));
const server=http.createServer((req,res)=>{if(req.url==='/target.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(bytes);}else if(req.url==='/fixture.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(fs.readFileSync(path.join(root,'.cache/sealed-ninja-review/probe/bootstrap.swf')));}else {res.setHeader('Content-Type','text/html');res.end('<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code).catch(e=>{throw new Error(code+': '+e.message);});
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Assistance test deadline')),30000);
app.whenReady().then(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
for(let i=0;i<100;i++){if(guest&&await guest.executeJavaScript('!!document.getElementById("movie")&&typeof document.getElementById("movie").sealedCall==="function"'))break;await pause(50);}


const call=async(a,scene=0,id=0)=>JSON.parse(await movie('sealedCall('+JSON.stringify(a)+','+scene+','+id+')'));
assert.equal((await call('start')).status,'ok');
if(!process.argv.includes('--original')){
 assert.equal((await call('formation',9)).status,'blocked');
 assert.equal((await call('formation',6)).status,'failed','reject a failed switch response even with a finish event');
 await call('stop');
 assert.equal((await call('start')).status,'ok');
 assert.equal((await call('formation',8)).status,'ok');
 assert.equal((await call('state')).command,'ok');
 assert((await movie('sealedCommands()')).split(',').includes('formation:4'),'formation 8 uses game index 4');
}
assert.equal((await call('query')).status,'ok');
assert.equal((await call('state',1)).npcs[0].id,77);
assert.equal((await call('state',2)).npcs.length,0,'passing maps do not enumerate targets');
assert.equal((await call('state')).village,true);
assert.equal((await call('home')).status,'ok');
assert.equal((await call('move',3)).status,'blocked');
assert.equal((await call('move',2)).status,'ok');
assert.equal((await call('approach',0,77)).status,'ok');
assert.equal((await call('fight',0,77)).status,'ok');
await call('state');await call('state');
let actions=(await movie('sealedCommands()')).split(',');assert.equal(actions.filter(x=>x==='auto').length,1);assert.equal(actions.filter(x=>x==='speed:1').length,1);
await movie('sealedResult(true,false)');await call('state');assert.equal(await movie('sealedConfirms()'),0,'wait for native click listener');
await movie('sealedResult(true,true)');assert.equal((await call('state')).count,1);assert.equal(await movie('sealedConfirms()'),1);

await movie('sealedEnd()');assert.equal((await call('state')).count,1,'duplicate end events do not count');
await call('fight',0,77);await call('state');
actions=(await movie('sealedCommands()')).split(',');assert.equal(actions.filter(x=>x==='auto').length,1,'already automatic does not toggle');assert.equal(actions.filter(x=>x==='speed:1').length,1,'already double speed stays on');
await movie('sealedResult(false,true)');assert.equal((await call('state')).count,2);assert.equal(await movie('sealedConfirms()'),2,'defeat also confirms');
await call('stop');assert.equal((await call('fight',0,77)).status,'stopped');
await movie('sealedResult(true,true)');await call('state');assert.equal(await movie('sealedConfirms()'),2,'stopped task does not confirm another result');
const commands=await movie('sealedCommands()');assert(commands.includes('CrossSceneGotoNpcCommand'));assert(commands.includes('RequestGohomeCommand'));assert(!commands.includes('Teleport'));
console.log('Flash '+flavor+': native command shapes, normal routes, NPC selection, battle completion counting and cancellation passed.');finish();}).catch(finish);
