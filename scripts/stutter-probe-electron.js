'use strict';
const {app,BrowserWindow}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'..');
const paths=require('../src/main/paths').initializePaths(app,path.join(root,'.cache/lag-ui-'+process.pid));
const settings=new (require('../src/main/settings').Settings)(paths.settings);
settings.set('h264Cache',false);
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
 await until(()=>ui('!!document.getElementById("lagMark")?.onclick'));
 await ui('window.deskPage("runtimePanel");document.getElementById("lagMark").click()');
 const file=path.join(paths.logs,'stutter.jsonl');
 await until(()=>fs.existsSync(file)&&fs.statSync(file).size);
 const row=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(row.reason,'manual');assert(row.samples[0].system.processes.length);
 for(const label of ['恢复诊断','暂停诊断']){
  await ui('document.getElementById("lagToggle").click()');
  await until(()=>ui('document.getElementById("lagToggle").textContent') .then(v=>v===label));
 }
 console.log('PASS manual marker, metrics, pause and resume');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
