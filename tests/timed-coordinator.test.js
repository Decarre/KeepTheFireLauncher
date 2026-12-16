'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {TimedCoordinator,TimedHistory}=require('../src/main/timed-coordinator');
const {DailyQueue}=require('../src/main/daily-queue');
const {prepare}=require('../src/main/activity-visual');
const fs=require('fs'),path=require('path'),os=require('os');

test('only yield at a task boundary, resume the same item after the last probe',async()=>{
 let starts=0,time=0,run;
 const q=new DailyQueue({abundance:{start(){starts++;},state:()=>({active:true})}},
  {now:()=>time,setTimeout(fn){run=fn;},clearTimeout(){}});
 const c=q.timed=new TimedCoordinator({dailyQueue:q,fairyActivity:{active:false}},{},()=>false,()=>time);
 q.items=[{type:'abundance',enabled:true,options:{}}];q.start();
 assert.ok(c.request(5000));
 run();assert.ok(q.yielding);assert.equal(q.index,-1);assert.equal(starts,0);
 assert.equal(c.dailyBusy(),false);
 time=5100;run();assert.equal(starts,1);assert.equal(q.index,0);
 assert.equal(c.dailyBusy(),true);c.request(5000);assert.equal(q.yielding,false);
});
test('fairy window blocks only until confirmed, queue stops on entry',()=>{
 const day=Date.parse('2026-12-15T19:31:00+08:00');
 let stopped=false;
 const f={active:true,allowed:()=>true,completed:new Set()};
 const c=new TimedCoordinator({dailyQueue:{active:true,yielding:true,async stop(){stopped=true;}},fairyActivity:f},{},()=>false,()=>day);
 c.controller.dailyQueue.timed=c;
 assert.ok(c.hold());c.entered();assert.ok(stopped);
 f.allowed=()=>false;assert.equal(c.hold(),false);
});
test('history is bounded, local, deduplicated and role isolated',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fire-history-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'history.json'),h=new TimedHistory(file);
 for(let i=0;i<65;i++)h.add('roleA','九尾','进度'+i);
 h.add('roleA','九尾','进度64');
 const read=new TimedHistory(file);
 assert.equal(read.list('roleA').length,60);assert.match(read.list('roleA')[1].text,/63/);
 assert.equal(read.list('roleB').length,0);assert.ok(!fs.readFileSync(file,'utf8').includes('roleA'));
});
test('community mode rejects non-wide view and zoom change before input',async()=>{
 let zoom=1;
 const guest={executeJavaScript:async()=>({width:800,height:600}),getZoomFactor:()=>zoom};
 await assert.rejects(prepare(guest,()=>{}),/16:9/);
 guest.executeJavaScript=async()=>({width:1280,height:720});
 const screen=await prepare(guest,()=>{});zoom=1.5;
 assert.throws(()=>screen.click(1,1),/缩放/);
});
