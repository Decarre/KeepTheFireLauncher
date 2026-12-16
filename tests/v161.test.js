'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {DailyPlans}=require('../src/main/daily-plans');
const {Activities}=require('../src/main/timed-activities');
const {Profiles}=require('../src/main/profile-transfer');
const {PlanSync,pairing,unpack}=require('../src/main/plan-sync');
const {TaskClock}=require('../src/main/task-clock');
const {frameRate}=require('../src/main/runtime-health');
const {codec,endpoint}=require('../src/main/cloud-dav');
const {outcome}=require('../src/main/task-result');
const mockKey=()=>require('crypto').randomBytes(16).toString('hex');
const role='123456:8',config={user:'tester',password:mockKey(),secret:'random key test 161',url:'https://example.invalid/dav/'};
const profile=name=>({activeId:'default',configurations:[{id:'default',name,items:[{type:'ninja-quiz',enabled:true,options:{}}]}]});
function network(t){
 const db=new Map();let seq=0;
 async function request(c,file,method,text,tag){
  if(method==='GET')return db.get(file)||null;
  if(db.get(file)?.etag!==tag)throw Error('stale');
  db.set(file,{text,etag:String(++seq)});
 }
 function device(initial=config){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fire161-'));
  const plans=new DailyPlans(path.join(root,'daily.json')),activities=new Activities(path.join(root,'timed.json'),()=>false);
  const profiles=new Profiles(root,()=>plans,activities);
  const sync=new PlanSync({profiles,vault:{read:()=>[],write(){}},request,roles:()=>[role]});
  sync.configure(initial);
  t.after(()=>{sync.stop();fs.rmSync(root,{recursive:true,force:true});});
  return {sync,profiles,plans,activities};
 }
 return {device,db};
}
test('cross device encrypted config, no credentials or completion markers, backup and restore',async t=>{
 const {device,db}=network(t),a=device(),b=device();
 a.plans.writeProfile(role,profile('first'));
 a.activities.roles={[role]:{battlefield:true,arena:false,foxDate:'2026-12-16',captureDate:'2026-12-16'}};
 await a.sync.one(role);
 const [file,r]=[...db][0];assert.ok(!file.includes('123456'));
 assert.ok(!r.text.includes('first'));
 const decoded=codec(config.secret,role).decode(r.text);
 assert.ok(!('foxDate' in decoded.timed));assert.ok(!('captureDate' in decoded.timed));
 await b.sync.one(role);
 assert.equal(b.profiles.read(role).daily.configurations[0].name,'first');
 b.plans.writeProfile(role,profile('second'));await b.sync.one(role);
 await a.sync.one(role);
 assert.equal(a.profiles.read(role).daily.configurations[0].name,'second');
 assert.equal(a.activities.roles[role].foxDate,'2026-12-16');
 a.profiles.restore(role,a.profiles.list(role)[0]);
 assert.equal(a.profiles.read(role).daily.configurations[0].name,'first');
 assert.deepEqual(b.profiles.read('123456:9'),{});
});
test('two offline changes suspend sync until a choice; stale resolutions fail',async t=>{
 const {device}=network(t),a=device(),b=device();
 a.plans.writeProfile(role,profile('base'));await a.sync.one(role);await b.sync.one(role);
 a.plans.writeProfile(role,profile('local'));b.plans.writeProfile(role,profile('cloud'));
 await b.sync.one(role);await a.sync.one(role);
 assert.ok(a.sync.conflicts.has(role));assert.equal(a.profiles.read(role).daily.configurations[0].name,'local');
 a.plans.writeProfile(role,profile('other'));
 await assert.rejects(a.sync.one(role,'cloud'),/变化/);
 await a.sync.one(role);await a.sync.one(role,'cloud');
 assert.equal(a.profiles.read(role).daily.configurations[0].name,'cloud');
});
test('busy role, wrong keys and newer schemas never overwrite local plans',async t=>{
 const {device,db}=network(t),a=device(),b=device();
 a.plans.writeProfile(role,profile('server'));await a.sync.one(role);
 b.profiles.idle=()=>false;await assert.rejects(b.sync.one(role),/进行中/);
 b.sync.config.secret+='wrong';await assert.rejects(b.sync.one(role),/应用密码/);
 [...db.values()][0].text='{"schema":2}';
 await assert.rejects(b.sync.one(role),/不兼容/);assert.deepEqual(b.profiles.read(role),{});
});
test('pairing does not expose passwords; untrusted transport refused',()=>{
 const file=pairing(config,'test pairing key 161');
 assert.ok(!file.includes(config.password));assert.deepEqual(unpack(file,'test pairing key 161'),config);
 assert.throws(()=>unpack(file,'wrong'),/口令/);assert.throws(()=>endpoint('http://example.com'));
});
test('suspended clock dispatches each task once in priority order and disposes owners',()=>{
 const timers=new Map(),calls=[];let n=0,now=0;
 const clock=new TaskClock({now:()=>now,setTimeout:fn=>{timers.set(++n,fn);return n;},clearTimeout:id=>timers.delete(id)});
 const a=clock.scope(1),b=clock.scope(2),c=clock.scope(3);
 a.setTimeout(()=>calls.push('daily'),5);b.setTimeout(()=>calls.push('boss'),8);c.setTimeout(()=>calls.push('stale'),2);c.dispose();
 assert.equal(timers.size,1);now=100000;clock.wake();clock.wake();assert.deepEqual(calls,['boss','daily']);assert.equal(timers.size,0);
});
test('performance modes and structured results',()=>{
 assert.equal(frameRate('balanced',60,false,false),0);assert.equal(frameRate('idle',60,false,false),15);
 assert.equal(frameRate('idle',60,false,true),60);assert.equal(frameRate('idle',60,true,false),60);
 assert.equal(outcome({outcome:'success'},'已修改的提示'),'success');
});

