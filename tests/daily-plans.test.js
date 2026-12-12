'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {DailyPlans}=require('../src/main/daily-plans'),{DailyQueue}=require('../src/main/daily-queue');
test('daily plans survive restart per QQ and zone, including task order, toggles, parameters and an empty plan',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'daily-plans-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'daily-plans.json'),store=new DailyPlans(file),key=store.key('123456','884');
 const q=new DailyQueue({});await q.bindProfile(store,key);
 const items=[{type:'team-dungeon',enabled:false,options:{formation:3,dungeon:'五影会谈',difficulty:2}},{type:'wanted',enabled:true,options:{formation:5,soloTeam:false}}];q.save(items,true);
 await q.bindProfile(store,store.key('123456','883'));assert.deepEqual(q.items,[]);q.save([{type:'survival',enabled:true,options:{difficulty:3}}]);
 await q.bindProfile(store,store.key('654321','884'));assert.deepEqual(q.items,[]);
 const fresh=new DailyQueue({});await fresh.bindProfile(new DailyPlans(file),key);assert.deepEqual(fresh.items,items);assert.equal(fresh.trustAfter,true);assert.equal(fresh.active,false);assert.deepEqual(fresh.activity,[]);
 fresh.save([]);const empty=new DailyQueue({});await empty.bindProfile(new DailyPlans(file),key);assert.deepEqual(empty.items,[]);
});
test('failed writes and malformed loaded plans do not replace the current queue',async()=>{
 const q=new DailyQueue({});const items=[{type:'wanted',enabled:true,options:{formation:2,soloTeam:false}}];
 const profile=items=>({activeId:'default',configurations:[{id:'default',name:'配置 1',items,options:{}}]});
 const original=profile(items);
 await q.bindProfile({readProfile:()=>original,writeProfile:()=>{throw Error('disk full');}},'a');
 assert.throws(()=>q.save([]),/disk full/);assert.deepEqual(q.items,items);
 assert.throws(()=>q.configure('create'),/disk full/);assert.equal(q.state().configurations.length,1);
 await assert.rejects(q.bindProfile({readProfile:()=>profile([{type:'bad'}])},'b'));assert.deepEqual(q.items,items);assert.equal(q.profile.key,'a');
 await q.bindProfile({readProfile:()=>{throw Error('should not reload');}},'a');assert.deepEqual(q.items,items);
});
test('legacy queues migrate to configuration 1 and each character retains separate named plans',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'daily-plans-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'daily-plans.json'),key='123456:884',otherKey='123456:883';
 const daily=[{type:'wanted',enabled:true,options:{formation:2,soloTeam:false}}];
 fs.writeFileSync(file,JSON.stringify({format:1,plans:{[key]:{items:daily,options:{trustAfter:true}},[otherKey]:daily}}));
 const store=new DailyPlans(file),q=new DailyQueue({});
 await q.bindProfile(store,key);
 const base=q.state().configurationId;
 assert.deepEqual(q.state().configurations,[{id:base,name:'配置 1'}]);
 assert.equal(q.trustAfter,true);assert.deepEqual(q.items,daily);
 const grouped=q.configure('create').configurationId;
 assert.notEqual(grouped,base);assert.deepEqual(q.items,[]);assert.equal(q.trustAfter,false);
 q.configure('rename',{id:grouped,name:'  组队日常  '});
 const team=[
  {type:'team-dungeon',enabled:true,options:{formation:5,dungeon:'五影会谈',difficulty:1}},
  {type:'befall',enabled:false,options:{formation:3}},
  {type:'double-arena',enabled:true,options:{teamMode:'premade',formation:8,rewardGoal:'wins-and-kills'}},
 ];
 q.save(team,false,grouped);
 const fresh=new DailyQueue({}),reopened=new DailyPlans(file);
 await fresh.bindProfile(reopened,key);
 assert.equal(fresh.state().configurationId,grouped);
 assert.deepEqual(fresh.state().configurations,[{id:base,name:'配置 1'},{id:grouped,name:'组队日常'}]);
 assert.deepEqual(fresh.items,team);assert.equal(fresh.trustAfter,false);
 fresh.configure('select',{id:base});
 assert.deepEqual(fresh.items,daily);assert.equal(fresh.trustAfter,true);
 await fresh.bindProfile(reopened,otherKey);
 assert.deepEqual(fresh.items,daily);assert.equal(fresh.trustAfter,false);assert.equal(fresh.state().configurations.length,1);
 await fresh.bindProfile(reopened,key);
 assert.equal(fresh.state().configurationId,base);
 fresh.configure('select',{id:grouped});
 fresh.configure('delete',{id:grouped});
 assert.equal(fresh.state().configurationId,base);assert.deepEqual(fresh.items,daily);
 assert.throws(()=>fresh.configure('delete',{id:base}),/至少保留/);
});
test('a running queue keeps its own selected configuration and stale selection cannot overwrite another',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'daily-plans-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const store=new DailyPlans(path.join(dir,'daily-plans.json')),key='123456:884';
 const a=new DailyQueue({}),b=new DailyQueue({});
 await a.bindProfile(store,key);await b.bindProfile(store,key);
 const base=a.state().configurationId;
 a.save([{type:'double-arena',enabled:true,options:{}}]);
 a.start(base);
 try{
  const group=b.configure('create').configurationId;
  assert.equal(a.state().configurationId,base);
  assert.throws(()=>a.configure('rename',{id:base,name:'测试'}),/先停止/);
  await a.stop();
  assert.throws(()=>a.save([],true,base),/已切换/);
  assert.throws(()=>a.start(base),/已切换/);
  assert.equal(a.state().configurationId,group);
  assert.deepEqual(a.configure('select',{id:base}).items,[{type:'double-arena',enabled:true,options:{teamMode:'auto',formation:0,rewardGoal:'wins'}}]);
 }finally{await a.stop();}
});
