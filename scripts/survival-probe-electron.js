'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(root,'.cache/survival-review/probe/runtime-'+flavor));const settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
let win,guest;const bytes=fs.readFileSync(path.join(root,process.argv.includes('--original')?'.cache/survival-review/probe/original.swf':'.cache/survival-review/probe/fixture.swf'));
const server=http.createServer((req,res)=>{if(req.url==='/target.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(bytes);}else if(req.url==='/fixture.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(fs.readFileSync(path.join(root,'.cache/survival-review/probe/bootstrap.swf')));}else {res.setHeader('Content-Type','text/html');res.end('<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code).catch(e=>{throw new Error(code+': '+e.message);});
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Assistance test deadline')),30000);
app.whenReady().then(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
for(let i=0;i<100;i++){if(guest&&await guest.executeJavaScript('!!document.getElementById("movie")&&typeof document.getElementById("movie").survivalCall==="function"'))break;await pause(50);}



console.log('Flash load error:',await movie('assistError()'));

const call=async(a,v=0)=>JSON.parse(await movie('survivalCall('+JSON.stringify(a)+','+v+')'));
const started=await call('start');console.log(started);assert.equal(started.status,'ok');let state=await call('state');assert.equal(state.ready,true);assert.equal(state.difficulty,2);assert.equal(state.stages[0].remaining,1);assert.equal(state.claimable,true);
const fight=await call('fight',5);console.log(fight);assert.equal(fight.status,'ok');state=await call('state');assert.equal(state.busy,true);state=await call('state');assert((await movie('survivalActions()')).includes('ready,auto,speed'));assert.equal((await movie('survivalActions()')).split('ready').length-1,1);await call('state');assert.equal((await movie('survivalActions()')).split('ready').length-1,1,'never acknowledge twice');
await movie('survivalFinish()');state=await call('state');assert.equal(state.completed,1);assert.equal(state.busy,false);assert.equal(state.stages[0].remaining,0);assert.equal(state.score,50);
assert.equal((await call('fight',5)).status,'blocked');assert.equal((await call('claim')).status,'ok');state=await call('state');assert.equal(state.claimable,false);assert.equal(state.rewardPending,false);assert((await movie('survivalActions()')).includes('reward-close'));
assert.equal((await call('reset')).status,'ok');state=await call('state');assert.equal(state.resets,0);assert.equal(state.score,0);assert.equal(state.stages[0].remaining,1);assert.equal((await call('reset')).status,'blocked');
assert.equal((await call('unlock')).status,'no-scroll');assert.equal((await call('select',1)).status,'ok');assert.equal((await call('state')).difficulty,1);
assert.equal((await call('close')).status,'ok');assert.equal((await call('state')).closed,true);await call('stop');assert.equal((await call('state')).status,'stopped');
const {Survival}=require('../src/main/survival');
const host=new Survival({sendCommand:async(_method,args)=>({result:{value:await guest.executeJavaScript(args.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});
await host.start({difficulty:2});
for(let i=0;i<30 && host.active;i++){await host.tick();if(host.phase==='battle')await movie('survivalFinish()');}
assert.equal(host.summary,'生存演习已完成');assert.equal(host.completed,1);
console.log('Survival native checks passed: server snapshot, own battle auto/2x/confirm, refreshed progress, exhausted stage rejection, claim, reset, no-scroll, select, close and stop');finish();
}).catch(finish);
