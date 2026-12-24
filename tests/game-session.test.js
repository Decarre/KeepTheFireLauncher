'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('events');
const {GameSession}=require('../src/main/game-session');
const {RuntimeHealth}=require('../src/main/runtime-health');
const {AnimationCache}=require('../src/main/animation-cache');
const {VisibilityResource}=require('../src/main/visibility-resource');
const MB=1048576;
const settings={get:k=>({animationMemoryMB:8,animationAssist:true,animationPreload:true,animationLimitMB:1024})[k]};
const guest=id=>Object.assign(new EventEmitter(),{id,isDestroyed:()=>false});
const file='assets/battle/effect/a.swf',url='https://res.huoying.qq.com/NarutoBeta7.28Build1/'+file;
test('navigation, role switch and crash expire one generation, same-page and same-role events do not',()=>{
 const g=guest(1),events=[],s=new GameSession(g,r=>events.push(r));
 let released=0;s.onClose(()=>released++);
 s.identify('a');s.identify('a');g.emit('did-start-navigation',null,'',true,true);
 assert(s.valid(0));s.identify('b');assert(!s.valid(0));
 g.emit('did-start-navigation',null,'',false,true);
 g.emit('plugin-crashed');g.emit('destroyed');s.close();
 assert.equal(released,1);assert.deepEqual(events,['role','navigate','crash','close']);
 assert(!s.identify('z'));assert.equal(g.listenerCount('did-start-navigation'),0);
});
test('reset cancels assist and frees only the last owner of a hot resource',()=>{
 const cache=new AnimationCache('.',settings,()=>{});cache.start=()=>{};
 const scopes=[];let cancelled=0;
 for(const id of [1,2]){
  const contents=guest(id),scope=new GameSession(contents,()=>{});scopes.push(scope);
  const state=cache.attach({contents},scope);
  state.wanted.set(file,{url,key:file});cache.assist.states.set(id,{job:{cancel(){cancelled++}}});
 }
 cache.keepHot({url,key:file},'data');
 scopes[0].reset('navigate');assert.equal(cache.memory,4);assert.equal(cancelled,1);
 scopes[1].close();assert.equal(cache.memory,0);assert.equal(cancelled,2);
 scopes[0].close();assert.equal(cache.clients.size,0);
});
test('old disk response cannot serve a new document with the same URL',async()=>{
 const c=new AnimationCache('.',settings,()=>{});c.start=()=>{};
 const contents=guest(1),s=new GameSession(contents,()=>{}),state=c.attach({contents},s);
 const item={key:file,url,release:'one',size:20};
 const init=()=>{state.uncertain=false;state.release='one';state.wanted.set(file,item);};
 init();c.records.set(file,item);let deliver;c.read=()=>new Promise(resolve=>deliver=resolve);
 const lookup=c.lookup(1,url);s.reset('navigate');init();deliver('data');
 assert.equal(await lookup,null);s.close();
});
test('stale intercepted request resumes without injecting bytes',async()=>{
 const contents=guest(1),calls=[];let finish;
 contents.debugger=Object.assign(new EventEmitter(),{sendCommand:async op=>{calls.push(op);}});
 const resource=new VisibilityResource(contents,()=>{},{animations:{serving:'effects',lookup:()=>new Promise(r=>finish=r)}});
 const work=resource.respond({requestId:'r',request:{method:'GET',url}});
 resource.invalidate();finish('data');await work;
 assert.deepEqual(calls,['Fetch.enable','Fetch.continueRequest']);resource.stop();
});
test('under pressure inactive files leave first; recovery uses hysteresis',()=>{
 const cache=new AnimationCache('.',settings,()=>{});
 cache.hot.set('fg',{body:{length:2*MB}});cache.hot.set('bg',{body:{length:2*MB}});cache.memory=4*MB;
 cache.clients.set(1,{controller:{visible:()=>true},wanted:new Map([[file,{url:'fg'}]])});
 const h=new RuntimeHealth({settings,animations:cache});h.rebalance(900*MB);
 assert.deepEqual([...cache.hot.keys()],['fg']);h.rebalance(1100*MB);assert.equal(h.pressure,'low');
 h.rebalance(100*MB);assert.equal(cache.memory,0);assert.equal(cache.runtimeCap,0);
 h.rebalance(400*MB);assert.equal(h.pressure,'critical');h.rebalance(1600*MB);
 assert.equal(h.pressure,'normal');assert.equal(cache.runtimeCap,8*MB);assert.equal(h.evictions,2);
});
