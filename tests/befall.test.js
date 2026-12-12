'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const {Befall}=require('../src/main/befall');
function fixture(){const calls=[];let s={status:'ok',command:'ok',today:2,week:2,available:true,difficulty:3,engaged:false,rewardDone:false};const q=new Befall({},()=>[],()=>{},{now:()=>0,setTimeout:()=>1,clearTimeout:()=>{}});q.call=async a=>{calls.push(a);return a==='state'?s:a==='closePanel'?{status:'pending'}:{status:'ok'};};return {q,s,calls};}
test('befall validates formation and defaults to current team, uses server rewards and waits for reward completion',async()=>{
 const f=fixture();await assert.rejects(f.q.start({formation:9}));await f.q.start({formation:2});assert.equal(f.q.options.formation,2);await f.q.tick();assert.equal(f.calls.at(-1),'formation');await f.q.tick();assert.equal(f.calls.at(-1),'enter');f.s.engaged=true;await f.q.tick();assert.equal(f.q.phase,'battle');f.s.rewardDone=true;await f.q.tick();assert.equal(f.q.completed,1);assert.equal(f.calls.at(-1),'list');f.s.rewardDone=false;f.s.today=1;f.s.week=1;await f.q.tick();assert.equal(f.calls.at(-1),'enter');
});
test('befall stops on ordinary rewards zero even if guild rewards exist and closes before completion',async()=>{
 const f=fixture();await f.q.start();f.s.today=0;f.s.week=0;f.s.guildTimes=4;await f.q.tick();assert.equal(f.calls.at(-1),'closePanel');assert(f.q.active);f.s.panelClosed=true;await f.q.tick();assert.equal(f.q.summary,'奖励次数已用完');
});
test('befall stops safely after closure, insufficient stamina, or defeat',async()=>{
 const f=fixture();await f.q.start();f.s.unavailableReason='强者降临当前未开放';await f.q.tick();assert.equal(f.q.summary,f.s.unavailableReason);delete f.s.unavailableReason;await f.q.start();f.s.blockedReason='体力不足';await f.q.tick();assert.equal(f.q.summary,'体力不足');delete f.s.blockedReason;await f.q.start();await f.q.tick();f.s.engaged=true;f.s.failed='本次挑战战败，已停止';await f.q.tick();assert(!f.q.active);
});
test('befall refreshes unchanged reward counts once before deciding whether to continue', async () => {
 for (const counter of [null, 'week', 'guildTimes']) {
  const f = fixture();
  f.s.guildTimes = 2;
  await f.q.start();
  await f.q.tick();
  f.s.rewardDone = true;
  await f.q.tick();
  f.s.rewardDone = false;
  const reads = f.calls.filter(call => call === 'list').length;
  await f.q.tick();
  assert(f.q.active);
  assert.match(f.q.summary, /重新检查奖励次数/);
  assert.equal(f.calls.at(-1), 'list');
  if (counter) f.s[counter]--;
  await f.q.tick();
  assert.equal(f.calls.filter(call => call === 'list').length, reads + 1);
  if (counter) {
   assert(f.q.active);
   assert.equal(f.calls.at(-1), 'enter');
  } else {
   assert.equal(f.q.active, false);
   assert.match(f.q.summary, /未减少/);
  }
 }
});
