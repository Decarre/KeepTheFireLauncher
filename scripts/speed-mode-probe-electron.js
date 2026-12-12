'use strict';
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings');
const {configureRuntime}=require('../src/main/game-runtime'),{SpeedControl}=require('../src/main/speed');
const {RequestRouter}=require('../src/main/request-router');
const {tag}=require('../src/main/visibility-swf');
const schedulerTest=process.argv.includes('--scheduler');let scheduler,selectedForTest=null;
if(schedulerTest){const Scheduler=require('../src/main/foreground-scheduler'),schedule=Scheduler.prototype.schedule;
 Scheduler.prototype.schedule=function(){scheduler=this;if(!this.testOriginalActive)this.testOriginalActive=this.activeGuest;this.activeGuest=()=>selectedForTest;return schedule.call(this);};}
const root=path.resolve(__dirname,'..'),paths=initializePaths(app,path.join(root,'.cache/speed-mode-'+process.pid));
const settings=new Settings(paths.settings);settings.set('h264Cache',false);
settings.set('flashChoice',process.argv.includes('--flash32')?'bundled':'system');
settings.set('shortcuts',{...settings.get('shortcuts'),'boss-key':''});
const resource=(...parts)=>path.join(root,'resources',...parts);configureRuntime(app,settings,resource);
const report={checks:[],samples:[],flash:settings.get('flashChoice')};let control,server,finished=false;
const track=SpeedControl.prototype.track;SpeedControl.prototype.track=function(guest){control=this;return track.call(this,guest);};
const attach=RequestRouter.prototype.attach;RequestRouter.prototype.attach=function(target){this.policy=d=>({cancel:!d.url.startsWith('http://127.0.0.1:')});return attach.call(this,target);};
require('../src/main/application').start({app,paths,settings,resource});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<120;i++){try{const v=await fn();if(v)return v;}catch(_){}await pause(50);}throw new Error('Timeout: '+label);}
const evaluate=(win,js)=>win.webContents.executeJavaScript(js);
async function finish(error){if(finished)return;finished=true;clearTimeout(deadline);try{if(control)await control.setMode('global');}catch(_){}
 report.passed=!error;if(error)report.error=error.stack;if(control)report.bindings=[...control.entries.values()].map(e=>({guest:e.contents.id,pid:e.pid}));
 fs.mkdirSync(path.join(root,'.cache/verification'),{recursive:true});fs.writeFileSync(path.join(root,'.cache/verification/speed-mode-'+report.flash+'.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report,null,2));console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));if(server)server.close();app.exit(error?1:0);
}
const deadline=setTimeout(()=>finish(new Error('Speed mode timeout')),55000);
async function clock(guest){
 const entry=control.entries.get(guest.id);await entry.ready;
 for(const contextId of entry.contexts){
  try {
  const result=await guest.debugger.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:`(() => {const m=document.getElementById('flash');return m && typeof m.speedProbeClock==='function' ? m.speedProbeClock():null;})()`});
  if(typeof result.result.value==='number')return result.result.value;
  }catch(_){}
 }throw new Error('AS3 clock unavailable');
}
async function sample(guests,rates){const a=await Promise.all(guests.map(clock)),start=process.hrtime();await pause(700);const b=await Promise.all(guests.map(clock));const elapsed=process.hrtime(start);const ms=elapsed[0]*1000+elapsed[1]/1e6;
 const ratios=b.map((v,i)=>(v-a[i])/ms);ratios.forEach((v,i)=>assert(Math.abs(v-rates[i])<Math.max(0.12,rates[i]*0.18),`tab ${i}: ${v} != ${rates[i]}`));report.samples.push({rates,ratios});}
