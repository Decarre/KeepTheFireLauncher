'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const {Survival}=require('../src/main/survival');
function fixture(){let now=0;const calls=[],logs=[];let s={status:'ok',ready:true,command:'ok',completed:0,busy:false,difficulty:2,choices:[{id:1,locked:false},{id:2,locked:false},{id:3,locked:true}],score:0,maxScore:100,resets:1,claimable:false,carry:4,dead:0,stages:[{id:1,rank:1,score:10,remaining:5,open:true},{id:5,rank:5,score:50,remaining:1,open:true}]};const q=new Survival({},()=>[],m=>logs.push(m),{now:()=>now,setTimeout:()=>1,clearTimeout:()=>{}});q.call=async(a,v)=>{calls.push([a,v]);return a==='state'?s:a==='unlock'?{status:'no-scroll'}:{status:'ok'};};return {q,s,calls,logs,advance:n=>now+=n};}
test('survival prioritizes SS and refreshes actual server state after completed battle',async()=>{
 const f=fixture();await f.q.start({difficulty:2});await f.q.tick();assert.deepEqual(f.calls.at(-1),['fight',5]);f.s.busy=true;await f.q.tick();assert.equal(f.q.phase,'battle');f.s.busy=false;f.s.completed=1;await f.q.tick();assert.deepEqual(f.calls.at(-1),['refresh',2]);f.s.stages[1].remaining=0;f.s.score=50;await f.q.tick();assert.deepEqual(f.calls.at(-1),['fight',1]);
});
test('low-first uses the weakest available rank before moving up', async () => {
 const f=fixture();
 f.s.stages.push({id:2,rank:2,score:20,remaining:2,open:false},
   {id:3,rank:3,score:30,remaining:0,open:true},{id:4,rank:4,score:40,remaining:1,open:true});
 await f.q.start({difficulty:2,order:'low-first'});
 await f.q.tick();
 assert.deepEqual(f.calls.at(-1),['fight',1]);
 f.s.completed=1;
 await f.q.tick();
 f.s.stages[0].remaining=0;
 await f.q.tick();
 assert.deepEqual(f.calls.at(-1),['fight',4]);
});
test('avoid selected opponents until only their stages remain and points are still short', async () => {
 const f=fixture();
 f.s.stages[0].opponents=['半藏[漂泊武士]'];
 f.s.stages[1].opponents=['半藏'];
 const avoid=['半藏[漂泊武士]'];
 await f.q.start({difficulty:2,order:'low-first',avoid});
 await f.q.tick();
 assert(f.calls.some(([action,value])=>action==='state' && value===1));
 assert.deepEqual(f.calls.at(-1),['fight',5]);
 f.s.stages[1].remaining=0;
 f.s.completed=1;
 await f.q.tick();
 await f.q.tick();
 assert.deepEqual(f.calls.at(-1),['fight',1]);
});

test('do not revisit avoided stages after the points target is met', async () => {
 const f=fixture();
 const avoid=['半藏[漂泊武士]'];
 f.s.stages[0].opponents=avoid;
 f.s.stages[1].remaining=0;
 f.s.score=f.s.maxScore;
 f.s.claimable=true;
 await f.q.start({difficulty:2,avoid});
 await f.q.tick();
 assert.deepEqual(f.calls.at(-1),['claim',0]);
});

test('when all stages are avoided, protect the first listed opponent before comparing rank', async () => {
 const f=fixture();
 const highPriority='黑绝',lowPriority='半藏[漂泊武士]';
 f.s.stages[1].opponents=[highPriority];
 f.s.stages[0].opponents=[lowPriority,'宇智波带土[暴走]'];
 await f.q.start({difficulty:2,order:'high-first',avoid:[highPriority,lowPriority,'宇智波带土[暴走]']});
 assert.equal(f.q.options.avoid[0],highPriority);
 await f.q.tick();
 assert.deepEqual(f.calls.at(-1),['fight',1]);
});
test('survival claims before reset, falls back from locked extreme, resets only once and closes before finishing',async()=>{
 const f=fixture();f.s.score=100;f.s.claimable=true;await f.q.start({difficulty:3});await f.q.tick();assert.equal(f.calls.at(-1)[0],'claim');f.s.claimable=false;f.s.rewardPending=true;await f.q.tick();assert.notEqual(f.calls.at(-1)[0],'reset');f.s.rewardPending=false;await f.q.tick();assert.equal(f.calls.at(-1)[0],'reset');f.s.resets=0;f.s.score=0;await f.q.tick();assert.deepEqual(f.calls.at(-1),['select',2]);assert(f.logs.some(m=>m.includes('极限之卷不足')));
 f.s.score=100;f.s.claimable=true;await f.q.tick();assert.equal(f.calls.at(-1)[0],'claim');f.s.claimable=false;await f.q.tick();assert.equal(f.calls.at(-1)[0],'close');assert.equal(f.q.active,true);f.s.closed=true;await f.q.tick();assert.equal(f.q.summary,'生存演习已完成');assert.equal(f.calls.filter(c=>c[0]==='reset').length,1);
});
test('no attempts left still claims, partial score does not block completion; no reset available closes',async()=>{
 const f=fixture();f.s.stages.forEach(x=>x.remaining=0);f.s.resets=0;f.s.claimable=true;await f.q.start();await f.q.tick();assert.equal(f.calls.at(-1)[0],'claim');f.s.claimable=false;await f.q.tick();assert.equal(f.calls.at(-1)[0],'close');
});
test('survival halts for missing carried ninjas, defeat, command timeout or invalid options',async()=>{
 const f=fixture();await assert.rejects(f.q.start({difficulty:9}));f.s.carry=3;await f.q.start();await f.q.tick();assert.match(f.q.summary,/至少4/);f.s.carry=4;await f.q.start();f.s.failed='本次挑战战败，已停止';await f.q.tick();assert.equal(f.q.active,false);delete f.s.failed;await f.q.start();f.s.ready=false;f.advance(61000);await f.q.tick();assert.match(f.q.summary,/超时/);
});
test('stop invalidates pending reads and independent tabs retain their own options',async()=>{
 const a=fixture(),b=fixture();await a.q.start({difficulty:1});await b.q.start({difficulty:3});assert.equal(a.q.options.difficulty,1);assert.equal(b.q.options.difficulty,3);let resolve;a.q.call=x=>x==='state'?new Promise(r=>resolve=r):Promise.resolve({status:'ok'});const pending=a.q.tick();await a.q.stop();resolve(a.s);await pending;assert.equal(a.q.active,false);assert.equal(b.q.active,true);
});
