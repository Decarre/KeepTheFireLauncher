'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('path'),fs=require('fs');
const {Readable}=require('stream');
const {AnimationCache,parseAsset}=require('../src/main/animation-cache');
const {Settings}=require('../src/main/settings');
const role='assets/battle/role/left/11014501.swf';
const fx='assets/battle/effect/sample.swf';
const shared='assets/battle/share/bitmapShare.swf';
const url=(key,version=1)=>'https://res.huoying.qq.com/NarutoBeta7.26Build'+version+'/'+key;
const fixture=Buffer.from('4657530a100000000800001801000000','hex');
const row=(id,keys,v=1)=>({id,name:id,files:keys.map(key=>({path:key,url:url(key,v),bytes:fixture.length}))});
const snap=(...rows)=>({rows,version:'release',skillReady:true,key:'active'});
function setup(t) {
  const dir=path.resolve(__dirname,'../.cache');
  fs.mkdirSync(dir,{recursive:true});
  const root=fs.mkdtempSync(path.join(dir,'anim-unit-'));
  const settings=new Settings(path.join(root,'settings.json'));
  settings.set('animationCache',true);
  const calls=[];
  const fetch=async src=>{
    calls.push(src);
    const res=Readable.from([fixture]);
    res.statusCode=200; res.headers={'content-length':fixture.length};
    return res;
  };
  const cache=new AnimationCache(root,settings,()=>{},fetch);
  const state={roster:new Map(),wanted:new Map(),seen:new Map()};
  cache.load();cache.clients.set(1,state);
  t.after(()=>{cache.stop();fs.rmSync(root,{recursive:true,force:true});});
  return {cache,state,settings,calls,root,fetch};
}
async function idle(cache) {
  for(let i=0; i<200 && cache.running;i++) await new Promise(done=>setTimeout(done,5));
  assert.equal(cache.running,null);
}
test('only selected assets, share filter, duplicates, pins, inactive cleanup and restart',async t=>{
  const {cache,state,settings,calls,root,fetch}=setup(t);
  const a=row('11014501',[role,fx,fx]), b=row('11014502',[fx]);
  settings.set('animationShared',false);
  cache.update(state,snap(a,b,row('shared',[shared])));
  await idle(cache);
  assert.deepEqual(calls,[url(role),url(fx)]);
  assert.equal(cache.used,fixture.length);
  assert.equal(await cache.lookup(1,url(role)),fixture.toString('base64'));
  assert.equal(await cache.lookup(2,url(role)),null);
  assert.equal(await cache.lookup(1,url(fx,2)),null);
  cache.observe({webContentsId:1,url:url('assets/battle/effect/enemy.swf'),method:'GET',statusCode:200});
  assert.equal(calls.length,2);
  cache.manage('pin',a.id);
  cache.update(state,snap(b));await idle(cache);
  assert.equal(cache.hot.has(url(role)),false);
  cache.manage('unused');assert.equal(cache.records.size,2);
  cache.manage('pin',a.id);cache.manage('unused');assert.equal(cache.records.size,1);
  const next=new AnimationCache(root,settings,()=>{},fetch);
  next.load();assert.equal(next.records.size,1);
  next.clients.set(3,state);next.update(state,snap(b));await idle(next);
  assert.equal(await next.lookup(3,url(fx)),fixture.toString('base64'));
  assert.equal(calls.length,2);next.manage('clear');assert.equal(next.used,0);next.stop();
});
test('updated version never receives old data, failed update preserves disk, successful replacement is durable',async t=>{
  const {cache,state,fetch}=setup(t);
  cache.update(state,snap(row('11014501',[role])));await idle(cache);
  const old=cache.records.get(role);
  cache.fetch=async()=>{throw Error('offline');};
  cache.update(state,snap(row('11014501',[role],2)));await idle(cache);
  assert.equal(cache.records.get(role),old);
  assert.equal(await cache.lookup(1,url(role,2)),null);
  assert.equal(await cache.lookup(1,url(role)),null);
  assert(fs.existsSync(cache.file(old)));
  cache.fetch=async src=>{
    const r=await fetch(src);
    const data=Buffer.from(fixture);data[3]=11;
    return Object.assign(Readable.from([data]),{headers:r.headers,statusCode:200});
  };
  cache.update(state,snap(row('11014501',[role],2)));await idle(cache);
  assert.equal(cache.records.get(role).url,url(role,2));
  assert(!fs.existsSync(cache.file(old)));
  assert.notEqual(await cache.lookup(1,url(role,2)),fixture.toString('base64'));
});
test('no wait on unfinished prefetch; disabling cancels; reject non-game URLs; capacity and cold reads',async t=>{
  const {cache,state,settings,fetch}=setup(t);
  for (const u of [url(role)+'?bad',url(role).replace('qq.com','example.org'),url(role).replace('left','other'),url('../abc.swf')]) assert.equal(parseAsset(u),null);
  let release;
  cache.fetch=src=>new Promise(resolve=>{release=()=>resolve(fetch(src));});
  cache.update(state,snap(row('11014501',[role])));
  assert.equal(await cache.lookup(1,url(role)),null);
  settings.set('animationCache',false);cache.reset();release();await idle(cache);
  assert.equal(cache.records.size,0);
  settings.set('animationCache',true);settings.set('animationPreload',false);
  settings.set('animationLimitMB',64);
  cache.fetch=fetch;cache.update(state,snap(row('11014501',[role])));await idle(cache);
  assert.equal(cache.memory,0);
  assert.equal(await cache.lookup(1,url(role)),fixture.toString('base64'));
  fs.writeFileSync(cache.file(cache.records.get(role)),Buffer.alloc(fixture.length));
  assert.equal(await cache.lookup(1,url(role)),null);
  assert.throws(()=>settings.set('animationLimitMB',0));
  cache.used=cache.cap;
  cache.update(state,snap(row('11014501',[fx])));await idle(cache);
  assert(!cache.records.has(fx));
});

test('tuning persists and effect filters, memory cap and priority affect the real queue',async t=>{
  const {cache,state,settings,calls,root}=setup(t);
  for(const [key,value] of Object.entries({animationMemoryMB:8,animationIntervalMS:0,animationScanMS:2000,animationPriority:'effect'})){
    settings.set(key,value);
    assert.equal(new Settings(path.join(root,'settings.json')).get(key),value);
    assert.throws(()=>settings.set(key,-1));
  }
  cache.memory=8*1024*1024;
  cache.update(state,snap(row('11014501',[role,fx])));
  await idle(cache);
  assert.deepEqual(calls,[url(fx),url(role)]);
  assert.equal(cache.hot.size,0);
  settings.set('animationEffects',false);
  cache.update(state,{...snap(row('11014501',[role,fx])),skillReady:false});
  await idle(cache);
  assert.equal(state.wanted.has(fx),false);
  assert.equal(await cache.lookup(1,url(fx)),null);
  assert.equal(state.wanted.has(role),true);
});
