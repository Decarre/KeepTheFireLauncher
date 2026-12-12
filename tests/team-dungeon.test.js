'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {TeamDungeon,Abundance,options,abundanceOptions}=require('../src/main/team-dungeon');
const choice={dungeon:'桥上的决战',difficulty:1,formation:0};
function fixture(kind='team'){
 let now=0,next=1;const timers=new Map(),calls=[];let snapshot={status:'ok',command:'ok',today:2,week:5,available:true};
 const task=new TeamDungeon({},()=>[],()=>{},{now:()=>now,setTimeout:f=>{const id=next++;timers.set(id,f);return id;},clearTimeout:id=>timers.delete(id)},kind);
 task.call=async action=>{calls.push(action);return action==='state'?snapshot:{status:'ok'};};
 return {task,calls,timers,set:s=>{snapshot={...snapshot,...s};},advance:ms=>{now+=ms;},tick:async()=>{timers.clear();await task.tick();}};
}
test('manual solo options reject malformed IPC values',()=>{
 assert.deepEqual(options(choice),choice);
 for(const value of [null,{}, {...choice,formation:9},{...choice,formation:1.5},{...choice,difficulty:'1'},{...choice,dungeon:'unknown'}])assert.throws(()=>options(value));
});
test('abundance fixes the coin trial and easy difficulty, with selectable formation only',()=>{
 assert.deepEqual(abundanceOptions({formation:2,dungeon:'经验试炼',difficulty:5}),{formation:2,dungeon:'赏金试炼',difficulty:1,task:'abundance'});
 assert.equal(new Abundance({},()=>[],()=>{}).label,'丰饶之间刷铜币');assert.throws(()=>abundanceOptions({formation:-1}));
});
test('abundance stops before entering when stamina is insufficient, and does not refill',async()=>{
 const f=fixture('abundance');await f.task.start({formation:1});f.set({blockedReason:'体力不足，不会自动补充'});await f.tick();assert.equal(f.task.active,false);assert.match(f.task.summary,/体力不足/);assert(!f.calls.includes('enter'));
});
test('abundance cooldown sleeps without Flash queries until the official wait elapses',async()=>{
 const f=fixture('abundance');await f.task.start({formation:0});f.set({cooldown:10});await f.tick();assert.equal(f.task.phase,'cooldown');const count=f.calls.length;f.advance(5000);await f.tick();assert.equal(f.calls.length,count);
 f.advance(5000);f.set({cooldown:0});await f.tick();assert(f.calls.includes('list'));assert(f.calls.includes('enter'));await f.task.stop();
});
test('solo dungeon repeats only after final reward closes and server count decreases',async()=>{
 const f=fixture();assert.equal(f.timers.size,0);await f.task.start(choice);await f.tick();assert.equal(f.task.phase,'enter');
 f.set({engaged:true});await f.tick();assert.equal(f.task.phase,'battle');assert.equal(f.calls.filter(x=>x==='enter').length,1);
 await f.tick();assert.equal(f.task.completed,0,'ordinary fight completion never counts as full dungeon');
 f.set({rewardDone:true});await f.tick();assert.equal(f.task.completed,1);assert.equal(f.calls.at(-1),'list');
 f.set({rewardDone:false,today:1});await f.tick();assert.equal(f.calls.filter(x=>x==='enter').length,2);
 f.set({rewardDone:true});await f.tick();f.set({rewardDone:false,today:0});await f.tick();assert.equal(f.task.active,false);assert.match(f.task.summary,/次数已用完/);assert.equal(f.timers.size,0);
 assert.deepEqual(f.calls.slice(-2),['closePanel','stop'],'close only the dungeon chooser before stopping');
});
test('exhausted rewards wait for the native chooser closing animation',async()=>{
 const f=fixture(),base=f.task.call;f.task.call=async action=>{if(action==='closePanel'){f.calls.push(action);return {status:'pending'};}return base(action);};
 await f.task.start(choice);f.set({today:0});await f.tick();assert.equal(f.task.phase,'closing');assert.equal(f.task.active,true);
 f.set({panelClosed:false});await f.tick();assert.equal(f.task.active,true);assert(!f.calls.includes('enter'));
 f.set({panelClosed:true});await f.tick();assert.equal(f.task.active,false);assert.equal(f.calls.filter(x=>x==='closePanel').length,1);
});
test('formation must finish successfully before entering',async()=>{
 const f=fixture();await f.task.start({...choice,formation:3});await f.tick();assert.equal(f.calls.at(-1),'formation');
 f.set({command:'pending'});await f.tick();assert(!f.calls.includes('enter'));
 f.set({command:'ok'});await f.tick();assert.equal(f.calls.at(-1),'enter');
 f.set({engaged:true});await f.tick();f.set({rewardDone:true});await f.tick();f.set({rewardDone:false,today:1});await f.tick();
 assert.equal(f.calls.filter(x=>x==='formation').length,1,'selected formation is applied only once per manual run');
});
test('locked difficulty, defeat, failed command, unchanged rewards and timeouts stop the task',async()=>{
 for(const update of [{available:false},{today:0},{command:'failed'},{failed:'本次挑战战败，已停止'}]){
  const f=fixture();await f.task.start(choice);f.set(update);await f.tick();assert.equal(f.task.active,false);assert(!f.calls.includes('enter'));
 }
 const f=fixture();await f.task.start(choice);await f.tick();f.set({rewardDone:true});await f.tick();f.set({rewardDone:false});await f.tick();assert.match(f.task.summary,/重新检查/);await f.tick();assert.match(f.task.summary,/未减少/);assert.equal(f.calls.filter(x=>x==='enter').length,1);
 const g=fixture();await g.task.start(choice);g.advance(31000);await g.tick();assert.match(g.task.summary,/超时/);
});
test('friendship rewards can be consumed first and use the current team eligibility',async()=>{
 const f=fixture();
 f.set({today:1,week:20,friendship:2,friendStatus:'eligible'});
 await f.task.start(choice);await f.tick();assert.equal(f.task.remaining,3);
 f.set({rewardDone:true});await f.tick();
 f.set({rewardDone:false,friendship:1});await f.tick();
 assert.equal(f.task.remaining,2);assert.equal(f.calls.filter(x=>x==='enter').length,2);
 f.set({rewardDone:true});await f.tick();
 f.set({rewardDone:false,today:0,friendStatus:'pending'});await f.tick();
 assert.equal(f.calls.filter(x=>x==='enter').length,2);
 f.set({friendStatus:'eligible'});await f.tick();assert.equal(f.task.remaining,1);assert.equal(f.calls.filter(x=>x==='enter').length,3);
 f.set({rewardDone:true});await f.tick();
 f.set({rewardDone:false,friendship:0});await f.tick();
 assert.equal(f.task.active,false);assert.match(f.task.summary,/次数已用完/);
});
test('normal rewards follow the daily count and unused friendship rewards do not keep an ineligible team fighting',async()=>{
 const f=fixture();f.set({today:1,week:0,friendship:4,friendStatus:'ineligible'});
 await f.task.start(choice);await f.tick();assert.equal(f.task.remaining,1);assert.equal(f.calls.at(-1),'enter');
 f.set({rewardDone:true});await f.tick();f.set({rewardDone:false,today:0});await f.tick();
 assert.equal(f.task.active,false);assert.equal(f.task.summary,'奖励次数已用完');
 const g=fixture();g.set({today:0,friendship:4,friendStatus:'unknown'});await g.task.start(choice);await g.tick();
 assert.equal(g.task.summary,'无法确认当前队伍的友情奖励资格');assert(!g.calls.includes('enter'));
});
test('stopping an outstanding state request cannot issue another dungeon entry',async()=>{
 const f=fixture();await f.task.start(choice);let resolve;f.task.call=action=>action==='state'?new Promise(r=>{resolve=r;}):Promise.resolve({status:'ok'});
 const pending=f.task.tick();await f.task.stop();resolve({status:'ok',command:'ok',today:2,week:5,available:true});await pending;assert.equal(f.task.active,false);assert(!f.calls.includes('enter'));assert.equal(f.timers.size,0);
});
