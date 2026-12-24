'use strict';
const fs=require('fs'),path=require('path'),asar=require('asar'),crypto=require('crypto'),cp=require('child_process');
const dir=fs.mkdtempSync(path.resolve('.cache/update-probe-'));
console.log(dir);
(async()=>{
 const dist=path.join(dir,'dist'),res=path.join(dist,'resources'),exe=path.join(dist,'KeepTheFireLauncher-1.7.14-Test.exe');
 fs.cpSync('node_modules/electron/dist',dist,{recursive:true});
 fs.renameSync(path.join(dist,'electron.exe'),exe);
 fs.mkdirSync(path.join(res,'native'));
 fs.copyFileSync('resources/native/trial-updater.exe',path.join(res,'native/trial-updater.exe'));
 const keys=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const old=path.join(dir,'old'),next=path.join(dir,'next');
 for(const p of [old,next]){
   fs.mkdirSync(p);
   fs.writeFileSync(path.join(p,'package.json'),JSON.stringify({name:'keepthefirelauncher',main:'main.js',version:p===old?'1.7.14':'1.7.15'}));
 }
 fs.writeFileSync(path.join(next,'main.js'),"require('fs').writeFileSync(require('path').join(process.resourcesPath,'ok.txt'),require('./package.json').version);require('electron').app.exit()");
 const file=path.join(res,'fixture.bin');
 await asar.createPackage(next,file);
 fs.writeFileSync(file+'.sig',crypto.sign('sha256',require('../src/main/online-updates').message('1.7.15',fs.readFileSync(file)),keys.privateKey));
 for(const f of ['online-updates.js','update-check.js','install-trial.js'])fs.copyFileSync('src/main/'+f,path.join(old,f));
 fs.writeFileSync(path.join(old,'trial-public.pem'),keys.publicKey.export({type:'spki',format:'pem'}));
 fs.writeFileSync(path.join(old,'main.js'),`
 const {app}=require('electron'),fs=require('fs'),path=require('path');
 const file=path.join(process.resourcesPath,'fixture.bin');
 app.setPath('userData',path.dirname(process.resourcesPath));
 app.whenReady().then(async()=>{
 const updates=new(require('./online-updates').Updates)('1.7.14',async url=>fs.readFileSync(file+(url.endsWith('.sig')?'.sig':'')));
 updates.start();updates.result={latest:'1.7.15',ready:true};
 const options={app,games:new Set(),updates,version:'1.7.15',dialog:{showMessageBox:async()=>({response:0})},valid:()=>true};
 const stage=require('./install-trial').stage;
 if(await stage(options)!=='已取消安装')throw Error('cancel failed');
 options.dialog.showMessageBox=async()=>({response:1});
 await stage(options);
 }).catch(e=>{fs.writeFileSync(file+'.error',e.stack);app.exit(1);});`);
 await asar.createPackage(old,path.join(res,'app.asar'));
 const r=cp.spawnSync(exe,[],{env:{...process.env,KTF_INSTALL_PROBE:"1"},windowsHide:true,stdio:"ignore",timeout:15000,encoding:'utf8'});
 if(fs.existsSync(file+'.error'))throw Error(fs.readFileSync(file+'.error','utf8'));
 if(r.status!==0)throw Error(String(r.error||r.stderr));
 for(let n=0;n<80&&!fs.existsSync(path.join(res,'ok.txt'));n++)await new Promise(r=>setTimeout(r,100));
 if(fs.existsSync(path.join(res,"native/report.txt")))throw Error(fs.readFileSync(path.join(res,"native/report.txt"),"utf8"));
 const assert=require('assert');
 assert.equal(fs.readFileSync(path.join(res,'ok.txt'),'utf8'),'1.7.15');
 assert(fs.existsSync(path.join(res,'previous-trial.asar')));
 console.log('PASS isolated signed ASAR cancellation, replacement, backup, restart and version readback');
})().catch(e=>{console.error(e);process.exitCode=1;});
