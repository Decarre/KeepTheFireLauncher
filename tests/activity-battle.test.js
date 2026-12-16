'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {autoBattle}=require('../src/main/activity-battle');
function simulation({kind='beast',left=2,enableAuto,autoStatus,freeze,change,stop,loading=0,pending="unknown"}={}){
 let time=0,view=kind==='fox'?'fight':'map'+left;
 const clicks=[];
 const api={kind,enableAuto,autoStatus,notify(){},now:()=>time,sleep:async ms=>{time+=ms;},
  check(){if(stop&&time>=stop)throw Error('已停止');},
  async read(){
   const fight=['fight','confirm'].includes(view);
   return {battling:fight,fighting:fight,type:7,scene:change&&time>=change?4:3,contextId:9};
  },
  control:async()=>time<loading?pending:view,
  pressControl(x,y){
   clicks.push([x,y,time]);
   if(view===freeze)return;
   if(view.startsWith('map'))view='fight';
   else if(view==='fight')view='confirm';
   else if(view==='confirm')view='reward';
   else if(view==='reward')view='map'+(--left);
  }};
 return {clicks,run:()=>autoBattle(api)};
}
test('beast uses only remaining attempts after verifying each receipt and reduced count',async()=>{
 for(const left of [0,1,2]){
  const f=simulation({left});
  await f.run();
  assert.equal(f.clicks.length,left*4);
  for(let i=0;i<left;i++){
   const attempt=f.clicks.slice(4*i,4*i+4);
   assert.deepEqual(attempt.map(a=>a[0]),['map'+(left-i),'fight','confirm','reward']);
   assert.ok(attempt[1][2]-attempt[0][2]>=3000);
  }
 }
});
test('timeout, missing confirmation, stale reward, scene change or cancellation cannot repeat a click',async()=>{
 for(const [options,n] of [[{freeze:'map2'},1],[{freeze:'fight'},2],[{freeze:'confirm'},3],[{freeze:'reward'},4],[{change:700},1],[{stop:700},1]]){
  const f=simulation(options);
  await assert.rejects(f.run());
  assert.equal(f.clicks.length,n);
 }
});
test('native fox only retreats and confirms once after 3s, never clicks a reward or boss',async()=>{
 const f=simulation({kind:'fox'});
 await f.run();
 assert.deepEqual(f.clicks.map(a=>a[0]),['fight','confirm']);
 assert.ok(f.clicks[0][2]>=3000);
});

test('delayed native portrait load does not consume or repeat an attack',async()=>{
 const f=simulation({loading:8200,pending:'headBlocked2'});
 await f.run();
 assert.ok(f.clicks[0][2]>=8200);
 assert.deepEqual(f.clicks.filter(([v])=>v.startsWith('map')).map(([v])=>v),['map2','map1']);
});
test('unreadable counters, blocked portraits and missing panels stop with distinct reasons',async()=>{
 for(const [pending,reason] of [['countMissing',/无法读取/],['headBlocked2',/2\/2.*头像/],['unknown',/面板/]]){
  const f=simulation({loading:20000,pending});
  await assert.rejects(f.run(),reason);
  assert.equal(f.clicks.length,0);
 }
});

test('native auto waits for active combat and runs once per beast attempt',async()=>{
 for(const result of ['enabled','requested','unsupported']){
  let polls=0;
  const f=simulation({enableAuto:async type=>{
   assert.equal(type,7);
   return ++polls%2?'loading':result;
  }});
  await f.run();
  assert.equal(polls,4);
  assert.equal(f.clicks.length,8);
 }
});
test('auto cannot retreat in a changed battle or before active combat',async()=>{
 for(const result of ['loading','changed']){
  const f=simulation({enableAuto:async()=>result});
  await assert.rejects(f.run(),/战斗/);
  assert.deepEqual(f.clicks.map(x=>x[0]),['map2']);
 }
});

test('explicit fox retreat enables native auto once and checks the prompt',async()=>{
 let requests=0;
 const f=simulation({kind:'fox',enableAuto:async()=>{requests++;return 'enabled';}});
 await f.run();
 assert.equal(requests,1);
 assert.deepEqual(f.clicks.map(x=>x[0]),['fight','confirm']);
});

test('readback waits for game acknowledgement without resending a toggle',async()=>{
 let sends=0,reads=0;
 const f=simulation({left:1,enableAuto:async()=>{sends++;return 'requested';},
  autoStatus:async()=>++reads<3?'disabled':'enabled'});
 await f.run();
 assert.equal(sends,1);assert.equal(reads,3);
});
