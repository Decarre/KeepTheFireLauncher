'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(root,'.cache/wanted-review/probe/runtime-'+flavor));const settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
app.on('child-process-gone',(_e,d)=>console.log('Child gone',d));let win,guest;const bytes=fs.readFileSync(path.join(root,process.argv.includes('--original')?'.cache/wanted-review/probe/original.swf':'.cache/wanted-review/probe/fixture.swf'));
const server=http.createServer((req,res)=>{console.log('Request',req.url);if(req.url==='/target.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(bytes);}else if(req.url==='/fixture.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(fs.readFileSync(path.join(root,'.cache/wanted-review/probe/bootstrap.swf')));}else {res.setHeader('Content-Type','text/html');res.end('<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code).catch(e=>{throw new Error(code+': '+e.message);});
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Assistance test deadline')),30000);
app.whenReady().then(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;w.on('plugin-crashed',(_e,...args)=>console.log('Plugin crashed',args));w.on('console-message',(_e,...args)=>console.log('Guest console',args));});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
for(let i=0;i<100;i++){if(guest&&await guest.executeJavaScript('!!document.getElementById("movie")&&typeof document.getElementById("movie").wantedCall==="function"'))break;await pause(50);}



console.log('Flash load error:',await movie('assistError()'));



const {Wanted}=require('../src/main/wanted');
async function run(mode,soloTeam=false){
 console.log('Mode',await movie('wantedMode('+JSON.stringify(mode)+')'));const before=(await movie('survivalActions()')).split(',').length;const host=new Wanted({sendCommand:async(_method,args)=>({result:{value:await guest.executeJavaScript(args.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});await host.start({formation:5,soloTeam});
 if(mode==='remote' && !soloTeam){for(const [number,index] of [[1,0],[2,1],[3,2],[4,5],[5,6],[6,7],[7,3],[8,4]]){assert.equal((await host.call('formation',{formation:number})).status,'ok');assert.equal((await movie('survivalActions()')).split(',').slice(-1)[0],'formation:'+index);assert.equal(await movie('wantedFormation()'),index);}}
 if(mode==='remote' && !soloTeam){await movie('wantedCold()');assert.equal((await host.call('formation',{formation:5})).status,'ok');assert.equal(await movie('wantedFormation()'),6);const previous=await movie('wantedFormation(true)');assert.equal((await host.call('formation',{formation:5})).status,'failed');assert.equal(await movie('wantedFormation(false)'),previous);await host.call('formation',{formation:5});}
 const finished=new Set();
 for(let i=0;i<70 && host.active;i++){
  await host.tick();if(host.phase==='travel' && host.battleSeen && !finished.has(host.taskId)){finished.add(host.taskId);await host.call('state');await host.call('state');await movie('survivalFinish()');}
 }
 assert.equal(host.summary,'通缉任务已完成，已返回木叶村');assert.equal(host.completed,2);assert.equal(host.remaining,0);const actions=(await movie('survivalActions()')).split(',').slice(before).join(',');assert.equal(actions.split('npc-fight').length-1,2);assert.equal(actions.split('reward-close').length-1,2);assert.equal(actions.split('receive:').length-1,2);
 if(mode!=='manager'){assert.equal(host.managerRequired,false);assert.equal(actions.split('home').length-1,1);assert(!actions.includes('href:cgoto,1,99'));}
 else {assert.equal(host.managerRequired,true);assert.equal(actions.split('receive-denied').length-1,1);assert.equal(actions.split('home').length-1,3);}
 assert((await movie('survivalActions()')).includes('formation:6'));if(soloTeam===true){assert(actions.includes('create-team'));assert(actions.includes('lock-team'));assert(actions.includes('exit-team'));assert(actions.indexOf('lock-team')<actions.indexOf('receive:'));assert(actions.indexOf('exit-team')>actions.lastIndexOf('home'));}else assert(!/create-team|lock-team|exit-team/.test(actions));console.log(mode,actions);
}
await run('remote');await run('manager');await run('remote',true);
await run('group','group');
const modeStart=async mode=>JSON.parse(await movie('wantedCall("start",'+JSON.stringify(JSON.stringify({soloTeam:mode}))+')'));
assert.match((await modeStart(false)).message,/退出队伍/,'group mode preserves the existing team');
await movie('wantedMode("group-member")');assert.match((await modeStart('group')).message,/队长/);
await movie('wantedMode("reset-team")');assert.match((await modeStart('group')).message,/提前组好队伍/);
await movie('wantedMode("remote")');
const foreign=new Wanted({sendCommand:async(_method,args)=>({result:{value:await guest.executeJavaScript(args.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});
await foreign.start({formation:0});for(let i=0;i<10 && foreign.phase!=='travel';i++)await foreign.tick();assert.equal(foreign.phase,'travel');await movie('wantedForeign()');await foreign.tick();assert.equal(foreign.active,false);assert(foreign.summary.includes('进入了其他战斗'));
await movie('wantedMode("remote")');
const stopped=new Wanted({sendCommand:async(_method,args)=>({result:{value:await guest.executeJavaScript(args.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});
await stopped.start({formation:0,soloTeam:true});for(let i=0;i<15 && stopped.phase!=='travel';i++)await stopped.tick();await stopped.tick();
const stopBefore=(await movie('survivalActions()')).split(',').length;await stopped.stop();assert(!(await movie('survivalActions()')).split(',').slice(stopBefore).includes('exit-team'));
await movie('wantedEndBattle()');await pause(600);assert((await movie('survivalActions()')).split(',').slice(stopBefore).includes('exit-team'));
const {Trusteeship}=require('../src/main/trusteeship');
const trust=new Trusteeship({sendCommand:async(_method,args)=>({result:{value:await guest.executeJavaScript(args.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});
await movie('trustMode()');await trust.start();await pause(150);await trust.tick();assert.equal(trust.summary,'已进入游戏托管');
await movie('trustMode()');const trustBefore=(await movie('survivalActions()')).split(',').filter(x=>x==='trust-enter').length;await trust.start();await trust.stop();await pause(150);assert.equal((await movie('survivalActions()')).split(',').filter(x=>x==='trust-enter').length,trustBefore);
for(const mode of [1,2]){await movie('trustMode('+mode+')');await assert.rejects(trust.start());assert.equal(trust.active,false);}
console.log('Wanted native checks passed: one task at a time, explicit navigation including last task, battle/award confirm, remote accept, manager fallback, final return, delayed battle identity, mismatched route/fight IDs and unrelated battle rejection');finish();
}).catch(finish);