async function setMenu(game,rate){await evaluate(game,`document.getElementById('speed-select').click();document.querySelector('#speedMenu [data-rate="${rate}"]').click()`);}
async function shown(game,rate){await until(()=>evaluate(game,`Number(document.getElementById('speed-select').value)===${rate}`),'UI rate '+rate);}
app.whenReady().then(async()=>{
 const attrs=Buffer.alloc(4);attrs.writeUInt32LE(8);const abc=fs.readFileSync(path.join(root,'tests/fixtures/speed-probe.abc'));
 const body=Buffer.concat([Buffer.from([0x08,0,0,24,1,0]),tag(69,attrs),tag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('SpeedProbe\0'),abc])),tag(1,Buffer.alloc(0)),tag(0,Buffer.alloc(0))]);
 const header=Buffer.from([70,87,83,17,0,0,0,0]);header.writeUInt32LE(body.length+8,4);const movie=Buffer.concat([header,body]);
 server=http.createServer((req,res)=>{if(req.url.startsWith('/clock.swf')){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(movie);}else {res.setHeader('Content-Type','text/html');res.end(req.url==='/iframe'?'<iframe src="/inner"></iframe>':'<embed id="flash" src="/clock.swf" type="application/x-shockwave-flash" width="400" height="300" allowscriptaccess="always">');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const home=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('launcher.html')),'home');
 await until(()=>evaluate(home,'document.getElementById("speedMode").value==="tab"'),'default mode');
 assert(await evaluate(home,`document.getElementById('assistantPanel').contains(document.getElementById('speedMode'))`));
 await evaluate(home,'document.getElementById("launchGame").click()');
 const game=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('game.html')),'game');
 await until(()=>evaluate(game,'!document.getElementById("empty-game-add").disabled'),'ready');
 const guests=[],tabIds=[];
 for(let i=0;i<3;i++){
  if(i<2){
   const zoneId=String(883+i);
   await evaluate(game,`addTab('同 QQ 测试 ${zoneId}', {id:'fixture-${zoneId}',qq:'12345678',zoneId:'${zoneId}'})`);
  }else await evaluate(game,`document.getElementById('tab-add-h').click()`);
  await until(()=>evaluate(game,`document.querySelectorAll('webview').length===${i+1}`),'tab');
  const id=await until(()=>evaluate(game,`document.querySelectorAll('webview')[${i}].getWebContentsId()`),'guest');
  const guest=webContents.fromId(id);guests.push(guest);
  await guest.loadURL('http://127.0.0.1:'+server.address().port+(i===2?'/iframe':'/'));
  await until(()=>clock(guest),'AS3');
  tabIds.push(await evaluate(game,`document.querySelectorAll('webview')[${i}].dataset.tabId`));
 }
 assert.deepEqual(await evaluate(game,`[...document.querySelectorAll('webview')].slice(0,2).map(view=>view.partition)`),
   ['persist:qq-12345678-zone-883','persist:qq-12345678-zone-884']);
 assert.equal(control.mode,'tab');
 if(schedulerTest){
  await until(()=>scheduler,'scheduler');
  game.focus();await until(()=>scheduler.testOriginalActive()===guests[2].id,'actual focused tab wiring');
  const os=require('os'),before=new Map([...control.targets()].map(pid=>[pid,os.getPriority(pid)]));
  selectedForTest=guests[0].id;await scheduler.update();const first=control.entries.get(guests[0].id).pid;
  assert(first);assert.equal(os.getPriority(first),Math.min(before.get(first),os.constants.priority.PRIORITY_ABOVE_NORMAL));assert.equal(control.injected.size,0);
  selectedForTest=guests[1].id;await scheduler.update();const secondPid=control.entries.get(guests[1].id).pid;
  assert.equal(os.getPriority(first),before.get(first));assert.equal(os.getPriority(secondPid),Math.min(before.get(secondPid),os.constants.priority.PRIORITY_ABOVE_NORMAL));
  selectedForTest=null;await scheduler.update();for(const [pid,priority] of before)assert.equal(os.getPriority(pid),priority);
  scheduler.stop();report.checks.push('real Windows Flash priority follows selection, restores on blur, and does not inject speed DLL at 1x');
  for(const guest of guests)await guest.executeJavaScript('window.__probeTicks=0;window.__probeTimer=setInterval(()=>window.__probeTicks++,50)');
  await evaluate(game,`switchTab(tabs[0].id)`);guests[0].setBackgroundThrottling(false);guests[1].setBackgroundThrottling(true);
  await pause(500);const a=await Promise.all(guests.slice(0,2).map(g=>g.executeJavaScript('window.__probeTicks')));await pause(2000);
  const b=await Promise.all(guests.slice(0,2).map(g=>g.executeJavaScript('window.__probeTicks')));report.timerTicks={foreground:b[0]-a[0],background:b[1]-a[1]};
  assert(report.timerTicks.foreground>15);assert(report.timerTicks.background<report.timerTicks.foreground/2);
  const eventCount=g=>g.executeJavaScript('document.getElementById("flash").speedProbeEvents()');
  const flashBefore=await Promise.all(guests.slice(0,2).map(eventCount));await pause(1300);const flashAfter=await Promise.all(guests.slice(0,2).map(eventCount));
  report.flashEvents=flashAfter.map((n,i)=>n-flashBefore[i]);assert(report.flashEvents.every(n=>n>0),'Background AS3 timers must not stop');
  for(const guest of guests)await guest.executeJavaScript('clearInterval(window.__probeTimer)');
  await sample(guests,[1,1,1]);report.checks.push('hidden web timers throttle while background Flash clocks continue normally');
  await evaluate(game,'switchTab(tabs[2].id)');
 }
 await setMenu(game,2);await shown(game,2);await sample(guests,[1,1,2]);
 await evaluate(home,`document.getElementById('speedMode').value='global';document.getElementById('speedMode').dispatchEvent(new Event('change',{bubbles:true}));`);
 await until(()=>control.mode==='global','global mode');await shown(game,1);
 await setMenu(game,2);await shown(game,2);await sample(guests,[2,2,2]);
 report.checks.push('default tab mode affects the selected Flash tab and switching to global controls all three');
 await evaluate(home,`const input=document.getElementById('speedMode');input.value='tab';input.dispatchEvent(new Event('change',{bubbles:true}));`);
 await until(()=>control.mode==='tab','tab mode');await shown(game,1);await sample(guests,[1,1,1]);
 assert.equal(new Settings(paths.settings).get('speedMode'),'tab');
 await setMenu(game,4);await shown(game,4);await sample(guests,[1,1,4]);
 await evaluate(game,`document.querySelector('.tab[data-tab-id="${tabIds[0]}"]').click()`);await shown(game,1);
 await setMenu(game,2);await shown(game,2);await sample(guests,[2,1,4]);
 await evaluate(game,`switchTab(tabs[1].id)`);await setMenu(game,6);await shown(game,6);await sample(guests,[2,6,4]);
 await setMenu(game,1);await shown(game,1);
 assert.notEqual(control.entries.get(guests[0].id).pid,control.entries.get(guests[1].id).pid);
 report.checks.push('different zones of one QQ use separate Flash processes and can both accelerate independently');
 if(process.argv.includes('--same-qq-zones')){
  await evaluate(game,'removeTab(tabs[0].id)');
  await until(()=>control.entries.size===2,'first accelerated tab closed');
  assert(control.timer);
  await evaluate(game,'removeTab(tabs[1].id)');
  await until(()=>control.entries.size===1,'last accelerated tab closed');
  assert.equal(control.timer,null);
  assert.equal(control.rescans.size,0);
  await sample([guests[1]],[1]);
  report.checks.push('closing the last accelerated tab stops the periodic and delayed scans');
  await finish();
  return;
 }
 await evaluate(game,`document.querySelector('.tab[data-tab-id="${tabIds[2]}"]').click()`);await shown(game,4);
 report.checks.push('tab mode persists, resets to 1x, identifies iframe Flash and preserves other tabs and toolbar values');
 game.webContents.send('shortcut','toggle-speed');await shown(game,1);await sample(guests,[2,1,1]);
 game.webContents.send('shortcut','toggle-speed');await shown(game,10);await sample(guests,[2,1,10]);
 report.checks.push('configured Space action toggles only active tab between 1x and 10x');
 await evaluate(home,'document.getElementById("launchGame").click()');
 const second=await until(()=>BrowserWindow.getAllWindows().find(w=>w!==game && w.webContents.getURL().endsWith('game.html')),'second game window');
 await until(()=>evaluate(second,'!document.getElementById("empty-game-add").disabled'),'second window ready');
 await evaluate(second,'document.getElementById("empty-game-add").click()');
 const fourthId=await until(()=>evaluate(second,'document.querySelector("webview").getWebContentsId()'),'fourth guest');
 const fourth=webContents.fromId(fourthId);await fourth.loadURL('http://127.0.0.1:'+server.address().port+'/');await until(()=>clock(fourth),'fourth clock');
 guests.push(fourth);await shown(second,1);await setMenu(second,6);await shown(second,6);await shown(game,10);await sample(guests,[2,1,10,6]);
 const reloaded=new Promise(resolve=>guests[0].once('did-stop-loading',resolve));guests[0].reload();await reloaded;
 await until(()=>clock(guests[0]),'reloaded clock');
 await until(async()=>{await control.scan();const entry=control.entries.get(guests[0].id);return entry.pid && control.applied.get(entry.pid)===2;},'rebound rate');
 await sample(guests,[2,1,10,6]);
 report.checks.push('new tab in a second window defaults to 1x, controls its own rate, and reloaded Flash recovers its tab rate');
 await evaluate(home,`document.getElementById('speedMode').value='global';document.getElementById('speedMode').dispatchEvent(new Event('change',{bubbles:true}));`);
 await until(()=>control.mode==='global','global mode');await shown(game,1);await shown(second,1);await sample(guests,[1,1,1,1]);
 report.checks.push('switching back to global resets every process and UI to 1x without reloading games');
 await finish();
}).catch(finish);
