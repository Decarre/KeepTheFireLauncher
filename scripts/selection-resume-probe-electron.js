'use strict';
const {app,BrowserWindow,session}=require('electron');
const path=require('path'),fs=require('fs'),assert=require('assert');
const root=path.resolve(__dirname,'..'),base=process.argv.find(x=>x.startsWith('--probe-root=')).slice(13),phase=process.argv.includes('--restore')?'restore':'capture';
if(path.dirname(base)!==path.join(root,'.cache')||!/^selection-resume-\d+$/.test(path.basename(base)))throw new Error('Invalid isolated probe root');
const {initializePaths}=require('../src/main/paths'),{Vault}=require('../src/main/vault'),{Accounts}=require('../src/main/accounts');
const {AccountLogin}=require('../src/main/account-login'),{SELECT}=require('../src/main/credentials'),{LoginEnvironments}=require('../src/main/login-environment');
const paths=initializePaths(app,base),vault=new Vault(paths.accounts);let accounts,controller,finished=false,entered=false;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<200;i++){if(await fn())return;await pause(40);}throw new Error('Timeout '+label);}
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);if(controller)controller.stop();console.log(JSON.stringify({phase,passed:!error,...(error?{error:error.stack}:{sessionCookiesRestored:true,selectionOnly:true,noGameNavigation:!entered})}));console.log('SELECTION_RESUME_PHASE:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Selection resume timeout')),20000);process.on('uncaughtException',finish);process.on('unhandledRejection',finish);
app.whenReady().then(async()=>{
 const environments=new LoginEnvironments(new Vault(path.join(paths.root,'qq-login-environments.enc')));accounts=new Accounts(vault,q=>environments.has(q));if(phase==='capture')accounts.save({qq:'12345678',zoneId:'1109'});const card=accounts.all()[0];assert(card);
 const partition='tab-1-selection-'+phase,ses=session.fromPartition(partition);
 ses.protocol.interceptBufferProtocol('https',(request,done)=>{
  const u=new URL(request.url);if(u.hostname==='game.huoying.qq.com')entered=true;
  const html=`<!doctype html><body><div id="server">1109</div><script>
  window.milo={cookie:{get:name=>{const item=document.cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));return item?decodeURIComponent(item.slice(name.length+1)):null;},set:(name,value,seconds,domain,path)=>{document.cookie=name+'='+encodeURIComponent(value)+';max-age='+seconds+';domain='+domain+';path='+path+';secure';}},serialize:o=>new URLSearchParams(o).toString(),unSerialize:s=>Object.fromEntries(new URLSearchParams(s))};
  window.JSON_server={1109:{sServerStatus:'1'}};window.LoginManager={getUserUin:()=>'',checkLogin:(ok,fail)=>milo.cookie.get('IED_LOG_INFO2_QC')?ok():fail()};
  window.selfSaveLoginServerId=zone=>({status:milo.cookie.get('access_token')==='session-only-token'?0:-1,uin:'12345678',openid:milo.cookie.get('openid'),access_token:milo.cookie.get('access_token')});
  window.QcGameLogin=zone=>{location.href='https://game.huoying.qq.com/main.html?zone_id='+zone;};window.loginNew=window.QcGameLogin;
  document.body.dataset.logged=milo.cookie.get('IED_LOG_INFO2_QC')?'true':'false';
  </script>`;
  done({mimeType:'text/html',data:Buffer.from(html)});
 });
 if(phase==='capture'){
  for(const [name,value]of [['openid','session-only-openid'],['access_token','session-only-token'],['appid','102045649']])await ses.cookies.set({url:SELECT,name,value,domain:'.huoying.qq.com',path:'/',secure:true});
 }else{
  assert.equal((await ses.cookies.get({})).length,0);assert(await environments.restore(ses,card.qq));
 }
 const token=(await ses.cookies.get({url:SELECT})).find(c=>c.name==='access_token');assert(token);assert.equal(token.session,true);assert.equal(token.expirationDate,undefined);
 const win=new BrowserWindow({show:false,webPreferences:{partition,nodeIntegration:false,contextIsolation:false}});await win.loadURL('about:blank');
 const contexts=new Set(),api=win.webContents.debugger;api.attach('1.3');api.on('message',(_,m,p)=>{if(m==='Runtime.executionContextCreated'&&p.context.auxData&&p.context.auxData.isDefault)contexts.add(p.context.id);if(m==='Runtime.executionContextDestroyed')contexts.delete(p.executionContextId);if(m==='Runtime.executionContextsCleared')contexts.clear();});await api.sendCommand('Runtime.enable');
 controller=new AccountLogin(win.webContents,{contexts},environments,()=>({qq:card.qq,zone:card.zoneId}),()=>{},()=>{});
 await win.loadURL(SELECT);
 await until(()=>environments.has(card.qq),'full environment saved before game');
 await until(()=>win.webContents.executeJavaScript('document.body.dataset.logged==="true"'),'logged selection restored');
 await pause(1100);assert.equal(win.webContents.getURL(),SELECT);assert.equal(entered,false);assert.equal(accounts.all().length,1);
 const stored=vault.read();assert.equal(stored.format,4);assert.equal(stored.logins,undefined);assert(environments.logins[card.qq].cookies.some(c=>c.name==='IED_LOG_INFO2_QC'));environments.stop();assert(!JSON.stringify(stored).includes('main.html'));
 assert(!fs.readFileSync(paths.accounts,'utf8').includes('session-only-token'));finish();
}).catch(finish);
