'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {autoBattle}=require('../timed/activity-battle');
function simulation({kind='beast',left=2,freeze,change,stop}={}){
 let time=0,view=kind==='fox'?'fight':'map'+left;
 const clicks=[];
 const api={kind,notify(){},now:()=>time,sleep:async ms=>{time+=ms;},
  check(){if(stop&&time>=stop)throw Error('已停止');},
  async read(){
   const fight=['fight','confirm'].includes(view);
   return {battling:fight,fighting:fight,type:7,scene:change&&time>=change?4:3,contextId:9};
  },
  frame:async()=>view,
  click(x,y){
   clicks.push([x,y,time]);
   if(view===freeze)return;
   if(view.startsWith('map'))view='fight';
   else if(view==='fight')view='confirm';
   else if(view==='confirm')view='reward';
   else if(view==='reward')view='map'+(--left);
  }};
 return {clicks,run:()=>autoBattle(api)};
}
test('beast uses only remaining attempts after verifying each receipt and reduced count',async()=>{
 for(const left of [0,1,2]){
  const f=simulation({left});
  await f.run();
  assert.equal(f.clicks.length,left*4);
  for(let i=0;i<left;i++){
   const attempt=f.clicks.slice(4*i,4*i+4);
   assert.deepEqual(attempt.map(([x,y])=>[x,y]),[['enter','map'+(left-i)],['fight','fight'],['confirm','confirm'],['reward','reward']]);
   assert.ok(attempt[1][2]-attempt[0][2]>=3000);
  }
 }
});
test('timeout, missing confirmation, stale reward, scene change or cancellation cannot repeat a click',async()=>{
 for(const [options,n] of [[{freeze:'map2'},1],[{freeze:'fight'},2],[{freeze:'confirm'},3],[{freeze:'reward'},4],[{change:700},1],[{stop:700},1]]){
  const f=simulation(options);
  await assert.rejects(f.run());
  assert.equal(f.clicks.length,n);
 }
});
test('native fox only retreats and confirms once after 3s, never clicks a reward or boss',async()=>{
 const f=simulation({kind:'fox'});
 await f.run();
 assert.deepEqual(f.clicks.map(a=>a.slice(0,2)),[['fight','fight'],['confirm','confirm']]);
 assert.ok(f.clicks[0][2]>=3000);
});

const {FairyActivity,activityWindow}=require('../timed/fairy-activity');
const {Gvg}=require('../timed/gvg');
const {schedule,due}=require('../timed/beast-schedule');
const {foxDelay,enterBoss}=require('../timed/boss-entry');
const clock={now:()=>Date.parse('2026-12-13T19:31:00+08:00'),setTimeout:()=>1,clearTimeout(){}};
test('Beijing fairy signup, auto, entry and confirmation, both schedules',async()=>{
 assert.equal(activityWindow(Date.parse('2026-12-12T15:32:00+08:00')).kind,'arena');
 const calls=[];
 const state={phase:1,player:0,camp:0,now:1,open:12,enterEnd:60,reconnectTimes:0,
  auto:false,entered:false,busy:false,signupPresent:false,reconnectTooLate:false};
 const fairy=new FairyActivity({async fairy(k,a){
   assert.equal(k,'battlefield');calls.push(a);
   if(a==='signup')state.player=1;
   if(a==='auto'){state.auto=true;state.phase=2;}
   if(a==='enter')state.entered=true;
   return {status:'ok',state};
 }},()=>['r'],()=>{},clock);
 fairy.start();
 for(let i=0;i<9;i++)await fairy.tick();
 assert.deepEqual(calls,['query','signup','query','auto','query','enter','query']);
 fairy.stop();
});
test('war eligibility follows Beijing weekdays and rejects late or early calls',async()=>{
 const {windowAt}=require('../timed/gvg');
 for(const [date,allowed] of [['16T19:29:59',false],['16T19:30:00',true],['19T22:59:59',true],['19T23:00:00',false],['20T19:31:00',false]]){
   const now=()=>Date.parse('2026-12-'+date+'+08:00');
   assert.equal(windowAt(now()).active,allowed);
   if(allowed)continue;
   let count=0;
   const c={hasAuthenticatedPlayer:()=>true,readyContexts:new Set(['s']),api:{async gvg(){count++;}}};
   const war=new Gvg(c,'both',{...clock,now});
   await war.tick();war.stop();assert.equal(count,0);
 }
});
test('war checks eligibility and prefers cross, then remembers round',async()=>{
 const calls=[];
 const c={hasAuthenticatedPlayer:()=>true,readyContexts:new Set(['s']),api:{async gvg(action,id,mode){
   calls.push([action,mode]);
   return {query:'pending',poll:'ready:1:11',enter:'sent',result:'inside:cross'}[action];
 }}};
 const war=new Gvg(c,'both',{...clock,now:()=>Date.parse('2026-12-16T19:31:00+08:00')});
 for(let n=0;n<5;n++)await war.tick();
 assert.equal(calls.filter(a=>a[0]==='enter').length,1);
 assert.deepEqual(calls[2],['enter','cross']);
 assert.match(war.message,/已进入/);
 war.stop();
});
test('manual reservation respects Beijing date and allowed window',()=>{
 const v=schedule({beastCapture:true,beastMode:'manual',captureDays:[0],captureTime:'19:30'});
 assert.equal(due(v,clock.now()),true);
 assert.equal(due(v,clock.now()-120000),false);
 assert.equal(due(v,clock.now()+86400000),false);
 assert.throws(()=>schedule({...v,captureDays:[0,2,3]}));
 assert.equal(foxDelay(clock.now()),null);
 assert.equal(foxDelay(Date.parse('2026-12-17T20:15:00+08:00')),300000);
});
test('lost entry reply cannot trigger repeat attempt',async()=>{
 let t=0,reserved=0,entries=0;
 await enterBoss({kind:'beast',now:()=>t,sleep:async n=>{t+=n;},notify(){},reserve(){reserved++;},
 call:async a=>{if(a==='enter'){entries++;return 'sent';}return 'open';}});
 assert.equal(reserved,1);assert.equal(entries,1);
});

test('bundled WebKit timers suspend, resume once and cancel on exit',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'timed-ios-'));
 const file=path.join(dir,'bundle.js');
 require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'../build-core.cjs'),file]);
 const code=fs.readFileSync(file,'utf8');
 fs.unlinkSync(file);fs.rmdirSync(dir);
 const timers=new Map(),calls=[];
 let serial=0;
 const sandbox={crypto:require('node:crypto').webcrypto,
  setTimeout(fn,ms){assert.equal(this.crypto,sandbox.crypto);timers.set(++serial,{fn,ms});return serial;},
  clearTimeout(id){timers.delete(id);}
 };
 vm.runInNewContext(code,sandbox);
 vm.runInNewContext('Date.now=()=>Date.parse("2026-12-13T19:32:00+08:00")',sandbox);
 const app=sandbox.createActivities({button:{classList:{remove(){},toggle(){}}},stop:{},notice:{},
  busy:()=>false,records:{'12345678:2':{battlefield:true,autoWar:true}},
  send:async(k,args)=>{calls.push([k,args[1]]);return {status:'entered'};}});
 app.bind('a','12345678:2');assert.equal(timers.size,2);
 app.focus(false);assert.equal(timers.size,0);
 app.focus(true);app.focus(true);assert.equal(timers.size,2);
 for(const [id,t] of [...timers]){
   timers.delete(id);t.fn();await new Promise(resolve=>setImmediate(resolve));
 }
 assert.deepEqual(calls[0],['Fairy','query']);
 app.bind('','');assert.equal(timers.size,0);
});
