'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { SpeedControl, validRate, RATES } = require('../src/main/speed');
function setup(t) {
  let metrics = [{pid:100,type:'Renderer'},{pid:200,type:'Tab'},{pid:300,type:'Pepper Plugin'}];
  const control = new SpeedControl({getAppMetrics:()=>metrics}, (...parts)=>parts.join('/'), '.', ()=>{});
  control.available = ()=>true;
  const commands = [];
  const response = args => ({ok:true,ready:true,pid:Number(args[1]),owner:process.pid,hooks:4,hits:100,rate:args[0]==='rate'?Number(args[3]):1});
  control.run = async args => { commands.push(args); return response(args); };
  t.after(()=>control.stop());
  const guest = new EventEmitter(); guest.isDestroyed=()=>false;
  guest.getOSProcessId=()=>{throw new Error('Renderer PID must never be queried for injection');};
  return {control,commands,guest,response,metrics:value=>{metrics=value;}};
}
test('only Flash is injected; owner and target identify every rate command', async t=>{
  const {control,commands,guest}=setup(t); control.track(guest);
  await control.set(2);
  assert.deepEqual(commands.filter(c=>c[0]==='inject').map(c=>c[1]),['300']);
  assert.deepEqual(commands.find(c=>c[0]==='rate'),['rate','300',String(process.pid),'2']);
  await control.scan(); assert.equal(commands.length,2);
  await control.set(1); assert.equal(commands.at(-1)[3],'1');
  assert.equal(control.rescans.size,0); assert.equal(control.timer,null);
});
test('failed injection can retry and exited plugin processes are pruned',async t=>{
  const {control,commands,response,metrics}=setup(t);
  let fail=true;
  control.run=async args=>{commands.push(args);return args[0]==='inject'&&fail?null:response(args);};
  await assert.rejects(control.set(2)); assert.equal(control.rate,1); assert.equal(control.injected.size,0);
  fail=false; await control.set(2); assert.deepEqual([...control.injected],[300]);
  metrics([]); await control.set(1); assert.equal(control.injected.size,0); assert.equal(control.applied.size,0);
});
test('concurrent scans share one task and delayed retries are replaced',async t=>{
  const {control,response}=setup(t); let release,injections=0;
  control.rate=2;
  control.run=args=>args[0]==='inject'?(injections++,new Promise(resolve=>{release=()=>resolve(response(args));})):Promise.resolve(response(args));
  const first=control.scan(),second=control.scan(); assert.equal(first,second); assert.equal(injections,1);
  release(); await first;
  control.scheduleRescans();control.scheduleRescans();assert.equal(control.rescans.size,3);
  control.stop();assert.equal(control.rescans.size,0);
});
test('range and ordered toggles; 1x never injects and late Flash inherits selected rate',async t=>{
  const {control,commands,metrics}=setup(t);
  assert(!RATES.includes(20));
  for(const n of [0.5,0.75,1,2.75,20])assert(validRate(n));
  for(const n of [0,0.49,20.01,Infinity,NaN,'2'])assert(!validRate(n));
  await control.set(1);assert.equal(commands.length,0);
  metrics([]);await control.set(2.75);assert(control.timer);
  metrics([{pid:500,type:'PPAPI Plugin'}]);await control.scan();
  assert.deepEqual(commands.at(-1),['rate','500',String(process.pid),'2.75']);
  await control.set(1);assert.equal(control.timer,null);
  const before=commands.length;control.refresh();await Promise.resolve();assert.equal(commands.length,before);
  await Promise.all([control.toggle(0.75),control.toggle(0.75)]);assert.equal(control.rate,1);
  await assert.rejects(control.set(21));
});
test('a failed rate update rolls already changed Flash processes back',async t=>{
  const {control,commands,response,metrics}=setup(t);
  metrics([{pid:300,type:'Pepper Plugin'},{pid:400,type:'Pepper Plugin'}]);await control.set(2);
  control.run=async args=>{commands.push(args);return args[0]==='rate'&&args[1]==='400'&&args[3]==='10'?null:response(args);};
  await assert.rejects(control.set(10));assert.equal(control.rate,2);
  assert.equal(control.applied.get(300),2);assert.equal(control.applied.get(400),2);
  assert.deepEqual(commands.at(-1),['rate','300',String(process.pid),'2']);
});