test('encrypted local snapshot supports selective restore before settings are loaded',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'fire-copy-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const local=new (require('../src/main/local-backups').LocalBackups)(root,b=>b);
 const pref=path.join(root,'settings.json'),pins=path.join(root,'ninja-pins.json');
 fs.writeFileSync(pref,'{"theme":"dark"}');fs.writeFileSync(pins,'[1]');
 local.startup('1.6.1');local.startup('1.6.1');assert.equal(local.list().length,1);
 const id=local.list()[0];assert.ok(!fs.readFileSync(local.vault(id).file,'utf8').includes('theme'));
 fs.writeFileSync(pref,'{"theme":"light"}');fs.writeFileSync(pins,'[2]');
 local.stage(id,['preferences']);local.startup('1.6.1');
 assert.equal(JSON.parse(fs.readFileSync(pref)).theme,'dark');assert.deepEqual(JSON.parse(fs.readFileSync(pins)),[2]);
 assert.throws(()=>local.stage(id,['roles']),/账号/);
});

test('app password alone syncs two devices and mismatched keys cannot overwrite',async t=>{
 const {device,db}=network(t),{user,password,url}=config,login={user,password,url};
 const a=device(login),b=device(login),c=device({...login,password:mockKey()});
 assert.notEqual(a.sync.config.secret,password);
 assert.deepEqual(unpack(pairing(a.sync.config,'pair test code'),'pair test code'),b.sync.config);
 a.plans.writeProfile(role,profile('shared plan'));
 await a.sync.one(role);
 const before=[...db.values()][0];
 assert.ok(!before.text.includes('shared plan'));
 await b.sync.one(role);
 assert.equal(b.profiles.read(role).daily.configurations[0].name,'shared plan');
 await assert.rejects(c.sync.one(role),/应用密码/);
 assert.deepEqual([...db.values()],[before]);
 c.sync.configure(login);
 await c.sync.one(role);
 assert.equal(c.profiles.read(role).daily.configurations[0].name,'shared plan');
 const legacy=device();
 legacy.sync.configure(login);
 assert.deepEqual(legacy.sync.config,config);
 assert.throws(()=>legacy.sync.configure({...login,password:' '}),/应用密码/);
});

