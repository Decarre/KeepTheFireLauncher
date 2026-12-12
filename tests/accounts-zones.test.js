 'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const {Accounts}=require('../src/main/accounts');
const {SELECT,normalizeUin,gameLocation,captureTicket,prepareTicket}=require('../src/main/credentials');
const {attachLoginMemory}=require('../src/main/game-runtime');
const {AccountLogin,readSelection}=require('../src/main/account-login');
const {LoginEnvironments}=require('../src/main/login-environment');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function store(initial=[]){let data=initial,backups=0;const vault={read:()=>data,write:value=>{data=JSON.parse(JSON.stringify(value));},backup:()=>backups++};return{accounts:new Accounts(vault),vault,raw:()=>data,backups:()=>backups};}
const cookies=(qq='12345678')=>['uin','openid','access_token','appid'].map(name=>({name,value:name==='uin'?'o'+qq:name==='appid'?'102045649':name+'-'+qq,domain:'.huoying.qq.com',path:'/',secure:true}));
test('card warning uses the earliest explicit identity cookie expiry and stays launchable', () => {
  const now = Date.now() / 1000;
  const s = store({format:4, accounts:[{id:'card',qq:'12345678',zoneId:'884'}], passwords:{},
    qqLogins:{'12345678':{cookies:[]}}});
  const ticket = s.accounts.loginFor('12345678');
  const view = () => s.accounts.all()[0];
  ticket.cookies = [
    {name:'openid'}, {name:'access_token',expirationDate:0}, {name:'uin',expirationDate:NaN},
    {name:'skey',expirationDate:now-100}
  ];
  assert.equal(view().loginStatus,'saved');
  assert.equal(view().loginExpiresAt,0);
  ticket.cookies = [
    {name:'openid',expirationDate:now+100},
    {name:'access_token',expirationDate:now+200},
    {name:'uin',expirationDate:now+50}
  ];
  const future = view();
  assert.equal(future.loginExpiresAt,now+50);
  assert.equal(future.loginStatus,'saved');
  ticket.cookies[1].expirationDate=now-1;
  assert.equal(view().loginStatus,'possibly-expired');
  assert.equal(view().loginSaved,true);
  const fs=require('fs'),path=require('path');
  const context=vm.createContext({window:{},Date:{now:()=>future.loginExpiresAt*1000}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/renderer/account-cards.js'),'utf8'),context);
  const html=context.window.EasyAccountCards.html([future]);
  assert(html.includes('credential-dot possibly-expired'));
  assert(html.includes('凭证可能失效'));
  assert(!html.includes(' disabled'));
  s.accounts.qqLogins={};
  assert.equal(view().loginStatus,'missing');
});
test('account groups migrate existing cards and keep an ordered default for newly detected roles', () => {
  const s = store({ format: 4, accounts: [{ id:'old', qq:'12345678', zoneId:'883', lastZoneId:'883', zoneName:'' }], passwords: {} });
  const a = s.accounts;
  const first = a.groups[0];
  assert.equal(a.find('old').groupId, first.id);
  a.updateGroup('rename', { groupId:first.id, name:'老角色' });
  a.updateGroup('create', { name:'新角色' });
  const second = a.groups[1];
  assert.throws(() => a.updateGroup('create', { groupId:second.id, name:' 新角色 ' }), /已存在/);
  assert.throws(() => a.updateGroup('rename', { groupId:first.id, name:'新角色' }), /已存在/);
  assert.throws(() => a.updateGroup('delete', { groupId:first.id }), /还有角色/);
  a.updateGroup('reorder', { ids:[second.id, first.id] });
  a.rememberLogin('12345678', '884', '884区');
  a.rememberLogin('23456789', '884', '884区');
  const card = a.findZone('12345678', '884');
  const other = a.findZone('23456789', '884');
  assert.equal(card.groupId, second.id);
  assert.equal(a.find('old').groupId, first.id);
  assert.throws(() => a.reorderGroupCards(second.id, ['old', other.id]), /组内角色/);
  a.reorderGroupCards(second.id, [other.id, card.id]);
  a.updateGroup('move', { accountId:'old', groupId:second.id });
  a.updateGroup('delete', { groupId:first.id });
  const reopened = new Accounts(s.vault);
  assert.deepEqual(reopened.groups.map(group => group.name), ['新角色']);
  assert.deepEqual(reopened.all().map(account => account.id), [other.id, card.id, 'old']);
  assert(reopened.all().every(account => account.groupId === second.id));
});
test('legacy grouped accounts split in stable order; active vault discards token snapshots after encrypted backup',()=>{
 const s=store([{id:'old',qq:'12345678',qqPwd:'secret',windowName:'alias',lastZoneId:'884',credentials:{883:{zone_name:'883区'},884:{zone_name:'884区',skey:'obsolete-token'}}}]);
 assert.deepEqual(s.accounts.all().map(a=>a.zoneId),['884','883']);assert.equal(s.accounts.all()[0].id,'old');assert(s.accounts.all().every(a=>a.qqPwd==='secret'&&a.windowName==='alias'));
 assert.equal(s.raw().format,4);assert.equal(s.raw().logins,undefined);assert(!JSON.stringify(s.raw()).includes('obsolete-token'));assert.equal(s.backups(),1);new Accounts(s.vault);assert.equal(s.backups(),1);
});
test('failed migration preserves original account data; malformed records are not overwritten',()=>{
 const original={format:2,accounts:[{id:'a',qq:'12345678',zoneId:'883'}],passwords:{12345678:'pw'},logins:{12345678:{token:'old'}}};const before=JSON.stringify(original);
 assert.throws(()=>new Accounts({read:()=>original,write:()=>{throw Error('disk full');},backup:()=>{}}));assert.equal(JSON.stringify(original),before);
 assert.throws(()=>store({format:3,accounts:[],passwords:[] }));
});
test('per-card credentials migrate into a single usable QQ credential with an encrypted backup', () => {
  const qq = '12345678';
  const card = (zoneId, rejected) => ({ id: zoneId, qq, zoneId, directLogin: {
    url: 'https://game.huoying.qq.com/main.html?sFrom=qqgame&sServerID=' + zoneId,
    skey: zoneId, cookies: [], expiresAt: 0, rejected
  } });
  const s = store({ format: 3, accounts: [card('883', true), card('884', false)], passwords: {} });
  assert.equal(s.backups(), 1);
  assert.equal(s.accounts.loginFor(qq).skey, '884');
  assert.equal(s.accounts.loginFor(qq).url, undefined);
  assert(s.raw().accounts.every(a => !Object.hasOwn(a, 'directLogin')));
  assert(s.accounts.all().every(a => a.loginSaved));
  new Accounts(s.vault);
  assert.equal(s.backups(), 1);
});
test('shared login status comes only from the environment store; account metadata never carries tokens',()=>{
 const s=store(),a=s.accounts.save({qq:'12345678',zoneId:'883'}),b=s.accounts.save({qq:a.qq,zoneId:'884'});const saved=new Set([a.qq]);
 const accounts=new Accounts(s.vault,q=>saved.has(q));assert(accounts.all().every(a=>a.loginStatus==='saved'&&a.loginSaved));saved.clear();assert(accounts.all().every(a=>a.loginStatus==='missing'&&!a.loginSaved));
 accounts.save({id:b.id,zoneId:'1109'});accounts.reorder([b.id,a.id]);assert.equal(accounts.pick(a.id).zoneId,'883');assert.equal(accounts.pick(a.id).credential,undefined);assert.equal(s.raw().logins,undefined);assert.throws(()=>accounts.reorder([a.id,a.id]));
});
test('QQ identity normalization and exact official game scope reject lookalike hosts',()=>{
 assert.equal(normalizeUin('o00012345678'),'12345678');assert.equal(gameLocation('https://game.huoying.qq.com/main.html?zone_id=884').zone,'884');assert.equal(gameLocation('https://game.huoying.qq.com.evil/main.html?zone_id=884'),null);
});
test('direct login restores a session ticket but uses native cookies when the ticket expires or is rejected', async () => {
  const s = store();
  const qq = '12345678';
  const url = 'https://game.huoying.qq.com/main.html?sServerID=883&sFrom=website';
  const hall = 'https://minigame.qq.com/plat/social_hall/app_frame/?appid=10190';
  const ticket = captureTicket(url, qq, [...cookies(),
    { name: 'skey', value: 'game-ticket', domain: '.huoying.qq.com', httpOnly: true },
    { name: 'p_uin', value: 'o87654321', domain: '.qq.com' },
    { name: 'p_skey', value: 'foreign-ticket', domain: 'qq.com.example.org' }
  ]);
  assert(ticket);
  s.accounts.rememberLogin(qq, '883', '', ticket);
  s.accounts.rememberLogin(qq, '884', '');
  const cards = new Accounts(s.vault);
  const [first, second] = cards.all();
  assert.equal(first.loginSaved, true);
  assert.equal(second.loginSaved, true);
  assert(!JSON.stringify(first).includes('game-ticket'));
  assert(!JSON.stringify(s.raw()).includes('foreign-ticket'));
  const written = [];
  const session = { cookies: { set: async cookie => written.push(cookie) } };
  const stored = cards.find(first.id);
  const shared = cards.loginFor(qq);
  const direct = 'https://game.huoying.qq.com/main.html?sFrom=website&zone_id=883&sServerName=883&sServerID=883';
  assert.deepEqual(await prepareTicket(session, stored, shared, hall), { url: hall });
  const hallTicket = { ...shared, entry: { ...shared.entry, source: 'qqgame' } };
  assert.deepEqual(await prepareTicket(session, stored, hallTicket, SELECT), { url: SELECT });
  assert.deepEqual(written, []);
  assert.deepEqual(await prepareTicket(session, stored, hallTicket, hall, true), { url: direct.replace('website', 'qqgame'), revision: null });
  assert.deepEqual(await prepareTicket(session, stored, shared, SELECT), { url: direct, revision: shared.revision });
  const skey = written.find(cookie => cookie.name === 'skey' && cookie.domain === '.huoying.qq.com');
  assert(skey.httpOnly);
  assert.equal(skey.expirationDate, undefined);
  assert(written.every(cookie => cookie.value !== 'o87654321'));
  written.length = 0;
  const expired = { ...shared, expiresAt: 1 };
  assert.deepEqual(await prepareTicket(session, stored, expired, SELECT), { url: direct, revision: null });
  assert.deepEqual(await prepareTicket(session, stored, shared, SELECT, true), { url: direct, revision: null });
  assert.equal(cards.rejectLogin(first.id, 'previous-revision'), false);
  assert.equal(cards.rejectLogin(first.id, shared.revision), true);
  assert.deepEqual(await prepareTicket(session, stored, cards.loginFor(qq), SELECT), { url: direct, revision: null });
  assert.deepEqual(written, []);
  assert(cards.clearLogin(first.id, '883'));
  assert.deepEqual(await prepareTicket(session, stored, cards.loginFor(qq), SELECT), { url: SELECT });
});
function captureFixture(s,raw,confirm=()=>true,expected=()=>null,onAuthenticated){const guest=new EventEmitter();guest.isDestroyed=()=>false;guest.session={cookies:{get:async()=>raw}};attachLoginMemory(guest,s.accounts,()=>{},()=>{},expected,{confirmLogin:confirm,onAuthenticated,delay:2,retryDelay:5,maxAttempts:20});return guest;}
test('a confirmed login replaces the shared QQ credential and cards supply their own target zone', async t => {
  const s = store();
  const qq = '12345678';
  const firstUrl = 'https://game.huoying.qq.com/main.html?sServerID=883&sFrom=website';
  const secondUrl = 'https://game.huoying.qq.com/main.html?sServerID=884&sFrom=qqgame';
  const firstTicket = captureTicket(firstUrl, qq, [...cookies(qq), { name: 'skey', value: 'first', domain: '.qq.com' }]);
  s.accounts.rememberLogin(qq, '883', '', firstTicket);
  const first = s.accounts.all()[0];
  const oldRevision = s.accounts.loginFor(qq).revision;
  const sibling = s.accounts.save({ qq, zoneId: '1109', password: 'test-password' });
  const otherQQ = '87654321';
  const otherTicket = captureTicket(firstUrl, otherQQ, [...cookies(otherQQ), { name: 'skey', value: 'other', domain: '.qq.com' }]);
  s.accounts.rememberLogin(otherQQ, '883', '', otherTicket);

  const newCookie = { name: 'skey', value: 'second', domain: '.qq.com', expirationDate: Date.now() / 1000 + 3600 };
  const guest = captureFixture(s, [...cookies(qq), newCookie]);
  t.after(() => guest.emit('destroyed'));
  guest.emit('did-navigate', {}, secondUrl);
  for (let i = 0; i < 20 && !s.accounts.all().some(card => card.zoneId === '884'); i++) await pause(5);

  const reloaded = new Accounts(s.vault);
  const updated = reloaded.loginFor(qq);
  const second = reloaded.all().find(card => card.zoneId === '884');
  assert(second);
  assert.equal(Object.keys(s.raw().qqLogins).length, 2);
  assert(s.raw().accounts.every(card => !Object.hasOwn(card, 'directLogin')));
  assert.equal(updated.url, undefined);
  const hall = 'https://minigame.qq.com/plat/social_hall/app_frame/?appid=10190';
  for (const card of [first, second, sibling]) {
    const plan = await prepareTicket(null, card, updated, hall, true);
    assert.equal(gameLocation(plan.url).zone, card.zoneId);
    assert.equal(new URL(plan.url).searchParams.get('sFrom'), 'qqgame');
  }
  assert.equal(updated.skey, 'second');
  assert.equal(updated.expiresAt, newCookie.expirationDate);
  assert.equal(reloaded.rejectLogin(first.id, oldRevision), false);
  assert.equal(reloaded.loginFor(otherQQ).skey, 'other');
  assert(reloaded.clearLogin(first.id, first.zoneId));
  assert(reloaded.all().filter(card => card.qq === qq).every(card => !card.loginSaved));
  assert.equal(reloaded.pick(sibling.id).qqPwd, 'test-password');
  reloaded.rememberLogin(qq, '883', '', firstTicket);
  reloaded.remove(first.id);
  reloaded.remove(second.id);
  assert(reloaded.loginFor(qq));
  reloaded.remove(sibling.id);
  assert.equal(reloaded.loginFor(qq), undefined);
  assert.equal(s.raw().passwords[qq], undefined);
  assert.equal(reloaded.loginFor(otherQQ).skey, 'other');
});
test('only authenticated game models register cards; another QQ cannot overwrite the bound identity',async t=>{
 const s=store(),confirmed=[];let ready=false;const notify=(qq,zone)=>confirmed.push([qq,zone]);
 const guest=captureFixture(s,cookies(),()=>ready,undefined,notify);t.after(()=>guest.emit('destroyed'));
 guest.emit('did-navigate',{},'https://game.huoying.qq.com/main.html?zone_id=1109');await pause(20);assert.equal(s.accounts.all().length,0);assert.deepEqual(confirmed,[]);
 ready=true;await pause(35);assert.equal(s.accounts.all()[0].zoneId,'1109');assert.equal(s.raw().logins,undefined);
 const other=captureFixture(s,cookies('87654321'),()=>true,()=>({qq:'12345678'}),notify);t.after(()=>other.emit('destroyed'));other.emit('did-navigate',{},'https://game.huoying.qq.com/main.html?zone_id=884');await pause(25);assert.equal(s.accounts.all().length,1);
 assert.deepEqual(confirmed,[['12345678','1109']]);
});
test('same QQ can manually select another zone; navigation cancels pending account captures',async t=>{
 const s=store(),guest=captureFixture(s,cookies(),()=>true,()=>({qq:'12345678',zone:'883'}));t.after(()=>guest.emit('destroyed'));guest.emit('did-navigate',{},'https://game.huoying.qq.com/main.html?zone_id=884');await pause(25);assert.equal(s.accounts.all()[0].zoneId,'884');
 let resolve;const pending=new EventEmitter();pending.isDestroyed=()=>false;pending.session={cookies:{get:()=>new Promise(r=>resolve=r)}};attachLoginMemory(pending,s.accounts,()=>{},()=>{},()=>null,{confirmLogin:()=>true,delay:1});t.after(()=>pending.emit('destroyed'));pending.emit('did-navigate',{},'https://game.huoying.qq.com/main.html?zone_id=1109');await pause(10);pending.emit('did-start-navigation',{},SELECT,false,true);resolve(cookies());await pause(10);assert.equal(s.accounts.all().length,1);
});
test('shared password updates every existing/new zone and survives metadata-only edits, reordering and reload',()=>{
  const s=store(),a=s.accounts.save({qq:'12345678',zoneId:'883',password:'first'}),b=s.accounts.save({qq:a.qq,zoneId:'884'}),other=s.accounts.save({qq:'87654321',zoneId:'883',password:'separate'});
  assert.equal(b.qqPwd,'first');
  s.accounts.save({id:b.id,password:'updated',windowName:'alias-884'});
  assert(s.accounts.all().filter(a=>a.qq==='12345678').every(a=>a.qqPwd==='updated'));
  assert.equal(s.accounts.pick(other.id).qqPwd,'separate');assert.equal(s.accounts.pick(a.id).windowName,'');
  s.accounts.save({id:a.id,windowName:'alias-883'});s.accounts.save({id:b.id,zoneId:'1109'});
  assert.equal(s.accounts.pick(a.id).qqPwd,'updated');assert.equal(s.accounts.pick(b.id).qqPwd,'updated');
  s.accounts.rememberLogin(a.qq,'1111','1111区');assert(s.accounts.all().filter(c=>c.qq===a.qq).every(c=>c.qqPwd==='updated'));
  assert.equal(s.raw().passwords[a.qq],'updated');assert(s.raw().accounts.every(c=>!Object.hasOwn(c,'qqPwd')));
  s.accounts.reorder(s.accounts.all().map(c=>c.id).reverse());assert(new Accounts(s.vault).all().filter(c=>c.qq===a.qq).every(c=>c.qqPwd==='updated'));
});
test('changing QQ uses only destination shared password and removing final card removes its password',()=>{
  const s=store(),a=s.accounts.save({qq:'12345678',zoneId:'883',password:'old-QQ'}),b=s.accounts.save({qq:'87654321',zoneId:'884',password:'destination-QQ'});
  s.accounts.save({id:a.id,qq:b.qq});assert.equal(s.accounts.pick(a.id).qqPwd,'destination-QQ');assert.equal(s.raw().passwords['12345678'],undefined);
  assert.equal(s.accounts.pick(b.id).qqPwd,'destination-QQ');
  s.accounts.remove(a.id);assert.equal(s.accounts.pick(b.id).qqPwd,'destination-QQ');
  s.accounts.save({id:b.id,qq:'22223333'});assert.equal(s.accounts.pick(b.id).qqPwd,'');assert.equal(s.raw().passwords['87654321'],undefined);
  s.accounts.save({id:b.id,password:'new'});s.accounts.remove(b.id);assert.deepEqual(s.raw().passwords,{});
});
test('existing format-2 card passwords migrate with backup, deterministic conflicts and removed legacy tokens',()=>{
  const old={format:2,accounts:[{id:'a',qq:'12345678',zoneId:'883',qqPwd:''},{id:'b',qq:'12345678',zoneId:'884',qqPwd:'first-nonempty'},{id:'c',qq:'12345678',zoneId:'1109',qqPwd:'conflicting'}],logins:{12345678:{cookies:[{name:'access_token',value:'obsolete-token'}]}}};
  const original=JSON.stringify(old),s=store(old);assert.equal(JSON.stringify(old),original);assert.equal(s.backups(),1);
  assert.equal(s.raw().passwords['12345678'],'first-nonempty');assert.equal(s.raw().logins,undefined);assert.deepEqual(s.accounts.all().map(a=>a.id),['a','b','c']);
  new Accounts(s.vault);assert.equal(s.backups(),1);
  const canonical=store({...old,passwords:{12345678:'already-shared'}});assert.equal(canonical.accounts.pick('b').qqPwd,'already-shared');
});
test('failed shared-password write keeps previous passwords in memory and on disk',()=>{
  const s=store(),a=s.accounts.save({qq:'12345678',zoneId:'883',password:'previous'});const before=JSON.stringify(s.raw());
  s.vault.write=()=>{throw new Error('disk full');};assert.throws(()=>s.accounts.save({id:a.id,password:'must-not-commit'}));
  assert.equal(s.accounts.pick(a.id).qqPwd,'previous');assert.equal(JSON.stringify(s.raw()),before);
});

test('explicit empty password removes shared password for every zone and stays removed after reload',()=>{
  const s=store(),a=s.accounts.save({qq:'12345678',zoneId:'883',password:'saved'}),b=s.accounts.save({qq:a.qq,zoneId:'884'}),other=s.accounts.save({qq:'87654321',zoneId:'883',password:'other'});
  s.accounts.save({id:b.id,password:''});
  assert.equal(s.accounts.pick(a.id).qqPwd,'');assert.equal(s.accounts.pick(b.id).qqPwd,'');assert.equal(s.raw().passwords[a.qq],undefined);assert.equal(s.accounts.pick(other.id).qqPwd,'other');
  assert(new Accounts(s.vault).all().filter(c=>c.qq===a.qq).every(c=>c.qqPwd===''));
});
function selectionFixture(qq='12345678') {
  const values={openid:'verified-openid',access_token:'verified-token',appid:'102045649',acctype:'qc'},writes=[];let auth=0,game=0;
  const w={milo:{cookie:{get:name=>values[name]||null,set:(name,value,seconds)=>{values[name]=value;writes.push({name,seconds});}},serialize:o=>new URLSearchParams(o).toString(),unSerialize:s=>Object.fromEntries(new URLSearchParams(s))},JSON_server:{1109:{sServerStatus:'1'}},LoginManager:{checkLogin:ok=>ok(),getUserUin:()=>''}};
  w.selfSaveLoginServerId=()=>{auth++;return{status:0,uin:qq,openid:values.openid,access_token:values.access_token};};w.QcGameLogin=()=>game++;
  const context=vm.createContext({window:w,location:{protocol:'https:',hostname:'huoying.qq.com',port:'',pathname:'/server/website/'},Date,Number});
  const run=verb=>JSON.parse(JSON.stringify(vm.runInContext('('+readSelection.toString()+')("1109",'+JSON.stringify(verb)+',"12345678","qq-connect")',context)));
  const jar=()=>Object.entries(values).map(([name,value])=>({name,value,domain:'.huoying.qq.com',path:'/',secure:true,...(name==='IED_LOG_INFO2_QC'?{expirationDate:Date.now()/1000+600}:{})}));
  return{run,jar,stats:()=>({auth,game}),writes,values};
}
test('selection-only login verifies numeric QQ without entering game and builds display state only after verification',()=>{
  const f=selectionFixture();assert.equal(f.run('verify').status,'login-verified');assert.deepEqual(f.stats(),{auth:1,game:0});
  assert.equal(f.run('restore-selection').reload,true);assert.equal(f.run('restore-selection').status,'selection-ready');assert.deepEqual(f.stats(),{auth:1,game:0});
  assert.equal(f.writes.length,1);assert.equal(f.writes[0].name,'IED_LOG_INFO2_QC');assert.equal(f.writes[0].seconds,600);
  const wrong=selectionFixture('87654321');assert.equal(wrong.run('restore-selection').status,'identity-mismatch');assert.equal(wrong.writes.length,0);assert.equal(wrong.stats().game,0);
});
test('selection identity verification rejects a mismatched official authorization response',()=>{
  const fields={openid:'own-openid',access_token:'own-token'};
  for(const result of [{status:-1},{status:0,uin:'12345678',openid:'different-openid',access_token:'own-token'},{status:0,uin:'12345678',openid:'own-openid',access_token:'different-token'}]){
    const window={milo:{cookie:{get:key=>fields[key]}},JSON_server:{1109:{sServerStatus:'1'}},selfSaveLoginServerId:()=>result};
    const context=vm.createContext({window,location:{protocol:'https:',hostname:'huoying.qq.com',port:'',pathname:'/server/website/'}});
    const state=vm.runInContext('('+readSelection.toString()+')("1109","verify","12345678","qq-connect")',context);
    assert.notEqual(state.status,'login-verified');
  }
});
test('official card entry runs once and checks QQ and authorization before creating a game session',()=>{
  function fixture({qq='12345678',token='own-token',status=0,maintenance=false}={}){
    let requests=0,games=0;
    const fields={openid:'own-openid',access_token:'own-token'};
    const original=()=>{requests++;return{status,uin:qq,openid:fields.openid,access_token:token};};
    const window={milo:{cookie:{get:key=>fields[key]}},JSON_server:{884:{sServerStatus:maintenance?'0':'1'}},selfSaveLoginServerId:original};
    window.QcGameLogin=zone=>{assert.equal(zone,884);const response=window.selfSaveLoginServerId(zone);if(response&&response.status===0)games++;};
    const context=vm.createContext({window,location:{protocol:'https:',hostname:'huoying.qq.com',port:'',pathname:'/server/website/'}});
    return{window,original,run:()=>vm.runInContext('('+readSelection.toString()+')("884","enter","12345678","qq-connect")',context),stats:()=>({requests,games})};
  }
  const good=fixture();assert.equal(good.run().status,'enter-requested');good.run();assert.deepEqual(good.stats(),{requests:1,games:1});assert.equal(good.window.selfSaveLoginServerId,good.original);
  for(const options of [{qq:'87654321'},{token:'wrong-token'},{status:-1},{maintenance:true}]){const bad=fixture(options);assert.notEqual(bad.run().status,'enter-requested');assert.equal(bad.stats().games,0);assert.equal(bad.window.selfSaveLoginServerId,bad.original);}
});
test('selection controller saves only full environments, stays in selection, and cannot resurrect a cleared environment',async()=>{
 const s=store(),a=s.accounts.save({qq:'12345678',zoneId:'1109'}),f=selectionFixture(),guest=new EventEmitter();let reloads=0,data=[];
 const environments=new LoginEnvironments({read:()=>data,write:value=>{data=JSON.parse(JSON.stringify(value));}});
 guest.isDestroyed=()=>false;guest.getURL=()=>SELECT;guest.reload=()=>assert.fail('reload only the authenticated selection frame');guest.executeJavaScript=async()=>({local:[],session:[]});
 const jar=new EventEmitter();jar.get=async()=>f.jar();jar.flushStore=async()=>{};guest.session={cookies:jar,flushStorageData:()=>{}};
 guest.debugger={sendCommand:async(_,arg)=>{if(arg.expression==='location.reload()'){assert.equal(arg.contextId,1);reloads++;return{};}const end=arg.expression.slice(arg.expression.lastIndexOf(')(')+2,-1),params=JSON.parse('['+end+']');return{result:{value:f.run(params[1])}};}};
 const controller=new AccountLogin(guest,{contexts:new Set([1])},environments,()=>({qq:a.qq,zone:a.zoneId}),()=>{},()=>{});
 try{await controller.check();assert(environments.has(a.qq));assert.equal(f.stats().game,0);assert.equal(reloads,1);assert.equal(s.raw().logins,undefined);
 environments.clear(a.qq);await controller.check();assert.equal(environments.has(a.qq),false);
 f.values.access_token='freshly-issued';await controller.check();assert(environments.has(a.qq));assert.equal(data.logins[a.qq].cookies.find(c=>c.name==='access_token').value,'freshly-issued');
 }finally{controller.stop();environments.stop();}
});


test('selection scope includes actual hall page and rejects unrelated hall applications',()=>{
 const {isSelection,isQQGameHall}=require('../src/main/credentials');
 assert(isSelection('https://huoying.qq.com/webgame_login/qqgame/?pf=qqgame'));
 assert(isSelection('https://huoying.qq.com/server/website/'));
 assert(!isSelection('https://huoying.qq.com/webgame_login/other/'));
 assert(!isSelection('https://huoying.qq.com.attacker.test/webgame_login/qqgame/'));
 assert(isQQGameHall('https://minigame.qq.com/plat/social_hall/app_frame/?appid=10190'));
 assert(!isQQGameHall('https://minigame.qq.com/plat/social_hall/app_frame/?appid=999'));
});

test('zone directory distinguishes categories and rejects ambiguous or unavailable destinations', () => {
  const { parseDirectory, findZone } = require('../src/main/account-zones');
  const directory = parseDirectory('var JSON_server = {' +
    '884:{"sServerName":"12区","sServerStatus":1},' +
    '885:{"sServerName":"公测12区","sServerStatus":"1"},' +
    '886:{"sServerName":"联盟12区","sServerStatus":"0"}' +
    '};');
  assert.deepEqual(findZone(directory, 'standard', '12'), { zoneId: '884', zoneName: '12区' });
  assert.deepEqual(findZone(directory, 'public', '12'), { zoneId: '885', zoneName: '公测12区' });
  assert.throws(() => findZone(directory, 'alliance', '12'), /正在维护/);
  assert.throws(() => findZone(directory, 'standard', '0'), /有效区号/);
  assert.throws(() => findZone(directory, 'standard', '2'), /无法确认/);
  assert.throws(() => parseDirectory('var unrelated = {};'), /格式异常/);
  directory['887'] = { sServerName: '不删档12区', sServerStatus: 1 };
  assert.throws(() => findZone(directory, 'standard', '12'), /无法确认/);
});

test('startup uses the selected group order or account and skips missing credentials', () => {
  const s = store({format:4, groups:[{id:'main',name:'常用'},{id:'other',name:'其他'}],
    accounts:[
      {id:'second',qq:'12345678',zoneId:'884',groupId:'main',windowName:'第二号'},
      {id:'missing',qq:'11112222',zoneId:'885',groupId:'main'},
      {id:'first',qq:'12345678',zoneId:'883',groupId:'main'},
      {id:'other-card',qq:'87654321',zoneId:'1109',groupId:'other'},
    ],
    passwords:{'12345678':'fixture-password'}, qqLogins:{'12345678':{cookies:[]},'87654321':{cookies:[]}}
  });
  const account = s.accounts;
  assert.deepEqual(account.startupAccountIds('group:main'), ['second', 'first']);
  assert.deepEqual(account.startupAccountIds('account:first'), ['first']);
  assert.deepEqual(account.startupAccountIds('account:missing'), []);
  assert.deepEqual(account.startupAccountIds('group:deleted'), []);
  assert.deepEqual(account.startupAccountIds(''), []);
  assert.deepEqual(account.startupTargets().accounts[0],
    {value:'account:second',label:'第二号 · 884区 · QQ 12345678',available:true});
  assert.equal(account.startupTargets().accounts[1].available, false);
  account.clearLogin('first');
  assert.deepEqual(account.startupAccountIds('group:main'), []);
  assert.deepEqual(account.startupAccountIds('group:other'), ['other-card']);
});
