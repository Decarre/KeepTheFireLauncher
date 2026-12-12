'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {LoginEnvironments,cookieDetails}=require('../src/main/login-environment');
const {restoreStorage}=require('../src/preload/login-storage');
function fixture() {
  let data=[]; const vault={read:()=>data,write:value=>{data=JSON.parse(JSON.stringify(value));}};
  const cookies=new EventEmitter(); let items=[
    {name:'openid',value:'openid-test',domain:'.huoying.qq.com',path:'/',secure:true,session:true},
    {name:'access_token',value:'token-test',domain:'.huoying.qq.com',path:'/',secure:true,session:true},
    {name:'device',value:'device-test',domain:'.ptlogin2.qq.com',path:'/login',secure:true,httpOnly:true,sameSite:'lax'},
    {name:'unrelated',value:'no-copy',domain:'.example.com',path:'/'}];
  cookies.get=async filter=>items.filter(c=>!filter.url || /huoying/.test(c.domain));
  cookies.flushStore=async()=>{};
  const session={cookies,flushStorageData:()=>{}};
  const guest={session,isDestroyed:()=>false,getURL:()=> 'https://huoying.qq.com/server/website/',executeJavaScript:async()=>({local:[['device','test']],session:[['login','yes']]})};
  const manager=new LoginEnvironments(vault);
  return {manager,guest,vault,items};
}
test('full QQ environment retains session cookies, device cookies and login storage',async()=>{
  const {manager,guest,vault}=fixture(); await manager.authorize(guest,'12345678');
  const saved=vault.read().logins['12345678'];
  assert.equal(saved.cookies.length,3); assert(saved.cookies.some(c=>c.name==='device'&&c.httpOnly));
  const next=new LoginEnvironments(vault),writes=[];
  const session={cookies:{set:async item=>writes.push(item)}};
  assert(await next.restore(session,'12345678'));
  assert.equal(writes.length,3);assert(!('expirationDate' in writes.find(c=>c.name==='access_token')));
  assert.equal(writes.find(c=>c.name==='device').domain,'.ptlogin2.qq.com');
  assert.deepEqual(next.storageFor(session,'https://huoying.qq.com/'),{local:[['device','test']],session:[['login','yes']]});
  assert.equal(next.storageFor(session,'https://example.com/'),null);
  assert.equal(await next.restore(session,'87654321'),false);manager.stop();next.stop();
});
test('session semantics and host-only cookies are preserved; expired cookies are skipped',()=>{
  const c={name:'s',value:'x',domain:'graph.qq.com',hostOnly:true,path:'/oauth',httpOnly:true,secure:true};
  const details=cookieDetails(c);assert.equal(details.url,'https://graph.qq.com/oauth');assert(!('domain'in details));assert(!('expirationDate'in details));
  assert.equal(cookieDetails({...c,expirationDate:10},11),null);
  assert.equal(cookieDetails({...c,domain:'qq.com.attacker.test'}),null);
});
test('changing token without verified identity cannot overwrite a saved environment',async()=>{
  const {manager,guest,items,vault}=fixture();await manager.authorize(guest,'12345678');
  items.find(c=>c.name==='access_token').value='different-token';
  await manager.flush();assert.equal(vault.read().logins['12345678'].cookies.find(c=>c.name==='access_token').value,'token-test');
  items.find(c=>c.name==='access_token').value='token-test';
  manager.clear('12345678');await manager.authorize(guest,'12345678');await manager.flush();assert.equal(manager.has('12345678'),false);manager.stop();
});
test('storage restores before page scripts and never replaces fresh native values',()=>{
  const store=()=>{const data=new Map();return{getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,v)};};
  const page={location:{protocol:'https:',hostname:'huoying.qq.com',origin:'https://huoying.qq.com'},localStorage:store(),sessionStorage:store()};page.top=page;
  page.localStorage.setItem('device','fresh');
  restoreStorage({sendSync:()=>({local:[['device','old'],['saved','yes']],session:[['session','yes']]})},page);
  assert.equal(page.localStorage.getItem('device'),'fresh');assert.equal(page.localStorage.getItem('saved'),'yes');assert.equal(page.sessionStorage.getItem('session'),'yes');
});
test('failed environment deletion keeps the saved snapshot available',async()=>{
  const {manager,guest,vault}=fixture();await manager.authorize(guest,'12345678');
  vault.write=()=>{throw new Error('disk full');};
  assert.throws(()=>manager.clear('12345678'));assert(manager.has('12345678'));
  assert(manager.matches('12345678',await guest.session.cookies.get({url:'https://huoying.qq.com/'})));manager.stop();
});
test('reopening a closed zone refreshes its stale session from the latest QQ environment',async()=>{
  const {manager,guest,items,vault}=fixture();let closed=false;guest.isDestroyed=()=>closed;
  await manager.authorize(guest,'12345678');closed=true;
  // Another zone has completed a newer official QQ authorization.
  const latest=JSON.parse(JSON.stringify(vault.read().logins['12345678']));
  latest.cookies.find(c=>c.name==='access_token').value='latest-token';
  latest.pair=require('../src/main/login-environment').authPair(latest.cookies);manager.logins['12345678']=latest;
  const writes=[];guest.session.cookies.remove=async(url,name)=>{const i=items.findIndex(c=>c.name===name&&url.includes(c.domain.replace(/^\./,'')));if(i>=0)items.splice(i,1);};
  guest.session.cookies.set=async item=>{writes.push(item);items.push({...item,domain:item.domain||new URL(item.url).hostname});};
  assert(await manager.restore(guest.session,'12345678'));
  assert(writes.some(c=>c.name==='access_token'&&c.value==='latest-token'));
  assert(!items.some(c=>c.name==='access_token'&&c.value==='token-test'));manager.stop();
});
test('restoring another tab never rewrites the cookies of a live game',async()=>{
  const {manager,guest}=fixture();await manager.authorize(guest,'12345678');
  guest.session.cookies.set=async()=>{throw Error('must not write into a live game');};
  guest.session.cookies.remove=async()=>{throw Error('must not clear a live game');};
  assert(await manager.restore(guest.session,'12345678'));manager.stop();
});
test('first manual login stages selection storage in memory until the QQ player is authenticated',async()=>{
  const {manager,guest,vault,items}=fixture(),storage={local:[['login-device','first-login']],session:[['selection','yes']]};
  assert(await manager.stageStorage(guest,'https://huoying.qq.com',storage,items));assert.deepEqual(vault.read(),[]);
  guest.getURL=()=> 'https://game.huoying.qq.com/main.html?zone_id=884';
  await manager.authorize(guest,'12345678');assert.deepEqual(vault.read().logins['12345678'].storage['https://huoying.qq.com'],storage);
  assert.equal(await manager.stageStorage(guest,'https://huoying.qq.com',storage,[{name:'openid',value:'wrong'},{name:'access_token',value:'wrong'}]),false);
  manager.stop();
});

