'use strict';
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('fs'), path=require('path'), assert=require('assert');
const profile=fs.mkdtempSync(path.join(app.getPath('temp'),'hyol-ui-'));
app.setPath('userData',profile);
const src=path.resolve(process.argv[2]||'.','src');
const wait=n=>new Promise(resolve=>setTimeout(resolve,n));
const calls=[];
let simulateFailure=false;
const live=process.env.HYOL_PROBE_ROOT;
const addonLive=live && require(path.join(src,'main/hyol-addon')).createAddon(
  path.join(live,'resources/native/hyol-addon.exe'),live,{});
ipcMain.handle('checkin',async(e,a,input)=>{
  calls.push([a,input]);
  if(a==='open' && simulateFailure){await wait(250);return {error:'failed'};}
  if(a==='open' && addonLive){
    const t=Date.now(),result=await addonLive('open');
    console.log('live launch',result,Date.now()-t);
    return result;
  }
  return {version:'2.2.0',opened:true,same:true};
});
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  if(process.argv[3]){
    const {createAddon}=require(path.join(src,'main/hyol-addon'));
    const temp=fs.mkdtempSync(path.resolve('.cache','check-update-'));
    const addon=createAddon(path.resolve('resources/native/hyol-addon.exe'),temp,{showMessageBox:async()=>({response:1})});
    const result=await addon('update',{isDestroyed:()=>false},process.argv[3]);
    console.log(result);
    assert(result.updated);
    const file=path.join(temp,'addons/hyolhelper-desktop/hyolhelper-desktop.exe');
    console.log(require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
    fs.unlinkSync(file);
  }
  for(const [page,id,width] of [['launcher','openHyol',410],['game','btn-checkin',1100]]){
    const win=new BrowserWindow({show:false,width,height:550,webPreferences:{
      preload:path.join(src,'preload/bridge.js'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    await win.loadFile(path.join(src,'renderer',page+'.html'));
    const run=s=>win.webContents.executeJavaScript(s);
    await run('document.getElementById("'+id+'").click()');
    await wait(200);
    if(page==='game'){
      if(live)await wait(11500);
      assert.equal(calls.at ? calls.at(-1)[0] : calls[calls.length-1][0],'open');
      assert(await run('!document.querySelector("dialog.hyol")'));
      assert(await run('!document.querySelector(".hyol-status")'));
      simulateFailure=true;
      const before=calls.length;
      await run('document.querySelector("#btn-checkin").click();document.querySelector("#btn-checkin").click()');
      await wait(550);
      assert.equal(calls.length,before+1);
      assert(await run('!document.querySelector("dialog.hyol") && !!document.querySelector(".hyol-status")'));
      await run('document.querySelector("#btn-checkin").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true}))');
    }
    await wait(250);
    const metrics=await run('(()=>{const d=document.querySelector("dialog.hyol"),b=d.getBoundingClientRect();return [d.open,b.top,b.bottom,innerHeight,d.scrollWidth<=d.clientWidth]})()');
    console.log(page,metrics);
    assert(metrics[0] && metrics[1]>=0 && metrics[2]<=metrics[3] && metrics[4]);
    await run(String.raw`(()=>{const e=new Event("drop",{bubbles:true,cancelable:true});Object.defineProperty(e,"dataTransfer",{value:{files:[{path:"D:\\setup.exe"}]}});document.querySelector(".hy-drop").dispatchEvent(e)})()`);
    await wait(150);
    assert.deepStrictEqual(calls[calls.length-1],['update','D:\\setup.exe']);
    await run('document.querySelector(".hy-head button").click()');
    assert(await run('!document.querySelector("dialog.hyol")'));
    win.destroy();
  }
  console.log('PASS');
  app.exit(0);
}).catch(err=>{console.error(err);app.exit(1);});