function separateTabs(t) {
  const setupResult=setup(t),{control,commands,response,metrics}=setupResult;
  metrics([{pid:300,type:'Pepper Plugin'},{pid:400,type:'Pepper Plugin'}]);
  const bindings=new Map([[201,300],[202,400]]);
  for(const id of [201,202]){
    const guest=new EventEmitter();guest.id=id;guest.isDestroyed=()=>false;
    guest.debugger=new EventEmitter();guest.debugger.isAttached=()=>true;guest.debugger.sendCommand=async()=>({});
    control.track(guest);
  }
  control.mark=async()=>1;
  control.run=async args=>{commands.push(args);if(args[0]==='identify'){
    const entry=[...control.entries.values()].find(e=>e.token===args[3]);
    return {ok:true,found:bindings.get(entry.contents.id)===Number(args[1])};
  }return response(args);};
  return {...setupResult,bindings};
}
test('individual mode identifies tabs, keeps their rates, and applies toggles only to the requested tab',async t=>{
  const {control,commands,metrics}=separateTabs(t);
  await control.setMode('tab');await control.set(2,201);await control.set(4,202);
  assert.equal(control.applied.get(300),2);assert.equal(control.applied.get(400),4);
  assert.equal(control.getRate(201),2);assert.equal(control.getRate(202),4);
  await control.toggle(10,201);assert.equal(control.getRate(201),1);assert.equal(control.getRate(202),4);
  await control.toggle(10,201);assert.equal(control.getRate(201),10);
  const before=commands.filter(c=>c[0]==='rate').length;await assert.rejects(control.set(2,999));
  assert.equal(commands.filter(c=>c[0]==='rate').length,before);
  metrics([{pid:400,type:'Pepper Plugin'}]);control.entries.get(201).contents.emit('destroyed');await control.scan();
  assert(!control.entries.has(201));assert.equal(control.applied.get(400),4);
});
test('switching modes resets all rates and leaves new tabs at 1x',async t=>{
  const {control}=separateTabs(t);
  await control.set(10);await control.setMode('tab');
  assert.equal(control.getRate(201),1);assert.equal(control.getRate(202),1);
  assert.equal(control.applied.get(300),1);assert.equal(control.applied.get(400),1);
  await control.set(4,201);await control.setMode('global');assert.equal(control.rate,1);
  assert.equal(control.applied.get(300),1);assert.equal(control.applied.get(400),1);
  await assert.rejects(control.setMode('invalid'));
});
test('closing the last accelerated tab clears periodic scans and restores its lingering Flash process', async t => {
  const {control} = separateTabs(t);
  await control.setMode('tab');
  await control.set(2, 201);
  assert(control.timer);
  assert(control.rescans.size > 0);

  control.entries.get(201).contents.emit('destroyed');
  assert.equal(control.timer, null);
  assert.equal(control.rescans.size, 0);
  await control.scanTask;
  assert.equal(control.applied.get(300), 1);
  assert.equal(control.getRate(202), 1);

  await control.set(4, 202);
  assert(control.timer);
  assert(control.rescans.size > 0);
});
test('unconfirmed or shared plugin ownership cannot change another tab rate',async t=>{
  const {control,commands,bindings}=separateTabs(t);await control.setMode('tab');
  bindings.set(201,999);await assert.rejects(control.set(10,201),/无法确认/);
  assert.equal(commands.filter(c=>c[0]==='rate').length,0);
  bindings.set(201,300);bindings.set(202,300);
  await assert.rejects(control.set(10,201),/共用/);
  assert.equal(control.getRate(201),1);assert.equal(control.getRate(202),1);
  assert.equal(commands.filter(c=>c[0]==='rate').length,0);
});
test('reset restores every plugin without changing the saved individual mode',async t=>{
  const {control}=separateTabs(t);await control.setMode('tab');await control.set(10,201);await control.set(4,202);
  await control.reset();assert.equal(control.mode,'tab');assert.equal(control.getRate(201),1);assert.equal(control.getRate(202),1);
  assert.equal(control.applied.get(300),1);assert.equal(control.applied.get(400),1);assert.equal(control.timer,null);
});
