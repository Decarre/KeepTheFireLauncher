'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(root,'.cache/befall-review/probe/runtime-'+flavor));const settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
let win,guest;const bytes=fs.readFileSync(path.join(root,process.argv.includes('--original')?'.cache/befall-review/probe/original.swf':'.cache/befall-review/probe/fixture.swf'));
const server=http.createServer((req,res)=>{if(req.url==='/target.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(bytes);}else if(req.url==='/fixture.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(fs.readFileSync(path.join(root,'.cache/befall-review/probe/bootstrap.swf')));}else {res.setHeader('Content-Type','text/html');res.end('<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code).catch(e=>{throw new Error(code+': '+e.message);});
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Assistance test deadline')),30000);
app.whenReady().then(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
for(let i=0;i<100;i++){if(guest&&await guest.executeJavaScript('!!document.getElementById("movie")&&typeof document.getElementById("movie").befallCall==="function"'))break;await pause(50);}



console.log('Flash load error:',await movie('assistError()'));


const call=async(a)=>JSON.parse(await movie('befallCall('+JSON.stringify(a)+','+JSON.stringify(JSON.stringify({formation:5}))+')'));
assert.equal((await call('start')).status,'ok');let state=await call('state');assert.equal(state.command,'ok');assert.equal(state.difficulty,2);assert.equal(state.today,1);
await movie('befallMode(1)');assert.equal((await call('state')).difficulty,1);await movie('befallMode(3)');assert.equal((await call('state')).difficulty,3);
await call('stop');await movie('befallMode(11)');assert.match((await call('start')).message,/队长/);
await movie('befallMode(10)');assert.equal((await call('start')).status,'ok');assert.equal((await call('state')).difficulty,3);
await call('formation');assert((await movie('survivalActions()')).includes('formation:6'));
assert.equal((await call('enter')).status,'pending');state=await call('state');state=await call('state');assert((await movie('survivalActions()')).includes('befall:101:3'));assert((await movie('survivalActions()')).includes('ready,auto,speed'));
await movie('survivalFinish()');await call('state');await call('state');await pause(1200);state=await call('state');assert.equal(state.rewardDone,true);assert((await movie('survivalActions()')).includes('award-close,score-close'));await call('list');state=await call('state');assert.equal(state.today,0,'normal rewards exhausted despite guild rewards');await call('closePanel');assert.equal((await call('state')).panelClosed,true);await call('stop');
await movie('befallMode(9)');const {Befall}=require('../src/main/befall');const host=new Befall({sendCommand:async(_method,args)=>({result:{value:await guest.executeJavaScript(args.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});await host.start({formation:0});let finished=false;for(let i=0;i<35 && host.active;i++){await host.tick();if(host.phase==='battle' && !finished){await movie('survivalFinish()');finished=true;}await pause(100);}assert.equal(host.summary,'奖励次数已用完');assert.equal(host.completed,1);
console.log('Befall native checks passed: highest unlocked difficulty, formation, prewar ready, auto/2x, reward and score, ordinary count refresh, close and host completion');finish();
}).catch(finish);
