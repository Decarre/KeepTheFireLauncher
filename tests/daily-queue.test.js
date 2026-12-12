'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DailyQueue}=require('../src/main/daily-queue');
const {WeekendPursuit}=require('../src/main/weekend-pursuit');
const catalog=require('../src/shared/daily-tasks');
const entry=(type,options={},enabled=true)=>({type,options,enabled});
function fixture(){
 let next=1;const timers=new Map(),calls=[];
 const services={};for(const key of ['sealedNinja','teamDungeon','abundance','arena','rankedBattle']){
  services[key]={active:false,summary:'未启动',completed:0,state(){return {active:this.active,summary:this.summary,completed:this.completed};},
   async start(options,type){this.active=true;this.summary='正在挑战';calls.push([key,'start',options,...(key==='arena'?[type]:[])]);return this.state();},
   async stop(){this.active=false;this.summary='已停止';calls.push([key,'stop']);return this.state();}};
 }
 const q=new DailyQueue(services,{now:()=>1000,setTimeout:f=>{const id=next++;timers.set(id,f);return id;},clearTimeout:id=>timers.delete(id)});
 return {q,services,calls,timers,flush:async()=>{const [id,fn]=timers.entries().next().value || [];if(fn){timers.delete(id);await fn();}}};
}
test('legacy arena plans keep their selected mode and both new tasks can run sequentially',async()=>{
 const f = fixture();
 const rankedDefaults = { attemptMode: 'default', attemptCount: 5 };
 const casualDefaults = { ...rankedDefaults, allowHalfRewards: false };
 const casualCustom = { ...casualDefaults, attemptMode: 'custom', attemptCount: 2 };
 f.q.save([entry('arena', {}, false)]);
 assert.deepEqual(f.q.state().items, [entry('arena-casual', casualDefaults, false)]);
 f.q.save([entry('arena', { mode: 'ranked' }), entry('arena-casual', casualCustom)]);
 assert.deepEqual(f.q.state().items, [entry('arena-ranked', rankedDefaults), entry('arena-casual', casualCustom)]);
 f.q.start();await f.flush();assert.deepEqual(f.calls[0],['arena','start',rankedDefaults,'arena-ranked']);
 f.services.arena.active=false;f.services.arena.summary='竞技场战令已用完';await f.flush();await f.flush();
 assert.equal(f.q.state().results['arena-ranked'],'success');
 assert.deepEqual(f.calls[1],['arena','start',casualCustom,'arena-casual']);
 f.services.arena.active=false;f.services.arena.summary='竞技场日常已结束';await f.flush();await f.flush();
 assert.equal(f.q.state().results['arena-casual'],'success');
});
test('queue validates, saves options and order atomically; snapshots are independent copies',()=>{
 const f=fixture();f.q.save([entry('abundance',{formation:3}),entry('sealed-ninja')]);
 assert.deepEqual(f.q.state().items.map(item=>item.type),['abundance','sealed-ninja']);
 const snapshot=f.q.state();snapshot.items[0].options.formation=8;assert.equal(f.q.state().items[0].options.formation,3);
 for(const items of [[entry('unknown')],[entry('abundance',{formation:9})],[entry('abundance'),entry('abundance')]])assert.throws(()=>f.q.save(items));
 assert.equal(f.q.state().items[0].options.formation,3);assert.equal(f.timers.size,0);
});
test('double arena defaults to auto-match and reports successful completion to the queue',async()=>{
 const f=fixture();
 f.q.save([entry('double-arena'),entry('sealed-ninja')]);
 f.q.start();await f.flush();
 assert.deepEqual(f.calls[0],['arena','start',{teamMode:'auto',formation:0,rewardGoal:'wins'},'double-arena']);
 f.services.arena.active=false;f.services.arena.summary='羁绊对决已完成';
 await f.flush();await f.flush();
 assert.equal(f.q.state().results['double-arena'],'success');
 assert.deepEqual(f.calls[1],['sealedNinja','start',{formation:0}]);
 await f.q.stop();
});
test('double arena forwards both team modes and stops an outdated Flash bridge', async () => {
 const vm = require('node:vm');
 const { Arena } = require('../src/main/arena');
 const calls = [];
 let oldBridge = false;
 const movie = { easyArena(...args) {
  calls.push(args);
  if (args[0] !== 'start') return JSON.stringify({ status: 'stopped' });
  return JSON.stringify({ status: 'ok', teamMode: oldBridge ? undefined : args[8],
    formation: args[3], requireKillBoxes: args[4], batchKillBoxes: true });
 } };
 const api = { async sendCommand(_method, { expression }) {
  return { result: { value: vm.runInNewContext(expression, { document: { querySelectorAll: () => [movie] } }) } };
 } };
 const arena = new Arena(api, () => [1], () => {}, { now: () => 0, setTimeout: () => 1, clearTimeout() {} });
 await arena.start({}, 'double-arena');
 assert.equal(calls.at(-1)[8], 'auto');
 await arena.stop();

 await arena.start({ teamMode: 'premade', formation: 4, rewardGoal: 'wins-and-kills' }, 'double-arena');
 assert.deepEqual(calls.at(-1).slice(3), [4, true, false, 0, false, 'premade']);
 await arena.stop();

 await assert.rejects(arena.start({ teamMode: 'invalid' }, 'double-arena'), /组队方式/);
 oldBridge = true;
 await assert.rejects(arena.start({}, 'double-arena'), /请刷新游戏/);
 assert.equal(arena.active, false);
 assert.equal(calls.at(-1)[0], 'stop');
});
test('double arena keeps one timeout while waiting for a captain or requeuing', async () => {
 const { Arena } = require('../src/main/arena');
 let now = 0, phase = 'matching';
 const arena = new Arena({}, () => [], () => {}, { now: () => now, setTimeout: () => 1, clearTimeout() {} });
 arena.call = async action => {
  if (action === 'start') return { status: 'ok', teamMode: 'auto' };
  if (action === 'state') return { status: 'ok', phase, completed: 0 };
  return { status: 'stopped' };
 };
 await arena.start({}, 'double-arena');
 await arena.tick();
 const deadline = arena.deadline;
 now = deadline - 1;
 phase = 'waitingCaptain';
 await arena.tick();
 assert.match(arena.summary, /队员.*队长/);
 assert.equal(arena.deadline, deadline);
 phase = 'requeue';
 await arena.tick();
 assert.match(arena.summary, /重新匹配/);
 assert.equal(arena.deadline, deadline);
 now = deadline + 1;
 await arena.tick();
 assert.equal(arena.active, false);
 assert.match(arena.summary, /超时/);
});
test('reaching a custom ranked battle count advances the queue to the next task',async()=>{
 const f=fixture(),options={attemptMode:'custom',attemptCount:3,opponent:'random'};
 f.q.save([entry('ranked-battle',options),entry('sealed-ninja',{formation:2})]);
 f.q.start();await f.flush();
 assert.deepEqual(f.calls[0],['rankedBattle','start',options]);
 f.services.rankedBattle.active=false;f.services.rankedBattle.summary='已完成指定场数的排位战';
 await f.flush();await f.flush();
 assert.equal(f.q.state().results['ranked-battle'],'success');
 assert.deepEqual(f.calls[1],['sealedNinja','start',{formation:2}]);
 await f.q.stop();
});
test('finished weekend pursuit in Konoha South advances directly to ranked battle',async()=>{
 const f=fixture(),actions=[];
 const pursuit=new WeekendPursuit(null,()=>[],()=>{},{now:()=>0,setTimeout:()=>1,clearTimeout:()=>{}});
 pursuit.call=async(action)=>{
  actions.push(action);
  if(action==='state')return {status:'ok',activity:'open',command:'ok',remaining:0,tasks:[],scene:2015002,walkable:true};
  if(action==='home')return {status:'pending'};
  return {status:'ok'};
 };
 f.services.weekendPursuit=pursuit;
 f.q.save([entry('weekend-pursuit',{formation:4}),entry('ranked-battle')]);
 f.q.start();await f.flush();
 await pursuit.tick();
 await f.flush();await f.flush();
 assert.deepEqual(actions,['start','state','stop']);
 assert.equal(f.q.state().results['weekend-pursuit'],'success');
 assert.equal(f.calls[0][0],'rankedBattle');
 await f.q.stop();
});
test('sequential execution uses selected options, skips unchecked entries and logs progress once',async()=>{
 const f=fixture();f.q.save([entry('team-dungeon',{formation:4,dungeon:'五影会谈',difficulty:1}),entry('sealed-ninja',{},false),entry('abundance',{formation:2})]);
 f.q.start();await f.flush();assert.equal(f.q.active,true);assert.deepEqual(f.calls[0],['teamDungeon','start',{formation:4,dungeon:'五影会谈',difficulty:1}]);
 assert.throws(()=>f.q.save([]));const logs=f.q.state().activity.length;await f.flush();assert.equal(f.q.state().activity.length,logs,'unchanged state does not spam activity');
 f.services.teamDungeon.active=false;f.services.teamDungeon.summary='奖励次数已用完';await f.flush();await f.flush();assert.equal(f.calls[1][0],'abundance');
 f.services.abundance.active=false;f.services.abundance.summary='体力不足，已停止';await f.flush();await f.flush();assert.equal(f.q.active,false);assert.equal(f.q.state().summary,'队列已完成');assert.equal(f.q.state().results.abundance,'skipped');assert.equal(f.timers.size,0);
});
test('defeat and start errors halt remaining tasks, and rerunning starts the saved plan',async()=>{
 const f=fixture();f.q.save([entry('abundance'),entry('team-dungeon')]);f.q.start();await f.flush();f.services.abundance.active=false;f.services.abundance.summary='本次挑战战败，已停止';await f.flush();
 assert.equal(f.q.active,false);assert.equal(f.calls.length,1);assert.equal(f.q.state().results.abundance,'error');
 f.services.abundance.start=async()=>{throw Error('请先进入游戏');};f.q.start();await f.flush();assert.equal(f.q.active,false);assert.match(f.q.state().activity.at(-1).message,/启动失败/);
});
test('stop cancels a pending start and never advances after its late response',async()=>{
 const f=fixture();let resolve;f.services.abundance.start=()=>{f.services.abundance.active=true;return new Promise(r=>{resolve=r;});};
 f.q.save([entry('abundance'),entry('team-dungeon')]);f.q.start();const start=f.flush();await f.q.stop('游戏页面已变化，任务队列已停止');resolve();await start;
 assert.equal(f.q.active,false);assert.equal(f.timers.size,0);assert.deepEqual(f.calls,[['abundance','stop']]);assert.equal(f.q.state().results.abundance,'stopped');
});
test('separate tabs retain independent plans, activity is bounded and clearing it does not stop a run',async()=>{
 const a=fixture(),b=fixture();a.q.save([entry('sealed-ninja')]);b.q.save([entry('abundance')]);a.q.start();b.q.start();await a.flush();await b.flush();
 for(let i=0;i<250;i++)a.q.record('sealed-ninja','状态 '+i);assert.equal(a.q.state().activity.length,200);assert(b.q.state().activity.length<200);
 a.q.clearActivity();assert.equal(a.q.active,true);assert.equal(a.q.state().activity.length,0);await a.q.stop();assert.equal(b.q.active,true);assert.equal(b.q.state().items[0].type,'abundance');await b.q.stop();
});
test('empty plans cannot run; an already running standalone daily cannot be taken over',()=>{
 const f=fixture();assert.throws(()=>f.q.start());f.q.save([entry('abundance')]);f.services.sealedNinja.active=true;assert.throws(()=>f.q.start());
 assert.equal(catalog.summary({type:'abundance',options:{formation:3}}),'出战编队：编队 3');
});
test('the next task waits for asynchronous cleanup of the previous task',async()=>{
 const f=fixture();f.q.save([entry('abundance'),entry('team-dungeon')]);f.q.start();await f.flush();
 f.services.abundance.active=false;f.services.abundance.summary='奖励次数已用完';
 f.services.abundance.state=()=>({active:false,stopping:true,summary:'奖励次数已用完'});
 await f.flush();await f.flush();assert.equal(f.calls.length,1);
 f.services.abundance.state=()=>({active:false,stopping:false,summary:'奖励次数已用完'});
 await f.flush();await f.flush();assert.equal(f.calls[1][0],'teamDungeon');await f.q.stop();
});

test('completion enters trusteeship only when enabled and waits for its confirmation',async()=>{
 const f=fixture();let calls=0;f.services.trusteeship={active:false,summary:'',state(){return this;},async start(){calls++;this.active=true;},async stop(){this.active=false;}};
 f.q.save([entry('abundance')],true);f.q.start();await f.flush();f.services.abundance.active=false;f.services.abundance.summary='奖励次数已用完';await f.flush();await f.flush();assert.equal(calls,1);assert.equal(f.q.active,true);
 f.services.trusteeship.active=false;f.services.trusteeship.summary='已进入游戏托管';await f.flush();assert.equal(f.q.active,false);assert.match(f.q.summary,/已进入游戏托管/);
});
test('errors and manual stops do not trigger completion trusteeship',async()=>{
 for(const fail of [true,false]){const f=fixture();let calls=0;f.services.trusteeship={active:false,state(){return this;},async start(){calls++;}};f.q.save([entry('abundance')],true);f.q.start();await f.flush();if(fail){f.services.abundance.active=false;f.services.abundance.summary='战败';await f.flush();}else await f.q.stop();assert.equal(calls,0);}
});
