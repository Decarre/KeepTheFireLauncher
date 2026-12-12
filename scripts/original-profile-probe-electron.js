'use strict';
const {app,BrowserWindow,session,ipcMain}=require('electron');
const path=require('path'),fs=require('fs'),assert=require('assert');
const root=path.resolve(__dirname,'..'),base=process.argv.find(x=>x.startsWith('--probe-root=')).slice(13),restore=process.argv.includes('--restore');
if(path.dirname(base)!==path.join(root,'.cache')||!/^login-environment-\d+$/.test(path.basename(base)))throw new Error('Invalid isolated probe root');
const {initializePaths}=require('../src/main/paths'),{Vault}=require('../src/main/vault');
const {LoginEnvironments}=require('../src/main/login-environment');
const paths=initializePaths(app,base),file=path.join(paths.root,'qq-login-environments.enc');let manager,finished=false;
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);if(manager)manager.stop();console.log(JSON.stringify({phase:restore?'restore':'capture',passed:!error,...(error?{error:error.stack}:{sessionCookie:true,hostOnlyHttpOnly:true,storageBeforePageScript:true})}));console.log('LOGIN_ENVIRONMENT_PHASE:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Login environment probe timeout')),20000);
process.on('uncaughtException',finish);process.on('unhandledRejection',finish);
app.whenReady().then(async()=>{
  manager=new LoginEnvironments(new Vault(file));
  // Deliberately use a different, empty in-memory partition in each process.
  const partition=restore?manager.profileFor('12345678','884'):'persist:game-9-9-original';assert(partition);const ses=session.fromPartition(partition);manager.registerSession(ses,partition);
  ses.protocol.interceptBufferProtocol('https',(_request,done)=>done({mimeType:'text/html',data:Buffer.from(`<!doctype html><body><script>
    window.beforePage={local:localStorage.getItem('device'),session:sessionStorage.getItem('login')};
    localStorage.setItem('device','synthetic-device');sessionStorage.setItem('login','synthetic-selection');
    </script>`)}));
  const source=[
    {url:'https://huoying.qq.com/',domain:'.huoying.qq.com',name:'openid',value:'probe-openid',secure:true},
    {url:'https://huoying.qq.com/',domain:'.huoying.qq.com',name:'access_token',value:'probe-token',secure:true},
    {url:'https://graph.qq.com/oauth/',name:'device',value:'probe-http-only',secure:true,httpOnly:true,path:'/oauth/',sameSite:'strict'},
    {url:'https://ptlogin2.qq.com/',domain:'.ptlogin2.qq.com',name:'pt_guid_sig',value:'probe-sso-device',secure:true,expirationDate:Date.now()/1000+3600}
  ];
  if(restore){assert(!(await ses.cookies.get({})).some(c=>c.name==='access_token')); assert(await manager.restore(ses,'12345678'));}
  else for(const item of source)await ses.cookies.set(item);
  const win=new BrowserWindow({show:false,webPreferences:{partition,nodeIntegration:false,contextIsolation:false,preload:path.join(root,'src/preload/flash-quality.js'),additionalArguments:['--easylauncher-login-storage','--easylauncher-login-memory']}});
  ipcMain.on('restore-login-storage',(event,origin)=>{event.returnValue=event.sender===win.webContents?manager.storageFor(ses,origin):null;});
  let pendingStage=Promise.resolve();
  ipcMain.on('capture-login-storage',(event,origin,value,cookies)=>{event.returnValue=true;pendingStage=manager.stageStorage(event.sender,origin,value,cookies);});
  await win.loadURL('https://xui.ptlogin2.qq.com/');
  if(!restore)await win.webContents.executeJavaScript(`new Promise((resolve,reject)=>{const r=indexedDB.open('profile-proof',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onerror=()=>reject(Error('open'));r.onsuccess=()=>{const db=r.result,t=db.transaction('state','readwrite');t.objectStore('state').put('original-qq-profile','proof');t.oncomplete=()=>{db.close();resolve(true);};};})`);
  else assert.equal(await win.webContents.executeJavaScript(`new Promise((resolve,reject)=>{const r=indexedDB.open('profile-proof',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('state').objectStore('state').get('proof');q.onsuccess=()=>{db.close();resolve(q.result);};};r.onerror=()=>reject(Error('open'));})`),'original-qq-profile');
  await win.loadURL('https://huoying.qq.com/server/website/');
  if(!restore){
    assert.equal(manager.has('12345678'),false);
    await win.loadURL('https://game.huoying.qq.com/main.html?zone_id=884');await pendingStage;
    await manager.authorize(win.webContents,'12345678');manager.bindProfile(win.webContents,'12345678','884');
    assert(manager.logins['12345678'].storage['https://huoying.qq.com']);
  }
  else {
    const before=await win.webContents.executeJavaScript('window.beforePage');
    assert.deepEqual(before,{local:'synthetic-device',session:'synthetic-selection'});
    const cookies=await ses.cookies.get({});
    const access=cookies.find(c=>c.name==='access_token'),device=cookies.find(c=>c.name==='device');
    assert(access&&access.session&&!access.expirationDate);assert(device&&device.httpOnly&&device.hostOnly&&device.domain==='graph.qq.com'&&device.path==='/oauth/'&&device.sameSite==='strict');
    assert(cookies.some(c=>c.name==='pt_guid_sig'));
    assert.equal(await win.webContents.executeJavaScript('document.cookie.includes("probe-http-only")'),false);
  }
  assert(!fs.readFileSync(file,'utf8').includes('probe-token'));
  await manager.flush();finish();
}).catch(finish);
