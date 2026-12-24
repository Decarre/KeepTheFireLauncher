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
const dash=require('../src/main/role-dashboard'),create=dash.createDashboard;
dash.createDashboard=()=>{
 const d=create(),run=d.run;
 d.run=(op,...rest)=>op!=='list'?run(op,...rest):{windows:2,groups:[{id:'1',name:'主力分组'}],rows:['青岚','白露','星野'].map((name,i)=>({name,zone:['木叶一区','砂隐二区','雾隐三区'][i],state:i<2?'在线':'未启动',group:'1',window:i<2?1:null,available:true,task:['自动日常　6 / 12','等待限时活动','—'][i]}))};
 return d;
};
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
 await until(()=>ui('document.querySelectorAll(".roleRow").length===3 && document.querySelectorAll(".setting-row").length>10'));
 const snap=async name=>{
  await new Promise(r=>setTimeout(r,260));
  fs.writeFileSync(path.join(root,'.cache/'+name+'.png'),(await home.webContents.capturePage()).toPNG());
 };
 await ui('document.fonts.ready.then(()=>true)');
 await new Promise(r=>setTimeout(r,900));
 await snap('desk-home');
 const go=id=>ui('window.deskPage("'+id+'")');
 await go('roles');await snap('desk-roles');
 await go('preferencesPanel');await snap('desk-settings');
 await ui('let q=document.getElementById("searchAll");q.value="卡顿";q.oninput();document.querySelector("#deskResults button").click()');
 assert(await ui('document.getElementById("modulePanel").open'));
 await snap('desk-modules');
 for(const width of [1020,810,600]){
   home.setSize(width,width===600?540:734);await new Promise(r=>setTimeout(r,130));
   for(const id of await ui('Array.from(document.querySelectorAll("#rail button"),n=>n.dataset.page)')){
    await go(id);
    const errors=await ui('Array.from(document.querySelectorAll("#deskMain,#deskMain>details:not([hidden]),#deskMain>details:not([hidden])>.panel-content,#deskMain>details:not([hidden]) .setting-row,#roleRows")).filter(el=>el.offsetWidth && el.scrollWidth>el.clientWidth+3).map(el=>el.id||el.htmlFor)');
    assert(!errors.length,JSON.stringify([width,id,errors]));
   }
 }
 await go('home');await snap('desk-compact');
 home.setSize(1020,748);await ui('window.easyIPC.invoke("set-setting","theme","dark").then(()=>true)');await snap('desk-dark');
 await go('roles');await snap('desk-dark-roles');
 console.log('PASS dashboard');app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