test('confirmed native profiles are recorded per zone and survive vault reload',async()=>{
 const {manager,guest,vault}=fixture();manager.registerSession(guest.session,'persist:game-1-1-original');await manager.authorize(guest,'12345678');
 assert(manager.bindProfile(guest,'12345678','884'));assert.equal(new LoginEnvironments(vault).profileFor('12345678','884'),'persist:game-1-1-original');
 assert.equal(manager.profileFor('87654321','884'),null);assert.equal(manager.profileFor('12345678','883'),null);
 manager.bindProfile(guest,'12345678','883');assert.equal(manager.profileFor('12345678','884'),null);assert.equal(manager.profileFor('12345678','883'),'persist:game-1-1-original');manager.stop();
});


test('hall identity recovery keeps verified p_uin scope and deadline without inventing tickets',()=>{
 const {hallIdentityCookie}=require('../src/main/login-environment');
 const expires=Date.now()/1000+600;
 const cookies=[{name:'p_uin',value:'o012345678',domain:'.minigame.qq.com',path:'/',secure:true,expirationDate:expires},
 {name:'p_skey',value:'signed-hall-ticket',domain:'.minigame.qq.com',path:'/',secure:true}];
 const before=JSON.stringify(cookies),identity=hallIdentityCookie(cookies,'12345678');
 assert.equal(identity.name,'uin');assert.equal(identity.value,'o012345678');assert.equal(identity.domain,'.minigame.qq.com');assert.equal(identity.expirationDate,expires);
 assert.equal(JSON.stringify(cookies),before);assert.equal(hallIdentityCookie(cookies,'87654321'),null);
 assert.equal(hallIdentityCookie(cookies.slice(0,1),'12345678'),null);
 assert.equal(hallIdentityCookie(cookies.map(c=>({...c,expirationDate:1})),'12345678'),null);
 assert.equal(hallIdentityCookie(cookies.map(c=>({...c,domain:'.qq.com'})),'12345678'),null);
 for(const value of ['o87654321','o12345678'])assert.equal(hallIdentityCookie([...cookies,{...cookies[0],name:'uin',value}],'12345678'),null);
});

test('only hall entry restores its identifier and live game cookies stay untouched',async()=>{
 const {manager,guest,items}=fixture();
 items.push({name:'p_uin',value:'o12345678',domain:'.minigame.qq.com',path:'/',secure:true},
 {name:'p_skey',value:'signed-hall-ticket',domain:'.minigame.qq.com',path:'/',secure:true});
 await manager.authorize(guest,'12345678');
 function target(){const cookies=[];return {items:cookies,cookies:{get:async()=>cookies,set:async c=>cookies.push({...c}),flushStore:async()=>{}},flushStorageData:()=>{}};}
 const hall=target(),official=target();
 await manager.restore(hall,'12345678',{entry:'qqgame'});assert(hall.items.some(c=>c.name==='uin'&&c.domain==='.minigame.qq.com'));
 await manager.restore(official,'12345678',{entry:'official'});assert(!official.items.some(c=>c.name==='uin'));
 guest.session.cookies.set=async()=>assert.fail('must not change a live session');
 await manager.restore(guest.session,'12345678',{entry:'qqgame'});manager.stop();
});
