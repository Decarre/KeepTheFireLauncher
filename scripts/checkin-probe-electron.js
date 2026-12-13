'use strict';
const {app,BrowserWindow,ipcMain}=require('electron');
const assert=require('assert'),path=require('path'),fs=require('fs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.cache/checkin-probe');
fs.mkdirSync(out,{recursive:true});
app.setPath('userData',out);
const resources=path.join(root,'dist/checkin-solo/win-unpacked/resources');
const src=path.join(resources,'app.asar/src');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let reports=0,launches=0;
const demo=fs.mkdtempSync(path.join(out,'example-'));
const checkin=require(path.join(src,'main/checkin'))(demo,()=>({
 async chooseRole(){return {area:'测试区',zone:'9',roleId:'33',name:'测试角色'};},
 async matchesAccount(){return true;},
 async load(){},close(){},async login(){return {name:'测试账号',balance:35};},
 async profile(){return this.login();},async calendar(){return {signed:true,days:7,today:new Date(Date.now()+28800000).toISOString().slice(0,10),next:{day:10,amount:20}};}
}),async()=>false);
ipcMain.handle('checkin',async(e,action,id)=>{
 if(action==='report')reports++;else launches++;
 return checkin(action,null,id);
});
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1180,height:800,show:false,webPreferences:{preload:path.join(src,'preload/bridge.js'),contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
 win.webContents.on('console-message',(_e,level,msg)=>{if(level>=2) console.error(msg);});
 await win.loadFile(path.join(src,'renderer/game.html'));
 const run=s=>win.webContents.executeJavaScript(s);
 const click=s=>run('document.querySelector('+JSON.stringify(s)+').click()');
 await run('document.getElementById("btn-daily").hidden=false');
 await click('#btn-checkin');
 const ready=async()=>{
  for(let i=0;i<80 && !await run('!!document.querySelector(".ci-switch")');i++)await wait(60);
  assert.strictEqual(await run('document.querySelectorAll(".ci-switch").length'),4);
 };
 await wait(200);
 assert.equal(await run('document.querySelectorAll(".ci-switch").length'),0);
 await click('.ci-open');await ready();
 assert.ok(await run('document.querySelector(".ci-log").clientHeight>100'));
 await wait(650);
 assert.ok(await run('document.querySelector(".ci-tasks").innerText.includes("再签 3 天")'));
 fs.writeFileSync(path.join(out,'native-panel.png'),(await win.webContents.capturePage()).resize({width:940}).toPNG());
 for(let i=0;i<5;i++) {
   for(let k=0;k<8;k++){
     for(const tab of ['history','stats','run'])await click('[data-page='+tab+']');
     await click('[data-page=stats]');await click('[data-page=history]');await click('[data-page=run]');
   }
   await click('.ci .daily-close');await click('#btn-checkin');
   await ready();
   assert.equal(win.getBrowserViews().length,0);
 }
 assert.equal(launches,1);
 for(let i=0;i<4;i++){await run('document.querySelectorAll(".ci-switch")['+i+'].click()');await wait(90);}
 await click('.ci-run');await wait(100);
 assert.equal(await run('document.querySelector(".ci-exchange").textContent'),'绑定角色');
 await click('.ci-exchange');await wait(250);
 assert.equal(await run('document.querySelector(".ci-exchange").textContent'),'抽完 3 次');
 assert.ok(await run('document.querySelector(".ci-notice").innerText.includes("未扣聚豆")'));
 fs.writeFileSync(path.join(out,'after-role.png'),(await win.webContents.capturePage()).resize({width:940}).toPNG());
 assert.equal(launches,7);
 await run('document.querySelector(".ci").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
 assert.ok(await run('!document.querySelector(".ci") && document.activeElement.id==="btn-checkin"'));
 const live=require(path.join(src,'main/checkin-session')).createSession(win,'d0000000000000000',{temporary:true,probe:true});
 try {
   await live.load();
   assert.equal((await live.calendar('query')).error,'login');
   assert.equal((await live.catalog()).cost,10);
   assert.ok((await live.login()).authorization);
   console.log('QQ authorization and catalog loaded');
 } finally {live.close();}
 console.log('CHECKIN PASS',reports,launches);app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
setTimeout(()=>app.exit(2),65000);

