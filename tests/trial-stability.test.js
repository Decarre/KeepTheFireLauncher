'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {ResourceSlots}=require('../src/main/resource-slots');
const {BattleReplayCapture}=require('../src/main/battle-replay-capture');
const {DailyQueue}=require('../src/main/daily-queue');
const {DailyPlans}=require('../src/main/daily-plans');
const {TaskLedger}=require('../src/main/task-ledger');
const {TimedCoordinator}=require('../src/main/timed-coordinator');
test('replay always releases a frozen invalid buffer in its original context',async()=>{
 for(const bytes of [19,16*1024*1024+1,NaN]){
  const capture=new BattleReplayCapture(),calls=[];
  capture.call=async(...args)=>calls.push(args);
  await assert.rejects(capture.read({status:'ok',bytes},9),/长度/);
  assert.deepEqual(calls,[['release',undefined,9]]);
 }
});
test('slots bound concurrent reads, cancel closed tabs, expire and never double-release',async()=>{
 const slots=new ResourceSlots(1,30,2),first=await slots.acquire(1);
 const second=slots.acquire(2),third=slots.acquire(3);
 assert.equal(await slots.acquire(4),null);
 slots.cancel(2);assert.equal(await second,null);
 first();first();const release=await third;
 assert.equal(slots.free,0);assert.equal(await slots.acquire(5),null);
 release();assert.equal(slots.free,1);
});
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fire-tests-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'ledger.json'),plans=new DailyPlans(path.join(dir,'plans.json'));
 let time=Date.parse('2026-12-16T23:59:30+08:00');
 async function open(key='12345:1'){
  const calls=[],timers=[];
  const service=label=>({state:()=>({summary:label}),start:async(_,type)=>calls.push(type)});
  const q=new DailyQueue({ninjaQuiz:service('忍者测验已完成'),abundance:service('中止'),survival:service('生存演习已完成')},
   {now:()=>time,setTimeout:fn=>timers.push(fn),clearTimeout(){}});
  q.ledger=new TaskLedger(file);await q.bindProfile(plans,key);
  return {q,calls,step:async()=>{timers.shift()();await Promise.resolve();}};
 }
 return {open,midnight(){time+=31000;}};
}
const items=['ninja-quiz','abundance','survival'].map(type=>({type,enabled:true,options:{}}));
test('restart, retry only failed item, resume without repeating success, reset at Beijing midnight',async t=>{
 const {open,midnight}=setup(t),first=await open();
 first.q.save(items);first.q.start();await first.step();await first.step();
 assert.deepEqual(first.calls,['ninja-quiz','abundance']);
 const second=await open();
 assert.equal(second.q.state().results['ninja-quiz'],'success');
 second.q.start('default','retry');await second.step();
 assert.deepEqual(second.calls,['abundance']);
 const third=await open();third.q.start('default','resume');await third.step();
 assert.deepEqual(third.calls,['abundance']);
 midnight();assert.deepEqual(third.q.state().results,{});
});
test('pending dispatch is marked interrupted after restart and never auto-runs',async t=>{
 const {open}=setup(t),a=await open();
 a.q.services.ninjaQuiz.start=()=>new Promise(()=>{});
 a.q.save(items);a.q.start();await a.step();
 const b=await open();assert.equal(b.q.state().results['ninja-quiz'],'interrupted');assert.deepEqual(b.calls,[]);
 const c=await open('12345:2');assert.deepEqual(c.q.state().results,{});
});
test('template import makes an independent plan and omits ledger results',async t=>{
 const {open}=setup(t),a=await open();a.q.save(items,true);a.q.configure('template');
 const b=await open('12345:2'),id=b.q.state().templates[0].id;
 const next=b.q.configure('import',{id});
 assert.equal(next.configurations.length,2);assert.equal(next.trustAfter,true);assert.deepEqual(next.results,{});
 b.q.configure('forget',{id});assert.equal(b.q.state().items.length,3);assert.equal(b.q.state().templates.length,0);
});
test('failure to checkpoint blocks dispatch',async t=>{
 const {q,step,calls}=await setup(t).open();q.save(items);q.ledger.save=()=>{throw Error('disk');};
 q.start();await step();assert.equal(q.active,false);assert.deepEqual(calls,[]);assert.match(q.summary,/磁盘/);
});
test('same-role timers and queues share occupancy but different roles do not',()=>{
 const binding={key:'a'},other={key:'a',coordinator:{controller:{dailyQueue:{active:true}}}};
 const coordinator=new TimedCoordinator({},binding);coordinator.peers=new Map([[1,binding],[2,other]]);
 assert.throws(()=>coordinator.assertIdle(),/其他标签/);assert.equal(coordinator.blocked('fairy'),true);
 other.key='b';coordinator.assertIdle();
});
