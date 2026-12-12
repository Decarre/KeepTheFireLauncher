'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const {Wanted}=require('../src/main/wanted');
function fixture({manager=false,active=false,remaining=2,instant=true,soloTeam=false}={}){
 let now=0;const calls=[],logs=[];const s={status:'ok',command:'ok',remaining,level:100,tasks:[{id:3,state:active?'active':'available',cost:0,level:10},{id:2,state:'available',cost:0,level:10}],battles:0,busy:false,uiBusy:false,engaged:false,moving:false,village:false,managerReady:false,scene:10,x:0,y:0};
 const q=new Wanted({},()=>[],m=>logs.push(m),{now:()=>now,setTimeout:()=>1,clearTimeout:()=>{}});
 q.call=async action=>{calls.push([action,q.taskId,s.remaining]);if(action!=='state')s.command='ok';const row=s.tasks.find(t=>t.id===q.taskId);
  if(action==='state')return s;
  if(action==='createTeam'){s.joined=true;s.teamReady=false;}
  if(action==='lockTeam')s.teamReady=true;
  if(action==='leaveTeam'){s.joined=false;s.teamReady=false;}
  if(action==='receive'){
   if(manager && !s.managerReady){s.command='failed';return {status:'failed'};}
   assert(!s.tasks.some(t=>['active','reward'].includes(t.state)),'never accepts a second task while one is unfinished');row.state='active';s.remaining--;s.managerReady=false;
  }
  if(action==='navigate' && instant){s.village=false;s.managerReady=false;s.scene=20;s.battles++;row.state='other';}
  if(action==='reward')row.state='other';
  if(action==='home'){s.village=true;s.scene=1;s.managerReady=false;}
  if(action==='manager'){assert(s.village);s.managerReady=true;}
  return {status:'ok'};
 };
 return {q,s,calls,logs,advance:n=>now+=n,run:async()=>{for(let i=0;i<40 && q.active;i++)await q.tick();}};
}
test('remote receive alternates one accept/one target, completes final accepted task at zero remaining, then returns home',async()=>{
 const f=fixture();await f.q.start();await f.run();assert.equal(f.q.completed,2);assert.equal(f.q.summary,'通缉任务已完成，已返回木叶村');assert.deepEqual(f.calls.filter(c=>['receive','navigate'].includes(c[0])).map(c=>c[0]),['receive','navigate','receive','navigate']);assert.equal(f.calls.filter(c=>c[0]==='navigate').at(-1)[2],0);assert.equal(f.calls.filter(c=>c[0]==='home').length,1);assert(!f.calls.some(c=>c[0]==='manager'));
});
test('group wanted tasks finish and return home without changing the existing team',async()=>{
 const f=fixture();Object.assign(f.s,{joined:true,groupReady:true});
 await f.q.start({formation:0,soloTeam:'group'});await f.run();
 assert.equal(f.q.completed,2);assert.equal(f.q.summary,'通缉任务已完成，已返回木叶村');
 assert.equal(f.s.joined,true);
 const actions=f.calls.map(([action])=>action);
 assert(actions.includes('home'));assert(!actions.some(action=>['createTeam','lockTeam','leaveTeam'].includes(action)));
});
test('group wanted stops before accepting another task if the bridge cannot confirm the team',async()=>{
 const f=fixture();Object.assign(f.s,{joined:true,groupReady:false});
 await f.q.start({formation:0,soloTeam:'group'});await f.q.tick();
 assert.match(f.q.summary,/无法确认多人队伍状态/);assert.equal(f.s.joined,true);
 assert.deepEqual(f.calls.map(([action])=>action),['start','state','stop']);
});
test('a refused remote accept falls back to home and manager, and every subsequent cycle returns home before the manager',async()=>{
 const f=fixture({manager:true});await f.q.start();await f.run();assert.equal(f.q.completed,2);assert.equal(f.q.managerRequired,true);assert.equal(f.calls.filter(c=>c[0]==='home').length,3);assert.equal(f.calls.filter(c=>c[0]==='manager').length,2);assert.equal(f.calls.filter(c=>c[0]==='receive').length,3);assert.match(f.q.summary,/已返回木叶村/);
});
test('already accepted final task is completed even when no more accepts remain',async()=>{
 const f=fixture({active:true,remaining:0});await f.q.start();await f.run();assert.equal(f.q.completed,1);assert(!f.calls.some(c=>c[0]==='receive'));assert(f.calls.some(c=>c[0]==='navigate'));
});
test('rewardable task is claimed before accepting another, and paid tasks are never accepted',async()=>{
 const f=fixture({remaining:0});f.s.tasks[0].state='reward';await f.q.start();await f.run();assert.equal(f.q.completed,1);assert(f.calls.some(c=>c[0]==='reward'));assert(!f.calls.some(c=>c[0]==='receive'));
 const p=fixture();p.s.tasks.forEach(t=>t.cost=5);await p.q.start();await p.run();assert.match(p.q.summary,/免费领取/);assert(!p.calls.some(c=>c[0]==='receive'));
});
test('stationary navigation is retried finitely, defeat stops, stop ignores late responses',async()=>{
 const f=fixture({instant:false});await f.q.start();for(let i=0;i<20 && f.q.active;i++){f.advance(21000);await f.q.tick();}assert.equal(f.calls.filter(c=>c[0]==='navigate').length,3);assert.equal(f.calls.filter(c=>c[0]==='home').length,1);assert.equal(f.calls.filter(c=>c[0]==='receive').length,1);assert.match(f.q.summary,/多次未推进/);
 const b=fixture();await b.q.start();b.s.failed='本次挑战战败，已停止';await b.q.tick();assert(!b.q.active);
 const c=fixture();await c.q.start();let resolve;c.q.call=a=>a==='state'?new Promise(r=>resolve=r):Promise.resolve({status:'ok'});const pending=c.q.tick();await c.q.stop();resolve(c.s);await pending;assert.equal(c.q.summary,'已停止');assert(!c.calls.some(x=>x[0]==='home'));
});
test('after the first task, the next route is cleared and waits for walking to unlock',async()=>{
 const f=fixture({instant:false});await f.q.start();for(let i=0;i<10 && f.q.phase!=='travel';i++)await f.q.tick();
 f.s.battles++;f.s.tasks[0].state='other';
 for(let i=0;i<10 && f.q.phase!=='preparing';i++)await f.q.tick();
 assert.equal(f.q.completed,1);assert.equal(f.calls.filter(c=>c[0]==='receive').length,2);
 f.s.walkable=false;for(let i=0;i<3;i++)await f.q.tick();assert.equal(f.calls.filter(c=>c[0]==='navigate').length,1);
 f.s.walkable=true;await f.q.tick();assert.equal(f.calls.filter(c=>c[0]==='navigate').length,2);
 assert.equal(f.calls.filter(c=>c[0]==='prepareNavigation').length,2);
});
test('a delayed target on the current map can resume the same accepted task after a route failure',async()=>{
 const f=fixture({instant:false});const original=f.q.call;
 f.q.call=async action=>{
  const result=await original(action);
  if(action==='navigate' && f.calls.filter(c=>c[0]==='navigate').length===1){
   f.s.command='failed';f.s.targetStatus='waiting';return {status:'failed'};
  }
  return result;
 };
 await f.q.start();for(let i=0;i<10 && f.q.phase!=='travel';i++)await f.q.tick();
 const id=f.q.taskId;
 await f.q.tick();assert.match(f.q.summary,/等待通缉忍者出现/);
 f.advance(2999);await f.q.tick();assert.equal(f.q.phase,'travel');
 f.s.targetStatus='ready';await f.q.tick();assert.equal(f.q.phase,'preparing');
 await f.q.tick();assert.equal(f.q.phase,'travel');assert.equal(f.q.taskId,id);
 assert.equal(f.calls.filter(c=>c[0]==='navigate').length,2);
 assert.equal(f.calls.filter(c=>c[0]==='receive').length,1);
 assert(!f.calls.some(c=>c[0]==='home'));
});
test('waiting for a target that never appears has bounded reroutes and a specific stop reason',async()=>{
 const f=fixture({instant:false});const original=f.q.call;
 f.q.call=async action=>{
  const result=await original(action);
  if(action==='navigate'){f.s.command='waiting';f.s.targetStatus='waiting';return {status:'waiting'};}
  return result;
 };
 await f.q.start();
 for(let i=0;i<22 && f.q.active;i++){await f.q.tick();if(f.q.phase==='travel')f.advance(3000);}
 assert.equal(f.calls.filter(c=>c[0]==='navigate').length,3);
 assert.equal(f.calls.filter(c=>c[0]==='home').length,1);
 assert.equal(f.calls.filter(c=>c[0]==='receive').length,1);
 assert.match(f.q.summary,/等待通缉忍者出现超时/);
});
test('a stalled accepted task returns home once and resumes the same task without receiving another',async()=>{
 const f=fixture({instant:false});await f.q.start();
 for(let i=0;i<15 && f.q.phase!=='recoveryHome';i++){await f.q.tick();if(f.q.phase==='travel')f.advance(21000);}
 assert.equal(f.q.phase,'recoveryHome');const id=f.q.taskId;
 await f.q.tick();assert.equal(f.q.phase,'preparing');await f.q.tick();assert.equal(f.q.phase,'travel');assert.equal(f.q.taskId,id);
 assert.equal(f.calls.filter(c=>c[0]==='receive').length,1);assert.equal(f.q.completed,0);
 f.s.battles++;f.s.tasks.find(t=>t.id===id).state='other';await f.q.tick();await f.q.tick();assert.equal(f.q.completed,1);
});
test('formation validation and server completion confirmation prevent premature next acceptance',async()=>{
 const f=fixture({instant:false});await assert.rejects(f.q.start({formation:10}));await f.q.start({formation:2});await f.q.tick();assert.equal(f.calls.at(-1)[0],'formation');await f.q.tick();await f.q.tick();f.s.battles++;await f.q.tick();await f.q.tick();assert.equal(f.calls.filter(c=>c[0]==='receive').length,1);f.s.tasks[0].state='other';await f.q.tick();assert.equal(f.q.completed,1);
});

test('solo team setup precedes task acceptance and leaves after returning home',async()=>{
 const f=fixture();await f.q.start({formation:0,soloTeam:true});await f.run();assert.equal(f.q.completed,2);assert.equal(f.s.joined,false);
 const calls=f.calls.map(x=>x[0]);assert(calls.indexOf('createTeam')<calls.indexOf('lockTeam'));assert(calls.indexOf('lockTeam')<calls.indexOf('receive'));assert(calls.indexOf('home')<calls.indexOf('leaveTeam'));
 const bad=fixture();await assert.rejects(bad.q.start({formation:0,soloTeam:'true'}));
});
test('solo team tasks wait for confirmed closed auto-join, and halt when its state changes',async()=>{
 const f=fixture({instant:false});await f.q.start({formation:0,soloTeam:true});await f.q.tick();await f.q.tick();f.s.teamReady=false;
 await f.q.tick();assert(!f.calls.some(x=>x[0]==='receive'));f.s.teamReady=true;await f.q.tick();assert(f.calls.some(x=>x[0]==='receive'));
 f.s.teamReady=false;await f.q.tick();assert(!f.q.active);
});
