'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),os=require('os');
const {Activities}=require('../src/main/timed-activities');
const {activityWindow}=require('../src/main/fairy-activity');
test('activity preferences inherit legacy values, isolate roles and reject stale edits',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timed-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'activities.json');
 const a=new Activities(file,()=>true);
 const c={fairyActivity:{completed:new Set(),stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 a.bind(c,'1:2');const old=a.state(c);
 assert.equal(old.value.arena,true);
 assert.throws(()=>a.state(c,{...old,value:{...old.value,beastCapture:true,beastMode:'manual'}}),/预约日/);
 old.value.arena=false;a.state(c,old);
 assert.equal(c.fairyActivity.allowed('arena'),false);
 assert.equal(new Activities(file,()=>true).read('1:2').arena,false);
 a.bind(c,'1:3');assert.equal(a.state(c).value.arena,true);
 assert.throws(()=>a.state(c,old),/变化/);a.release(c);
 assert.throws(()=>a.state(c),/角色/);
});
test('same tab isolates completed windows and cancels old timers on role change',()=>{
 const a=new Activities('',()=>false);
 const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 a.bind(c,'1:1');
 const key=activityWindow(Date.now(),'arena').key;
 c.fairyActivity.completed.add(key);
 a.bind(c,'1:2');

 assert.equal(a.state(c).windows.arena.finished,false);
 a.bind(c,'1:1');
 assert.equal(a.state(c).windows.arena.finished,true);
 a.release(c);
});

test('live legacy changes reach only inherited roles and saving a reminder preserves pending signup',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timed-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let enabled=true,stops=0;
 const a=new Activities(path.join(dir,'activities.json'),()=>enabled);
 const c={fairyActivity:{stop(){stops++;}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 a.bind(c,'1:1',()=>{});
 t.after(()=>a.release(c));
 enabled=false;a.refreshDefaults();
 assert.equal(c.fairyActivityEnabled(),false);
 const before=stops, state=a.state(c);
 state.value.beastMode='manual';
 a.state(c,state);
 enabled=true;a.refreshDefaults();
 assert.equal(c.fairyActivityEnabled(),false);
 assert.equal(stops,before);
 a.release(c);
});

test('editing the other activity does not cancel a signup in progress',t=>{
 const old=Date.now;
 t.after(()=>{Date.now=old;});
 Date.now=()=>Date.parse('2026-12-12T07:36:00Z');
 const a=new Activities('',()=>true);
 const c={fairyActivity:{active:true,stop(){this.request=null;}},updateFairyActivity(){}};
 const binding={};
 a.apply(c,binding,a.read('1:1'));
 c.fairyActivity.request='pending';
 a.apply(c,binding,{...binding.value,battlefield:false});
 assert.equal(c.fairyActivity.request,'pending');
 assert.equal(c.fairyActivity.allowed('battlefield'),false);
 a.apply(c,binding,{...binding.value,arena:false});
 assert.equal(c.fairyActivity.request,null);
});

test('old reminders never grant permission to enter, manual reservations use Beijing weekdays',()=>{
 const {schedule,due}=require('../src/main/beast-schedule');
 const at=t=>Date.parse('2026-12-13T'+t+':00+08:00');
 assert.equal(due(schedule({beastAuto:true,beast:'18:00'}),at('18:30')),false);
 const auto=schedule({beastCapture:true});
 assert.equal(due(auto,at('17:59')),false);
 assert.equal(due(auto,at('18:00')),true);
 assert.equal(due(auto,at('22:59')),true);
 assert.equal(due(auto,at('23:00')),false);
 const manual=schedule({...auto,beastMode:'manual',captureDays:[0,3],captureTime:'19:35'});
 assert.equal(due(manual,at('19:34')),false);
 assert.equal(due(manual,at('19:35')),true);
 assert.equal(due(manual,at('19:35')+86400000),false);
 for(const captureDays of [[],[1,2,3],[1,1],[9],['1'],null])assert.throws(()=>schedule({...manual,captureDays}),/预约/);
 for(const captureTime of ['17:59','23:00','21:60',''])assert.throws(()=>schedule({...manual,captureTime}),/北京时间/);
});
test('daily reservation persists through saves and restarts, isolates roles and resets the next day',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'activity-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'state.json');
 let now=Date.parse('2026-12-13T18:15:00+08:00');
 t.mock.method(Date,'now',()=>now);
 const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 const a=new Activities(file,()=>false);
 a.bind(c,'one');
 const state=a.state(c);
 assert.equal(state.captureStatus,'');
 state.value.beastCapture=true;
 a.state(c,state);
 const b=a.bindings.get(c);
 assert.ok(a.canCapture(b,now));
 a.reserveCapture(b,true);
 assert.throws(()=>a.reserveCapture(b,true),/已启动/);
 a.state(c,a.state(c));
 assert.match(a.state(c).captureStatus,/今日已启动/);
 const restored=new Activities(file,()=>false);
 restored.bind(c,'two');
 assert.equal(restored.state(c).captureStatus,'');
 restored.bind(c,'one');
 assert.equal(restored.canCapture(restored.bindings.get(c),now),false);
 now+=86400000;
 assert.ok(restored.canCapture(restored.bindings.get(c),now));
});
test('pending scheduler never overlaps or resurrects after release',async t=>{
 const {watch,schedule}=require('../src/main/beast-schedule');
 t.mock.method(Date,'now',()=>Date.parse('2026-12-13T18:15:00+08:00'));
 const jobs=[];
 t.mock.method(global,'setTimeout',(fn,ms)=>{jobs.push({fn,ms});});
 let finish,active=true;
 const b={token:'a',value:schedule({beastCapture:true}),capture:()=>new Promise(resolve=>{finish=resolve;})};
 watch(b,()=>active);
 assert.equal(jobs[0].ms,5000);
 const work=jobs.shift().fn();
 assert.equal(jobs.length,0);
 finish();await work;
 assert.equal(jobs[0].ms,60000);
 const again=jobs.shift().fn();
 active=false;finish();await again;
 assert.equal(jobs.length,0);
});

