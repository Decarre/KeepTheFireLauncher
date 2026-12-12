'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(root,'.cache/ranked-review/probe/runtime-'+flavor));const settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
let win,guest;const bytes=fs.readFileSync(path.join(root,process.argv.includes('--original')?'.cache/ranked-review/probe/original.swf':'.cache/ranked-review/probe/fixture.swf'));
const server=http.createServer((req,res)=>{if(req.url==='/target.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(bytes);}else if(req.url==='/fixture.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(fs.readFileSync(path.join(root,'.cache/ranked-review/probe/bootstrap.swf')));}else {res.setHeader('Content-Type','text/html');res.end('<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code).catch(e=>{throw new Error(code+': '+e.message);});
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Assistance test deadline')),30000);
app.whenReady().then(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
for(let i=0;i<100;i++){if(guest&&await guest.executeJavaScript('!!document.getElementById("movie")&&typeof document.getElementById("movie").rankedCall==="function"'))break;await pause(50);}



console.log('Flash load error:',await movie('assistError()'));


const call=async(a,v=0)=>JSON.parse(await movie('rankedCall('+JSON.stringify(a)+','+v+')'));
assert.equal((await call('start')).status,'ok');assert.equal((await call('state')).remaining,2);
await movie('rankedMode("stale")');await call('refresh');assert.equal((await call('state')).fresh,false,'old snapshot cannot be reused');await movie('rankedMode("normal")');await call('refresh');assert.equal((await call('state')).fresh,true);
await call('fight',12);await call('state');let state=await call('state');assert.equal(state.completed,1);assert.equal(state.remaining,1);assert((await movie('rankedActions()')).includes('quick,confirm,best-close'));
await call('refresh');await call('state');await movie('rankedMode("lose")');await call('fight',12);await call('state');state=await call('state');assert.equal(state.completed,2);assert.equal(state.remaining,0);assert.equal(state.failed,'','losing still counts and continues');assert.equal((await call('fight',12)).status,'blocked');await call('close');assert.equal((await call('state')).closed,true);await call('stop');assert.equal((await call('state')).status,'stopped');
await movie('rankedMode("reset")');const {RankedBattle}=require('../src/main/ranked-battle');const host=new RankedBattle({sendCommand:async(_method,args)=>({result:{value:await guest.executeJavaScript(args.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});await host.start();for(let i=0;i<35 && host.active;i++)await host.tick();assert.equal(host.summary,'排位战次数已用完');assert.equal(host.completed,2);assert.equal((await movie('rankedActions()')).split('challenge:12').length-1,4,'host chooses lowest-power rival each time');
console.log('Ranked native checks passed: fresh server state, quick finish, result confirm, best rank, defeat continues, exhausted attempts, close and host completion');finish();
}).catch(finish);