test('saved Nutstore login retries in a dedicated directory and survives authentication errors',async t=>{
 const {device}=network(t),url='https://dav.jianguoyun.com/dav/',{user,password}=config,login={url,user,password};
 const {sync,plans}=device(login);
 plans.writeProfile(role,profile('saved'));
 let folder=false,remote=null,fail=true;
 sync.request=async(c,file,method,text)=>{
  if(c.password!==login.password)throw Error('401');
  if(method==='PROPFIND'){assert.equal(file,'KeepTheFire/');return folder;}
  if(method==='MKCOL'){assert.equal(file,'KeepTheFire/');folder=true;return true;}
  if(method==='GET'){
   if(!file.startsWith('KeepTheFire/'))return null;
   if(!folder)throw Error('HTTP 409');
   return remote;
  }
  assert.equal(method,'PUT');assert.ok(folder);assert.match(file,/^KeepTheFire\//);
  if(fail)throw Error('HTTP 404');
  remote={text,etag:'1'};
 };
 await sync.run();
 assert.match(sync.failure,/404/);
 fail=false;
 const retry={...login,password:''};
 assert.equal(await sync.connect(retry),true);
 assert.ok(remote);assert.equal(sync.failure,null);
 await assert.rejects(sync.connect({...retry,url:'https://another.invalid/'}),/重新输入/);
 await assert.rejects(sync.connect({...retry,user:'other'}),/重新输入/);
 await assert.rejects(sync.connect({...login,password:'bad'}),/401/);
 assert.equal(sync.config.password,login.password);
 await sync.run();assert.match(sync.status.get(role),/同步成功/);
});
test('failed connection keeps the password field open and successful retry clears it',async()=>{
 const elements={},button={dataset:{sync:'connect'}};
 const el=id=>elements[id]??={value:'',dataset:{},add(){},querySelectorAll:()=>[button]};
 el('syncPanel').open=true;el('firstDevice').open=true;el('davPass').value='mock';
 const state={roles:[],snapshots:[],configured:true,account:{url:config.url,user:config.user}};
 let result=()=>{throw Error('network')};
 require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'../src/renderer/control-center.js'),'utf8'),{
  document:{getElementById:el},window:{easyIPC:{invoke:async()=>result()}},Option:function(){}
 });
 await button.onclick();assert.equal(el('davPass').value,'mock');
 result=()=>({...state,connected:false,failure:'HTTP 404'});
 await button.onclick();assert.equal(el('davPass').value,'mock');assert.ok(el('firstDevice').open);
 result=()=>state;await button.onclick();assert.equal(el('davPass').value,'mock');
 result=()=>({...state,connected:true});await button.onclick();
 assert.equal(el('davPass').value,'');assert.equal(el('firstDevice').open,false);
});

test('Nutstore startup creates the folder before nested GET, then recovers after restart',async t=>{
 const {device}=network(t),login={...config,url:'https://dav.jianguoyun.com/dav/'};
 const {sync,plans}=device(login),other=device(login);
 plans.writeProfile(role,profile('first sync'));
 const calls=[];
 let folder=false,remote=null;
 sync.request=other.sync.request=async(c,file,method,text)=>{
  calls.push(method);
  if(method==='PROPFIND')return folder;
  if(method==='MKCOL')return folder=true;
  if(!file.startsWith('KeepTheFire/'))return null;
  if(!folder)throw Error('HTTP 409');
  if(method==='GET')return remote;
  assert.equal(method,'PUT');
  remote={text,etag:'1'};
 };
 await sync.run();
 assert.equal(sync.failure,null);
 assert.deepEqual(calls,['GET','PROPFIND','MKCOL','GET','PUT']);
 await other.sync.run();
 assert.equal(other.sync.failure,null);
 assert.equal(other.profiles.read(role).daily.configurations[0].name,'first sync');
 assert.deepEqual(calls.slice(5),['GET','PROPFIND','GET']);
});
