'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {adapter,enterBoss,foxDelay}=require('../src/main/boss-entry');

function simulate(states,kind='beast'){
 let time=0;
 const calls=[];
 const call=async action=>{
  calls.push(action);
  if(action==='enter')return 'sent';
  return states.length>1?states.shift():states[0];
 };
 return {calls,run:()=>enterBoss({kind,call,now:()=>time,sleep:async ms=>{time+=ms;},notify(){}})};
}
test('enter only once, including delayed map transitions and timeouts',async()=>{
 const s=simulate(['loading','open','open','moving','inside:17']);
 assert.deepEqual(await s.run(),{scene:17});
 assert.equal(s.calls.filter(a=>a==='enter').length,1);
 const stuck=simulate(['open']);
 assert.match((await stuck.run()).message,/不会重复/);
 assert.equal(stuck.calls.filter(a=>a==='enter').length,1);
});
test('closed, busy, already inside or missing bridge never dispatch entry',async()=>{
 for(const state of ['closed','busy','inside:18','missing','inside:0']){
  const s=simulate([state]);
  const result=await s.run();
  assert.ok(result.message||result.scene===18);
  assert.ok(!s.calls.includes('enter'));
 }
 const fox=simulate(['closed'],'fox');
 assert.match((await fox.run()).message,/尚未开放/);
 assert.deepEqual(fox.calls,['state']);
});
test('fox cold start waits for map confirmation and never resends',async t=>{
 t.mock.method(Date,'now',()=>Date.parse('2026-12-17T12:12:00Z'));
 for(const end of ['inside:1602001','uninitialized']){
  const s=simulate(['uninitialized','open','moving',end],'fox');
  const result=await s.run();
  assert.equal(s.calls.filter(x=>x==='enter').length,1);
  if(end==='uninitialized')assert.match(result.message,/未确认/);
  else assert.equal(result.scene,1602001);
 }
});
test('native entry tolerates OS blur but stops on tab change or minimize',async()=>{
 const {EventEmitter}=require('node:events');
 let minimized=false,starts=0;
 const win=Object.assign(new EventEmitter(),{isVisible:()=>true,isMinimized:()=>minimized,isDestroyed:()=>false,webContents:{send(){}}});
 const guest={id:7,isDestroyed:()=>false,getURL:()=>'https://game.huoying.qq.com/'};
 const controller={loginConfirmed:true,hasAuthenticatedPlayer:()=>true};
 const binding={token:1,value:{},record(){},coordinator:{peerBusy:()=>false,dailyBusy:()=>false,request:()=>false}};
 const visibleGuests=new Map([[win,7]]);
 const run=require('../src/main/activity-runner')({
  games:new Set([win]),guests:new Map([[win,[guest]]]),activeGuest:()=>null,visibleGuests,
  visibilityControllers:new Map([[guest,controller]]),recording:()=>false,log(){},
  activities:{bindings:new Map([[controller,binding]]),canFox:()=>true,busy:()=>false},
  rounds:{jobs:new Map(),run:async({valid})=>{
   starts++;assert.ok(valid());visibleGuests.set(win,8);assert.ok(!valid());
   visibleGuests.set(win,7);minimized=true;assert.ok(!valid());minimized=false;return '停止';
  }}
 });
 const opts={kind:'fox',action:'auto',token:1};
 await run(win,7,opts,true);await run(win,7,opts);
 await assert.rejects(run(win,7,{...opts,retreat:true}),/前台/);
 visibleGuests.set(win,8);await assert.rejects(run(win,7,opts,true),/前台/);
 assert.equal(starts,2);
});
test('Beijing Thursday: allow entry at 20:10 and wait until 20:20',()=>{
 const at=t=>foxDelay(Date.parse('2026-12-17T'+t+'Z'));
 assert.equal(at('12:09:59'),null);
 assert.equal(at('12:10:00'),600000);
 assert.equal(at('12:19:59.500'),500);
 assert.equal(at('12:20:00'),0);
 assert.equal(at('13:00:00'),null);
 assert.equal(foxDelay(Date.parse('2026-12-18T12:20:00Z')),null);
});
test('context changes and focus loss invalidate an in-flight result',async()=>{
 for(const lose of ['context','focus']){
  let valid=true;
  const readyContexts=new Set([1]);
  const api={async sendCommand(){
   if(lose==='context')readyContexts.add(2);
   else valid=false;
   return {result:{value:'inside:2'}};
  }};
  const call=adapter({readyContexts,api},'beast',()=>assert.ok(valid));
  await assert.rejects(call('state'));
 }
});
test('compiled adapter tracks the checked-in source',()=>{
 const source=require('node:fs').readFileSync(require.resolve('../scripts/activity/EasyBoss.as'),'utf8').replace(/\r\n/g,'\n');
 const built=require('../src/main/boss-adapter.json');
 assert.equal(require('node:crypto').createHash('sha256').update(source).digest('hex'),built.source);
 assert.equal(Buffer.from(built.abc,'base64').readUInt32LE(),0x002e0010);
});
test('reserve once before entry, never when closed or when reservation fails',async()=>{
 for(const state of ['open','closed','inside:12']){
  const actions=[];
  const opts={kind:'beast',now:()=>0,notify(){},sleep:async()=>{},
   call:async action=>{actions.push(action);return action==='enter'?'sent':actions.includes('enter')?'inside:12':state;},
   reserve:()=>actions.push('reserve')};
  await enterBoss(opts);
  assert.deepEqual(actions,state==='open'?['state','reserve','enter','state']:state==='closed'?['state']:['state','reserve']);
  actions.length=0;
  if(state==='open'){
   await assert.rejects(enterBoss({...opts,reserve(){throw Error('已启动');}}),/已启动/);
   assert.deepEqual(actions,['state']);
  }
 }
});
test('only explicit pre-dispatch rejections allow another scheduled check',async()=>{
 for(const result of ['busy','closed','moving','changed','unknown','missing']){
  let undone=false;
  const response=await enterBoss({kind:'beast',now:()=>0,notify(){},sleep:async()=>{},
   call:async action=>action==='state'?'open':result,reserve:()=>()=>{undone=true;}});
  assert.ok(response.message);
  assert.equal(undone,['busy','closed','moving','changed'].includes(result));
 }
});
