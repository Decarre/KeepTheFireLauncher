'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createDashboard}=require('../src/main/role-dashboard');
function fixture(){
 const d=createDashboard(),calls=[];
 const cards=['a','b','c'].map((id,i)=>({id,zoneId:String(i+1),qq:'private-id',qqPwd:'hidden',groupId:'g',loginSaved:i<2,windowName:'role '+id}));
 const win=Object.assign(new EventEmitter(),{id:33,isDestroyed:()=>false,isMinimized:()=>false,show(){},focus(){},webContents:{send:(...args)=>calls.push(args)}});
 const guest=Object.assign(new EventEmitter(),{id:14,isDestroyed:()=>false});
 const controller={loginConfirmed:true,hasAuthenticatedPlayer:()=>true,dailyQueue:{summary:'日常进行中'}};
 const run=(op,value)=>d.run(op,value,{all:()=>cards,groups:[{id:'g',name:'Group'}]},ids=>{calls.push(ids);d.track(win,ids);});
 return {d,win,guest,controller,cards,calls,run,rows:()=>run('list').rows};
}
test('dashboard only forwards display fields and filters out credential data',()=>{
 const {rows}=fixture();assert.doesNotMatch(JSON.stringify(rows()),/private-id|hidden|qqPwd/);
 assert.equal(rows()[2].state,'待登录');
});
test('launch validates entire group before opening, blocks duplicate and pending requests',()=>{
 const {rows,run,calls}=fixture();const [a,b,c]=rows();
 assert.throws(()=>run('launch',[a,c]));assert.throws(()=>run('launch',[a,{...a}]));
 assert.deepEqual(calls,[]);run('launch',[a,b]);assert.deepEqual(calls,[['a','b']]);
 assert.throws(()=>run('launch',[a,b]));assert.equal(rows()[1].state,'待确认');
});
test('identity revision prevents a stale launch after a saved card changes',()=>{
 const {rows,run,cards}=fixture();const old=rows()[0];cards[0].qq='new';
 assert.throws(()=>run('launch',[old]));assert.doesNotThrow(()=>run('launch',[rows()[0]]));
});
test('switch only the authenticated guest, do not mark a reloading tab online',()=>{
 const {d,win,guest,controller,cards,calls,run,rows}=fixture();
 d.track(win,[]);d.attach(win,guest,controller);d.identify(guest,cards[0]);
 const a=rows()[0];assert.equal(a.state,'在线');assert.equal(a.task,'日常进行中');
 run('focus',a);assert.deepEqual(calls,[['dashboard-select',14]]);
 guest.emit('did-start-navigation',null,'',false,true);
 assert.equal(rows()[0].state,'待确认');run('focus',a);assert.equal(calls.length,1);
 guest.emit('destroyed');assert.throws(()=>run('focus',a));win.emit('closed');assert.equal(run('list').windows,0);
});
test('process working sets count a shared PID once, unknown stays unknown',()=>{
 const {totals}=require('../src/main/role-dashboard');
 assert.equal(totals([{pid:1}]),null);
 const a={pid:1,memory:{workingSetSize:1024}};
 assert.equal(totals([a,a,{pid:2,memory:{workingSetSize:2048}}]),3);
});
test('role tools require a unique authenticated context and matching task profiles',()=>{
 const {d,win,guest,controller,cards,calls,rows}=fixture();
 const key=cards[0].qq+':'+cards[0].zoneId;
 d.track(win,[]);d.attach(win,guest,controller);d.identify(guest,cards[0]);
 controller.readyContexts=new Set([1]);
 controller.dailyQueue.profile={key};
 controller.dailyQueue.activity=[{time:2,message:'done'}];
 const activities={bindings:new Map([[controller,{key}]]),history:{list:k=>{assert.equal(k,key);return [{at:3,text:'timed'}]}}};
 const row=rows()[0],act=a=>d.run(a,row,{all:()=>cards},()=>assert.fail(),activities);
 act('daily');act('timed');
 assert.deepEqual(calls,[['dashboard-select',14,'daily'],['dashboard-select',14,'timed']]);
 assert.deepEqual(act('records').rows.map(r=>r.at),[3,2]);
 controller.readyContexts.add(2);assert.throws(()=>act('daily'));controller.readyContexts.delete(2);
 activities.bindings.set(controller,{key:'other'});assert.throws(()=>act('records'));activities.bindings.set(controller,{key});
 controller.dailyQueue.profile.key='other';assert.throws(()=>act('timed'));controller.dailyQueue.profile.key=key;
 guest.emit('did-start-navigation',null,'',false,true);assert.throws(()=>act('daily'));assert.equal(calls.length,2);
});