test('capture ignores idle fairy timers but respects live events, quiz and stopping tasks',()=>{
 const a=new Activities('',()=>false);
 const fairy={active:true,allowed:()=>true,completed:new Set()};
 const quiz={active:false},task={};
 const c={fairyActivity:fairy,meowQuiz:{state:()=>quiz},dailyQueue:{services:{task}}};
 const monday=Date.parse('2026-12-14T18:30:00+08:00');
 const tuesday=Date.parse('2026-12-15T19:31:00+08:00');
 assert.equal(a.busy(c,monday),false);
 assert.equal(a.busy(c,tuesday),true);
 fairy.allowed=kind=>kind==='arena';
 assert.equal(a.busy(c,tuesday),false);
 fairy.allowed=()=>true;
 fairy.completed.add(activityWindow(tuesday).key);
 assert.equal(a.busy(c,tuesday),false);
 for(const key of ['starting','active','stopping']){
  quiz[key]=true;
  assert.equal(a.busy(c,monday),true);
  quiz[key]=false;
 }
 task.stopCount=1;
 assert.equal(a.busy(c,monday),true);
});
test('Thursday fox is opt-in and uses Beijing time, independently of beast settings',()=>{
 const {foxDue}=require('../src/main/beast-schedule');
 const at=t=>Date.parse('2026-12-17T'+t+'+08:00');
 assert.equal(foxDue({},at('20:10')),false);
 const value={autoFox:true};
 for(const [time,expected] of [['20:09:59',false],['20:10',true],['20:59:59',true],['21:00',false]])
   assert.equal(foxDue(value,at(time)),expected);
 assert.equal(foxDue(value,at('20:10')+86400000),false);
});
test('all six switches persist and fox and beast reservations survive save and restart',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'all-timed-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'config.json');
 let now=Date.parse('2026-12-17T20:10:00+08:00');
 t.mock.method(Date,'now',()=>now);
 const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 const a=new Activities(file,()=>false);
 a.bind(c,'one');
 t.after(()=>a.release(c));
 const s=a.state(c);
 assert.equal(s.value.autoFox,false);
 const keys=['battlefield','arena','autoWar','autoCross','beastCapture','autoFox'];
 for(const k of keys)s.value[k]=true;
 a.state(c,s);
 const b=a.bindings.get(c);
 assert.equal(b.gvg.mode,'both');
 a.reserveFox(b,true);
 assert.throws(()=>a.reserveFox(b,true),/已启动/);
 a.reserveCapture(b,true);
 a.state(c,a.state(c));
 const next=new Activities(file,()=>false);
 next.bind(c,'one');
 t.after(()=>next.release(c));
 const saved=next.state(c);
 for(const k of keys)assert.equal(saved.value[k],true);
 assert.ok(saved.reserved&&saved.foxReserved);
 now+=7*86400000;
 assert.equal(next.state(c).foxReserved,false);
 assert.ok(next.canFox(next.bindings.get(c),now));
});
test('fox-only schedule fires, and a reserved fox entry defers concurrent beast capture',async t=>{
 const {watch}=require('../src/main/beast-schedule');
 t.mock.method(Date,'now',()=>Date.parse('2026-12-17T20:10:00+08:00'));
 for(const beastCapture of [true,false]){
   const jobs=[],calls=[];
   const timer=t.mock.method(global,'setTimeout',fn=>jobs.push(fn));
   const binding={token:'role',value:{autoFox:true,beastCapture,beastMode:'auto'},
    capture:async(token,kind)=>{calls.push([token,kind]);return true;}};
   watch(binding,()=>true);
   await jobs.shift()();
   assert.deepEqual(calls,[['role','fox']]);
   assert.equal(jobs.length,1);
   timer.mock.restore();
 }
});
