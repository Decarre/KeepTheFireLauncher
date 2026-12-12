'use strict';
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings');
const {SpeedControl}=require('../src/main/speed'),{RequestRouter}=require('../src/main/request-router');
// UI-only test: do not inject native modules into these blocked game pages.
const commands=[];SpeedControl.prototype.run=async args=>{commands.push(args);return {ok:true,ready:true,pid:Number(args[1]),owner:process.pid,hooks:4,hits:0,rate:args[0]==='rate'?Number(args[3]):1};};
const attach=RequestRouter.prototype.attach;RequestRouter.prototype.attach=function(target){this.policy=()=>({cancel:true});return attach.call(this,target);};
const root=path.resolve(__dirname,'..'),paths=initializePaths(app,path.join(root,'.cache/speed-toggle-integration'));
const settings=new Settings(paths.settings),keys=require('../src/renderer/shortcut-keys');settings.set('h264Cache',false);settings.set('shortcuts',keys.defaults);settings.set('speedToggleRate',10);
require('../src/main/application').start({app,paths,settings,resource:(...parts)=>path.join(root,'resources',...parts)});
const report={checks:[],nativeCallsMocked:true};let finished=false;
const pause=ms=>new Promise(r=>setTimeout(r,ms));async function until(fn,label){for(let i=0;i<120;i++){const v=await fn();if(v)return v;await pause(50);}throw new Error('Timeout '+label);}
const evaluate=(win,js)=>win.webContents.executeJavaScript(js);
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);report.passed=!error;if(error)report.error=error.stack;report.rateCommands=commands.filter(c=>c[0]==='rate').map(c=>c[3]);fs.writeFileSync(path.join(root,'.cache/verification/speed-toggle.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Speed toggle timeout')),25000);
async function press(wc,key,modifiers=[]){wc.focus();wc.sendInputEvent({type:'keyDown',keyCode:key,modifiers});wc.sendInputEvent({type:'keyUp',keyCode:key,modifiers});await pause(120);}
app.whenReady().then(async()=>{
 const home=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('launcher.html')),'home');
 await until(()=>evaluate(home,'document.getElementById("speedToggleRate").value==="10"'),'target input');
 await evaluate(home,'document.getElementById("launchGame").click()');
 const game=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('game.html')),'game');
  await until(()=>evaluate(game,'!document.getElementById("empty-game-add").disabled'),'empty ready');
  await evaluate(game,'document.getElementById("empty-game-add").click()');
 await until(()=>evaluate(game,'document.querySelectorAll("webview").length===1'),'tab');
 const expect=rate=>until(()=>evaluate(game,'Number(document.getElementById("speed-select").value)==='+rate),'rate '+rate);
 assert.equal(await evaluate(game,`document.querySelectorAll('#speedMenu button:not(:disabled)[data-rate="20"]').length`),0);
 for(const rate of [0.75,20,2.75]){
   await evaluate(home,`(() => {const input=document.getElementById('speedToggleRate');input.value='${rate}';input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
   await until(()=>new Settings(paths.settings).get('speedToggleRate')===rate,'saved target');
   await press(game.webContents,'Space');await expect(rate);
   if(rate===20)assert(await evaluate(game,`document.querySelector('#speedMenu [data-rate="20"]').disabled`));
   await press(game.webContents,'Space');await expect(1);
 }
 report.checks.push('20x preset absent; custom 0.75/20/2.75 targets persist and Space toggles each with 1x; custom current rate displays without selectable 20x preset');
 await evaluate(home,'document.getElementById("speedToggleRate").value="21";document.getElementById("speedToggleRate").dispatchEvent(new Event("change",{bubbles:true}));');
 await until(()=>evaluate(home,'document.getElementById("message").textContent.length>0'),'invalid target');assert.equal(new Settings(paths.settings).get('speedToggleRate'),2.75);
 await evaluate(home,`document.querySelector('[data-shortcut-id="toggle-speed"]').dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}))`);
 await until(()=>new Settings(paths.settings).get('shortcuts')['toggle-speed']==='Space','Space saved');
 const id=await evaluate(game,'document.querySelector("webview").getWebContentsId()'),guest=webContents.fromId(id);await guest.loadURL('about:blank');
 await press(guest,'Space');await expect(2.75);await press(guest,'Space');await expect(1);
 report.checks.push('invalid 21 rejected; Space binding captured and toggles from real guest keyboard events');
 await evaluate(game,'document.getElementById("speed-select").click()');
 assert(await evaluate(game,'document.getElementById("speed-select").tagName==="BUTTON" && document.getElementById("speedMenu").classList.contains("open") && getComputedStyle(document.getElementById("speedMenu")).borderRadius==="10px"'));
 await pause(150);const rect=await evaluate(game,`(() => {const r=document.getElementById('speed-select').getBoundingClientRect(),m=document.getElementById('speedMenu').getBoundingClientRect();return {x:Math.floor(m.x-8),y:Math.floor(r.y),width:Math.ceil(m.width+16),height:Math.ceil(m.bottom-r.y+12)};})()`);
 fs.writeFileSync(path.join(root,'.cache/verification/speed-menu.png'),(await game.webContents.capturePage(rect)).toPNG());
 await evaluate(game,'document.querySelector("#speedMenu [data-rate=\\"4\\"]").click()');await expect(4);
 assert(await evaluate(game,'!document.getElementById("speedMenu").classList.contains("open")'));
 await evaluate(game,'document.getElementById("speed-select").click();document.getElementById("speedBackdrop").click()');assert(await evaluate(game,'document.getElementById("speed-select").getAttribute("aria-expanded")==="false"'));
 report.checks.push('custom rounded neutral menu selects 4x through real IPC, closes after selection and outside click, and displays current custom speed as disabled');
 await press(game.webContents,'Space');await expect(1);await press(game.webContents,'Space');await expect(2.75);
 report.checks.push('non-1 preset first toggles to 1, then configured target');finish();
}).catch(finish);
