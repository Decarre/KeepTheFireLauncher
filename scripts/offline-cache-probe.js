const {app,BrowserWindow}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const {AnimationCache}=require('../src/main/animation-cache');
const {VisibilityResource}=require('../src/main/visibility-resource');
const {Settings}=require('../src/main/settings');
const root=path.resolve(process.argv[2]);
app.setPath('userData',fs.mkdtempSync(path.resolve(__dirname,'../.cache/offline-')));
app.whenReady().then(async()=>{
 const settings=new Settings(path.join(root,'settings.json'));
 const cache=new AnimationCache(root,settings,()=>{});cache.load();
 const win=new BrowserWindow({show:false,webPreferences:{partition:'memory',plugins:false,nodeIntegration:false,contextIsolation:true}});
 const wc=win.webContents;
 await win.loadURL('data:text/html,cache-test');
 wc.debugger.attach('1.3');
 await wc.debugger.sendCommand('Network.enable');
 await wc.debugger.sendCommand('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 const res=new VisibilityResource(wc,console.log,{animations:cache});await res.ready;
 const state={wanted:new Map(cache.records),roster:new Map(),seen:new Map()};
 cache.clients.set(wc.id,state);
 let ok=0;
 for(const item of cache.records.values()){
   state.release=item.release;
   const pass=await wc.executeJavaScript('fetch('+JSON.stringify(item.url)+',{mode:"no-cors",credentials:"omit"}).then(()=>true,()=>false)');
   if(pass)ok++;
 }
 console.log({requests:cache.records.size,ok,hits:cache.hits});
 assert(cache.hits>0);assert.equal(cache.hits,cache.records.size);assert.equal(ok,cache.hits);
 win.destroy();app.exit(0);
}).catch(e=>{console.error(e.message);app.exit(1)});
