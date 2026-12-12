'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {NinjaQuiz}=require('../src/main/ninja-quiz');const {DailyQueue}=require('../src/main/daily-queue');
function fixture(){let now=0,state={status:'ok',phase:'answer',completed:0};const calls=[],timers=new Set();const clock={now:()=>now,setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)};const q=new NinjaQuiz({},()=>[],()=>{},clock);q.call=async a=>{calls.push(a);return a==='start'?{status:'ok'}:a==='stop'?{status:'stopped'}:state;};return {q,calls,timers,set:s=>state=s,advance:n=>now+=n,clock};}
test('quiz stays idle until start, records progress, waits for confirmed close and stops all polling',async()=>{
 const f=fixture();assert.equal(f.timers.size,0);await f.q.start();assert.equal(f.q.active,true);
 f.set({status:'ok',phase:'answer',completed:5});await f.q.tick();assert.equal(f.q.completed,5);
 f.set({status:'ok',phase:'closing',completed:10});await f.q.tick();assert.equal(f.q.active,true);
 f.set({status:'done',completed:10});await f.q.tick();assert.equal(f.q.active,false);assert.equal(f.q.summary,'忍者测验已完成');
 const n=f.calls.length;await f.q.tick();assert.equal(f.calls.length,n);
});
test('quiz timeout and errors halt, cancellation invalidates in-flight state',async()=>{
 const f=fixture();await f.q.start();await f.q.tick();f.advance(61000);await f.q.tick();assert.match(f.q.summary,/超时/);
 await f.q.start();f.set({status:'error',message:'服务器未响应'});await f.q.tick();assert.equal(f.q.summary,'服务器未响应');
 await f.q.start();let resolve;f.q.call=a=>a==='state'?new Promise(r=>resolve=r):Promise.resolve({status:'stopped'});const pending=f.q.tick();await f.q.stop();resolve({status:'done',completed:10});await pending;assert.equal(f.q.summary,'已停止');
});
test('quiz is available in queue and completion advances only after task is done',async()=>{
 const f=fixture();const queue=new DailyQueue({ninjaQuiz:f.q},f.clock);queue.save([{type:'ninja-quiz',enabled:true,options:{}}]);queue.start();const epoch=queue.epoch;await queue.next(epoch);queue.observe(epoch);assert.equal(queue.results['ninja-quiz'],'running');
 f.set({status:'done',completed:10});await f.q.tick();queue.observe(epoch);assert.equal(queue.results['ninja-quiz'],'success');await queue.next(epoch);assert.equal(queue.summary,'队列已完成');
});
