'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'.cache/team-dungeon-review/probe'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(dir,'runtime-'+flavor)),settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
let win,guest;const server=http.createServer((req,res)=>{const name=req.url==='/target.swf'?'fixture.swf':req.url==='/fixture.swf'?'bootstrap.swf':req.url==='/plugin.swf'?'plugin.swf':null;res.setHeader('Content-Type',name?'application/x-shockwave-flash':'text/html');const send=()=>res.end(name?fs.readFileSync(path.join(dir,name)):'<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');if(name==='plugin.swf')setTimeout(send,300);else send();});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code);
const deadline=setTimeout(()=>finish(new Error('Dungeon probe timeout')),30000);
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
app.whenReady().then(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
 for(let i=0;i<100;i++){if(guest && await guest.executeJavaScript('!!document.getElementById("movie") && typeof document.getElementById("movie").dungeonCall==="function"'))break;await pause(50);}
 const call=async(action,token='fixture')=>JSON.parse(await movie('dungeonCall('+JSON.stringify(action)+','+JSON.stringify(token)+')'));
 if(process.argv.includes('--abundance')){
  const {Abundance}=require('../src/main/team-dungeon');
  const host=new Abundance({sendCommand:async(_method,params)=>({result:{value:await guest.executeJavaScript(params.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});
  const untilBattle=async()=>{for(let i=0;i<80 && host.active && host.phase!=='battle';i++){await host.tick();await pause(30);}assert.equal(host.phase,'battle');};
  await host.start({formation:5});await untilBattle();assert.equal(host.remaining,2);
  await movie('dungeonMode("fight")');await host.tick();
  await movie('dungeonMode("abundanceReward")');await host.tick();assert.equal(host.completed,0,'wait for asynchronous native quit');await pause(150);await host.tick();assert.equal(host.completed,1);
  await untilBattle();await movie('dungeonMode("abundanceReward")');await host.tick();await pause(150);await host.tick();await host.tick();
  assert.equal(host.completed,2);assert.equal(host.active,false);assert.match(host.summary,/次数已用完/);
  const actions=(await movie('dungeonActions()')).split(',');assert.equal(actions.filter(x=>x==='foisonEnter:9001:4:1').length,2);assert.equal(actions.filter(x=>x==='formation:6').length,1);assert.equal(actions.filter(x=>x==='foisonQuit').length,2);assert(actions.includes('foisonList:5'));
  await movie('dungeonMode("resetCoin")');await movie('dungeonMode("noPower")');await host.start({formation:0});
  for(let i=0;i<80 && host.active;i++){await host.tick();await pause(30);}
  assert.equal(host.active,false);assert.match(host.summary,/体力不足/);assert.equal((await movie('dungeonActions()')).split(',').filter(x=>x.startsWith('foisonEnter:')).length,2,'insufficient stamina never enters or refills');
  await movie('dungeonMode("captain")');await assert.rejects(host.start({formation:0}),/请先退出队伍/);assert.equal(host.active,false);
  console.log('Flash '+flavor+': bounty easy only, formation, bubbled reward click, asynchronous quit, repeat and stamina stop passed.');finish();return;
 }
 assert.equal((await call('start')).status,'ok');let s=await call('state');assert.equal(s.command,'pending','missing internal class waits for plugin loading instead of throwing 1065');assert.equal(await movie('dungeonActions()'),'loadPlugin');
 for(let i=0;i<50 && s.command==='pending';i++){await pause(50);s=await call('state');}
 assert.equal(s.command,'ok');assert.equal(s.available,true);assert.equal(s.today,2);assert.equal(await movie('dungeonActions()'),'loadPlugin,list','query happens only after delayed plugin loads');
 assert.equal(await movie('dungeonScope()'),'false,true','the real private command is inaccessible from the parent even after loading');
 assert.equal((await call('enter','wrong')).status,'stopped');assert.equal((await call('formation')).status,'ok');assert((await movie('dungeonActions()')).includes('formation:2'));
 assert.equal((await call('enter')).status,'pending');await call('state');await call('state');let actions=(await movie('dungeonActions()')).split(',');assert.equal(actions.filter(x=>x==='ready').length,0,'wait for native countdown without acknowledging prewar');
 await movie('dungeonMode("fight")');await call('state');await call('state');actions=(await movie('dungeonActions()')).split(',');assert.equal(actions.filter(x=>x==='auto').length,1);assert.equal(actions.filter(x=>x==='speed:1').length,1);
 await movie('dungeonMode("append")');await call('state');actions=(await movie('dungeonActions()')).split(',');assert.equal(actions.filter(x=>x==='ready').length,0,'elite battle also uses native countdown');
 await movie('dungeonMode("reward")');s=await call('state');assert.equal(s.rewardDone,false,'wait until native result UI disappears');s=await call('state');assert.equal(s.rewardDone,true);assert.equal(s.today,1);assert.equal((await movie('dungeonActions()')).split(',').filter(x=>x==='reward').length,1);
 await call('list');assert.equal((await call('state')).rewardDone,false);await call('enter');
 await movie('dungeonMode("rewardWait")');await movie('dungeonMode("autoReturn")');s=await call('state');assert.equal(s.rewardDone,true,'a reward shown and auto-returned between polls still completes');assert.equal(s.today,0);
 // Drive the actual host scheduler through the compiled bridge for two full rounds.
 await call('stop');await movie('dungeonMode("refill")');await movie('dungeonMode("captain")');
 const {TeamDungeon}=require('../src/main/team-dungeon');
 const host=new TeamDungeon({sendCommand:async(_method,params)=>({result:{value:await guest.executeJavaScript(params.expression)}})},()=>[1],()=>{},{now:Date.now,setTimeout:()=>1,clearTimeout:()=>{}});
 await host.start({dungeon:'桥上的决战',difficulty:1,formation:3});
 for(let i=0;i<60 && host.phase!=='battle';i++){await host.tick();await pause(30);}
 assert.equal(host.phase,'battle');
 await movie('dungeonMode("reward")');await host.tick();await host.tick();assert.equal(host.completed,1);
 for(let i=0;i<20 && host.phase!=='battle';i++){await host.tick();await pause(30);}
 assert.equal(host.phase,'battle','first reward returns into the second dungeon');
 await movie('dungeonMode("rewardWait")');await movie('dungeonMode("autoReturn")');await movie('dungeonMode("chooser")');await host.tick();await host.tick();
 assert.equal(host.phase,'closing');assert.equal(host.active,true,'wait until chooser animation finishes');await pause(150);await host.tick();
 assert.equal(host.completed,2);assert.equal(host.active,false);assert.match(host.summary,/次数已用完/);
 assert.equal((await movie('dungeonActions()')).split(',').filter(x=>x==='closeChooser').length,1,'only the dungeon chooser closes on exhausted rewards');
 await call('stop');await movie('dungeonMode("refill")');await call('start');await call('state');await call('enter');
 await movie('dungeonMode("lose")');assert.match((await call('state')).failed,/战败/);
 const rewardsBeforeStop=(await movie('dungeonActions()')).split(',').filter(x=>x==='reward').length;
 await call('stop');await movie('dungeonMode("reward")');await call('state');assert.equal((await movie('dungeonActions()')).split(',').filter(x=>x==='reward').length,rewardsBeforeStop,'stopped run never clicks another result');
 await movie('dungeonMode("autoReturn")');await movie('dungeonMode("member")');assert.match((await call('start')).message,/队长/);
 await movie('dungeonMode("otherTeam")');assert.equal((await call('start')).status,'ok');
 s=await call('state');for(let i=0;i<50 && s.friendStatus==='pending';i++){await pause(50);s=await call('state');}
 assert.equal(s.friendship,4);assert.equal(s.friendStatus,'ineligible');
 assert.equal((await call('enter')).status,'blocked');
 await movie('dungeonMode("friendTeam")');s=await call('state');for(let i=0;i<50 && s.friendStatus==='pending';i++){await pause(50);s=await call('state');}
 assert.equal(s.friendStatus,'eligible');
 assert.equal((await call('enter')).status,'pending','friendship rewards allow entry when daily and weekly normal rewards are zero');
 await call('stop');
 console.log('Flash '+flavor+': solo and captain entry, formation, prewar, elite, auto/speed, reward and stop passed.');finish();
}).catch(finish);
