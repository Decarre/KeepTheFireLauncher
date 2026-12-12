'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const {RankedBattle}=require('../src/main/ranked-battle');
function fixture(){let now=0;const calls=[];const s={status:'ok',ready:true,fresh:true,busy:false,completed:0,remaining:2,rivals:[{rank:8,power:500},{rank:12,power:100},{rank:15,power:300}]};const q=new RankedBattle({},()=>[],()=>{},{now:()=>now,setTimeout:()=>1,clearTimeout:()=>{}});q.call=async(a,v)=>{calls.push([a,v]);return a==='state'?s:{status:'ok'};};return {q,s,calls,advance:n=>now+=n};}
test('ranked waits for fresh data, picks lowest power, rereads actual remaining and closes at zero',async()=>{
 const f=fixture();await f.q.start();await f.q.tick();assert.equal(f.calls.at(-1)[0],'refresh');f.s.fresh=false;await f.q.tick();assert.equal(f.q.phase,'list');f.s.fresh=true;await f.q.tick();assert.deepEqual(f.calls.at(-1),['fight',12]);
 f.s.completed=1;await f.q.tick();assert.equal(f.calls.at(-1)[0],'refresh');f.s.remaining=1;f.s.rivals=[{rank:16,power:200}];await f.q.tick();assert.deepEqual(f.calls.at(-1),['fight',16]);f.s.completed=2;await f.q.tick();f.s.remaining=0;await f.q.tick();assert.equal(f.calls.at(-1)[0],'close');assert(f.q.active);f.s.closed=true;await f.q.tick();assert.equal(f.q.summary,'排位战次数已用完');
 assert(!f.calls.some(c=>/buy|clear|pay/i.test(c[0])));
});
test('unchanged attempts after a completed fight stops repeat challenges; invalid opponents cannot be challenged',async()=>{
 const f=fixture();await f.q.start();await f.q.tick();await f.q.tick();f.s.completed=1;await f.q.tick();await f.q.tick();assert.match(f.q.summary,/次数未变化/);
 await f.q.start();f.s.rivals=[{rank:0,power:100},{rank:3,power:0}];await f.q.tick();await f.q.tick();assert.match(f.q.summary,/没有可挑战/);
});
test('ranked cancellation invalidates pending state, errors and timeouts stop, tabs remain independent',async()=>{
 const f=fixture(),g=fixture();await f.q.start();await g.q.start();f.s.failed='排位战战斗异常，已停止';await f.q.tick();assert(!f.q.active);assert(g.q.active);
 await f.q.start();delete f.s.failed;f.advance(61000);await f.q.tick();assert.match(f.q.summary,/超时/);
 await f.q.start();let resolve;f.q.call=a=>a==='state'?new Promise(r=>resolve=r):Promise.resolve({status:'ok'});const tick=f.q.tick();await f.q.stop();resolve(f.s);await tick;assert.equal(f.q.summary,'已停止');
});
test('ranked custom count selects a random valid rival and closes while attempts remain',async t=>{
 t.mock.method(Math,'random',()=>0.99);
 const f=fixture();
 f.s.rivals.push({rank:0,power:999});
 await f.q.start({attemptMode:'custom',attemptCount:1,opponent:'random'});
 await f.q.tick();await f.q.tick();
 assert.deepEqual(f.calls.at(-1),['fight',15]);
 f.s.completed=1;await f.q.tick();f.s.remaining=1;await f.q.tick();
 assert.equal(f.calls.at(-1)[0],'close');
 f.s.closed=true;await f.q.tick();
 assert.equal(f.q.summary,'已完成指定场数的排位战');
 assert.equal(f.calls.filter(([action])=>action==='fight').length,1);
});
test('ranked custom count stops when attempts run out even if the target count is higher',async()=>{
 const f=fixture();
 await assert.rejects(f.q.start({attemptMode:'custom',attemptCount:0}),/正整数/);
 await f.q.start({attemptMode:'custom',attemptCount:3});
 f.s.remaining=0;await f.q.tick();await f.q.tick();
 assert.equal(f.calls.at(-1)[0],'close');
 f.s.closed=true;await f.q.tick();
 assert.equal(f.q.summary,'排位战次数已用完');
 assert(!f.calls.some(([action])=>action==='fight'));
});
