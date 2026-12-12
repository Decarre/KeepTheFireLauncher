'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),os=require('os');
const Scheduler=require('../src/main/foreground-scheduler');
const {SpeedControl}=require('../src/main/speed');
function setup(t){
 let active=1,metrics=[{pid:100,type:'Pepper Plugin',creationTime:1},{pid:200,type:'Pepper Plugin',creationTime:2},{pid:300,type:'GPU'}];
 const levels=new Map([[100,0],[200,0],[300,0]]),calls=[];
 const scheduler=new Scheduler({getAppMetrics:()=>metrics},{identify:async id=>id===1?100:200},()=>active,()=>{},
  {getPriority:pid=>levels.get(pid),setPriority:(pid,value)=>{calls.push([pid,value]);levels.set(pid,value);}});
 t.after(()=>scheduler.stop());return {scheduler,levels,calls,active:value=>{active=value;},metrics:value=>{metrics=value;}};
}
test('only foreground Flash is raised; switching, losing focus and stopping restore original priorities',async t=>{
 const {scheduler,levels,active}=setup(t);const above=os.constants.priority.PRIORITY_ABOVE_NORMAL;
 await scheduler.update();assert.equal(levels.get(100),above);assert.equal(levels.get(200),0);assert.equal(levels.get(300),0);
 active(2);await scheduler.update();assert.equal(levels.get(100),0);assert.equal(levels.get(200),above);
 active(null);await scheduler.update();assert.equal(levels.get(200),0);
 active(1);await scheduler.update();scheduler.stop();assert.equal(levels.get(100),0);
});
test('no unverified PID, manual high priority or recycled process receives an inappropriate priority',async t=>{
 const {scheduler,levels,calls,active,metrics}=setup(t);
 levels.set(100,os.constants.priority.PRIORITY_HIGH);await scheduler.update();assert.equal(calls.length,0);
 scheduler.speed.identify=async()=>300;await scheduler.update();assert.equal(calls.length,0);
 scheduler.speed.identify=async()=>100;levels.set(100,0);await scheduler.update();
 metrics([{pid:100,type:'Pepper Plugin',creationTime:9}]);levels.set(100,0);await scheduler.update();
 active(null);await scheduler.update();assert.equal(levels.get(100),0);
});
test('focus changes during async identification cannot boost the old game',async t=>{
 const {scheduler,active,calls}=setup(t);let release;scheduler.speed.identify=()=>new Promise(resolve=>{release=resolve;});
 const pending=scheduler.update();active(2);release(100);await pending;assert.equal(calls.length,0);
});
test('loading a new Flash frame discards the in-flight result for the same tab',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const {scheduler,calls}=setup(t);
 let release;
 scheduler.speed.identify=()=>new Promise(resolve=>{release=resolve;});
 const first=scheduler.update();
 scheduler.schedule();
 t.mock.timers.tick(120);
 release(100);
 await first;
 assert.deepEqual(calls,[]);
 scheduler.speed.identify=async()=>200;
 t.mock.timers.tick(120);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,[[200,os.constants.priority.PRIORITY_ABOVE_NORMAL]]);
});
test('foreground scheduling shares one process snapshot with real speed identification', async t => {
  let enumerations = 0;
  let active = 1;
  const levels = new Map([[100, 0], [200, 0]]);
  const app = {getAppMetrics() {
    enumerations++;
    return [{pid:100,type:'Pepper Plugin',creationTime:1},{pid:200,type:'Pepper Plugin',creationTime:2}];
  }};
  const speed = new SpeedControl(app, (...parts) => parts.join('/'), '.', () => {});
  for (const [id, pid] of [[1,100],[2,200]]) speed.entries.set(id, {contents:{id}, pid});
  const scheduler = new Scheduler(app, speed, () => active, () => {}, {
    getPriority: pid => levels.get(pid), setPriority: (pid, priority) => levels.set(pid,priority)
  });
  t.after(() => scheduler.stop());
  for (const selected of [1, 1, 2, null]) {
    active = selected;
    const before = enumerations;
    await scheduler.update();
    assert.equal(enumerations - before, 1);
  }
  assert.deepEqual([...levels.values()], [0, 0]);
  await scheduler.update();
  assert.equal(enumerations, 4);
});

test('foreground scheduling makes no further checks after identifying a ready plugin', async t => {
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {scheduler,calls} = setup(t);
  let snapshots=0;
  const plugins=scheduler.plugins.bind(scheduler);
  scheduler.plugins=()=>{snapshots++;return plugins();};
  const advance=async ms=>{
    t.mock.timers.tick(ms);
    await new Promise(resolve=>setImmediate(resolve));
  };

  await advance(30000);
  assert.equal(snapshots,0);
  scheduler.schedule();
  scheduler.schedule();
  await advance(120);
  assert.equal(snapshots,1);
  assert.equal(calls.length,1);
  await advance(30000);
  assert.equal(snapshots,1);
  assert.equal(scheduler.pending,null);
});

test('missing Flash uses bounded retries and stops on blur or after identification', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const {scheduler,levels,active,metrics} = setup(t);
  let snapshots=0,identifications=0;
  const plugins=scheduler.plugins.bind(scheduler);
  scheduler.plugins=()=>{snapshots++;return plugins();};
  scheduler.speed.identify=async id=>{identifications++;return id===1?100:200;};
  const advance=async ms=>{
    t.mock.timers.tick(ms);
    await new Promise(resolve=>setImmediate(resolve));
  };

  metrics([]);
  scheduler.schedule();
  for (const delay of [120,500,1000,2000,4000,8000]) await advance(delay);
  assert.equal(snapshots,6);
  assert.equal(identifications,0);
  await advance(30000);
  assert.equal(snapshots,6);

  scheduler.schedule();
  await advance(120);
  active(null);
  scheduler.schedule();
  await advance(120);
  await advance(30000);
  assert.equal(snapshots,7);

  active(1);
  scheduler.schedule();
  await advance(120);
  metrics([{pid:100,type:'Pepper Plugin',creationTime:1}]);
  await advance(500);
  assert.equal(levels.get(100),os.constants.priority.PRIORITY_ABOVE_NORMAL);
  await advance(30000);
  assert.equal(snapshots,9);
  assert.equal(identifications,1);
});
