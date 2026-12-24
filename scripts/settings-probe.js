'use strict';
const {app,BrowserWindow}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'..');
app.commandLine.appendSwitch('force-device-scale-factor',process.env.DESK_SCALE||'1');
const paths=require('../src/main/paths').initializePaths(app,path.join(root,'.cache/lag-ui-'+process.pid));
const settings=new (require('../src/main/settings').Settings)(paths.settings);
settings.set('h264Cache',false);
const {Updates}=require('../src/main/online-updates');
const start=Updates.prototype.start;
Updates.prototype.start=function(){
 this.fetch=async()=>Buffer.from('[]');
 start.call(this);
};
settings.set('followSystem',false);settings.set('theme','light');
require('../src/main/application').start({app,paths,settings,resource:(...p)=>path.join(root,'resources',...p)});
async function until(fn){
 for(let i=0;i<120;i++){
  const r=await fn();if(r)return r;
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 throw Error('timeout: '+fn);
}
app.whenReady().then(async()=>{
 const home=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('launcher.html')));
 const ui=code=>home.webContents.executeJavaScript(code);
 await until(()=>ui('!!document.querySelector("#roleRows .empty") && document.querySelectorAll(".setting-row").length>10'));
 const snap=async name=>{
  await new Promise(r=>setTimeout(r,260));
  fs.writeFileSync(path.join(root,'.cache/'+name+'.png'),(await home.webContents.capturePage()).toPNG());
 };
 await ui('document.fonts.ready.then(()=>true)');
 await new Promise(r=>setTimeout(r,900));
 const go=id=>ui('window.deskPage("'+id+'")');
 const click=id=>ui('document.getElementById("'+id+'").click()');
 const set=(id,v)=>ui('(()=>{const x=document.getElementById("'+id+'");x.value='+JSON.stringify(v)+';x.dispatchEvent(new Event("change",{bubbles:true}));})()');
 const stats=()=>ui('document.getElementById("message").textContent');
 const shot=async(id,name)=>{await go(id);await snap('ui2-'+name);};
 await shot('picturePanel','display');
 await shot('assistantPanel','assist');
 await shot('dailyPanel','daily');
 await shot('modulePanel','modules');
 await shot('cachePanel','cache');
 console.log('cache',await ui('document.getElementById("cacheTotals").innerText'));
 await click('goEffects');await snap('ui2-effects');
 assert(await ui('document.getElementById("effectsPanel").open'));
 await go('modulePanel');await click('moduleEffects');await until(()=>settings.get('moduleEffects')===false);
 await click('goEffects');await until(()=>ui('document.getElementById("animationMode").disabled'));
 await go('modulePanel');await click('moduleEffects');await until(()=>settings.get('moduleEffects')===true);
 await click('goEffects');await until(()=>ui('!document.getElementById("animationMode").disabled'));
 await set('animationMode','assist');await until(()=>settings.get('animationMode')==='assist');
 await snap('ui2-assistmode');
 await set('animationMode','full');await until(()=>settings.get('animationMode')==='full');
 await until(()=>ui('!document.getElementById("animFullOptions").hidden'));
 await click('resetCategory');await until(()=>ui('document.getElementById("settingsDialog").open'));await click('dialogCancel');
 assert.equal(settings.get('animationMode'),'full');
 await click('resetCategory');await until(()=>ui('document.getElementById("settingsDialog").open'));await click('dialogAccept');
 await until(()=>settings.get('animationMode')==='off');
 await go('picturePanel');await set('gameRenderDensity','custom');
 await ui('document.getElementById("customRenderDensity").value="0.75";document.querySelector("#customRenderDensityForm button[type=submit]").click()');
 await until(()=>settings.get('gameRenderDensity')===0.75);
 await go('assistantPanel');await click('isolateMapPlayers');await until(()=>!settings.get('isolateMapPlayers'));
 await go('picturePanel');await click('resetCategory');await until(()=>ui('document.getElementById("settingsDialog").open'));await click('dialogAccept');
 await until(()=>settings.get('gameRenderDensity')==='auto');assert.equal(settings.get('isolateMapPlayers'),false);
 await ui('let q=document.getElementById("searchAll");q.value="卡顿";q.oninput()');
 await snap('ui2-search');
 await ui('Array.from(document.querySelectorAll("#deskResults button")).find(x=>x.textContent.includes("游戏帧率")).click()');
 assert(await ui('document.getElementById("picturePanel").open'));
 const routes=await ui("window.SettingsLayout.groups.flatMap(g=>g[4]||[g[0]])");
 const keys=await ui('Array.from(document.querySelectorAll("#deskMain>details"),n=>n.id)');
 assert(keys.every(k=>routes.includes(k)),keys.filter(k=>!routes.includes(k)).join(","));
 for(const width of [1020,810,600]){
   home.setSize(width,width===600?540:734);await new Promise(r=>setTimeout(r,180));
   for(const id of keys){
     await go(id);
     const errors=await ui('Array.from(document.querySelectorAll("#deskMain,#deskMain>details:not([hidden]),#deskMain>details:not([hidden])>.panel-content,#deskMain>details:not([hidden]) .setting-row,#roleRows,#subNav,#taskContext")).filter(el=>el.offsetWidth && el.scrollWidth>el.clientWidth+3).map(el=>el.id||el.htmlFor)');
     assert(!errors.length,JSON.stringify([width,id,errors]));
   }
 }
 await shot('picturePanel','compact');
 home.setSize(1020,748);await ui('window.easyIPC.invoke("set-setting","theme","dark").then(()=>true)');await shot('modulePanel','dark');
 console.log('PASS',keys.length,'sections',await stats());app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});

