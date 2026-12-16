'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {autoBattle,recognize}=require('../src/main/activity-visual');
function simulation({kind='beast',left=2,freeze,change,stop}={}){
 let time=0,view=kind==='fox'?'fight':'map'+left;
 const clicks=[];
 const api={kind,notify(){},now:()=>time,sleep:async ms=>{time+=ms;},
  check(){if(stop&&time>=stop)throw Error('已停止');},
  async read(){
   const fight=['fight','confirm'].includes(view);
   return {battling:fight,fighting:fight,type:7,scene:change&&time>=change?4:3,contextId:9};
  },
  frame:async()=>view,
  click(x,y){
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
   assert.deepEqual(attempt.map(([x,y])=>[x,y]),[[682,64],[1329,770],[1197,709],[917,510]]);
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
 assert.deepEqual(f.clicks.map(a=>a.slice(0,2)),[[1329,770],[1197,709]]);
 assert.ok(f.clicks[0][2]>=3000);
});
test('unknown images never authorize an action or indicate an activity',async()=>{
 const blank={width:1440,height:810,data:Buffer.alloc(1440*810*4)};
 assert.equal(recognize(blank),'unknown');
});
