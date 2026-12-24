'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {StutterLog,writer,collect}=require('../src/main/stutter-log');
function setup(t){
 let now=0;
 const events=[];
 const lag=new StutterLog({metrics:()=>({}),now:()=>now,write:e=>events.push(e)});
 t.after(()=>lag.stop());
 lag.watch(4);
 return {lag,events,step:(ms,fps)=>{now+=ms;if(fps!=null)lag.frame(4,fps);lag.tick();}};
}
test('bounded history, low FPS, cooldown, follow-up, stop',t=>{
 const {lag,step,events}=setup(t);
 for(let i=0;i<40;i++)step(1000,30);
 assert.equal(events.length,0);
 step(1000,8);step(1000,9);
 assert.equal(events[0].reason,'low-fps');
 assert.equal(events[0].samples.length,7);
 for(let i=0;i<6;i++)step(1000,7);
 assert.deepEqual(events.map(e=>e.reason),['low-fps','follow-up']);
 lag.forget(4);assert.equal(lag.timer,null);
 lag.event('manual',undefined,undefined,true);
 assert.ok(events[2].samples.length>1);
 lag.enabled=false;lag.stop();lag.watch(5);
 assert.equal(lag.timer,null);assert.equal(lag.history.length,0);
});
test('no reports before Flash starts, then detect silence and discard hidden frames',t=>{
 const {lag,step,events}=setup(t);
 for(let i=0;i<8;i++)step(1000);
 assert.equal(events.length,0);
 step(1000,30);
 for(let i=0;i<4;i++)step(1000);
 assert.equal(events[0].reason,'fps-silent');
 lag.forget(4);lag.frame(4,1);assert.equal(lag.tabs.size,0);
});
test('main process delay and collection failures are isolated',t=>{
 const {lag,step,events}=setup(t);
 lag.metrics=()=>{throw Error('closed');};step(1800);
 assert.equal(events[0].delayMs,800);
 assert.equal(events[0].samples.at(-1).system,null);
});
test('process fields are allowlisted and not multiplied by tabs',()=>{
 const info=collect({app:{getAppMetrics:()=>[{pid:1,type:'Pepper Plugin',name:'secret',memory:{workingSetSize:2048}},{type:'secret'}]},
 controllers:new Map(),animations:{memory:0},clock:{jobs:new Map()}});
 assert.equal(info.processes.length,1);assert.equal(info.processes[0].mb,2);
 assert(!JSON.stringify(info).includes('secret'));
});
test('rotate to a single previous file and tolerate unavailable folder',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'stutter-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const write=writer(dir,15);
 await Promise.all([1,2,3].map(n=>write({value:n})));
 assert.equal((await fs.readdir(dir)).length,2);
 assert.equal(JSON.parse(await fs.readFile(path.join(dir,'stutter.jsonl.previous'))).value,2);
 assert.equal(await writer(path.join(dir,'absent'))({value:4}),false);
});
test('batch p95 and isolated frame stalls exclude inconsistent clocks and reset after tab closes',t=>{
 const {lag,events,step}=setup(t);
 lag.frame(4,30);step(1000);
 lag.frame(4,24,[...Array(23).fill(35),195].join(','),24);
 assert.equal(events[0].reason,'frame-stall');
 assert.deepEqual(lag.timing(),[{id:4,frames:24,p95:35,max:195,over100:1}]);
 step(1000);lag.frame(4,30,'3000,3000',2);assert.deepEqual(lag.timing(),[]);
 lag.forget(4);assert.deepEqual(lag.timing(),[]);
});
