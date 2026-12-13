'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {client,taskClient,decode,resultOf,makeTransport}=require('../src/main/checkin-client');
const {runSign}=require('../src/main/checkin-calendar');
const day='2026-12-13';
const record=(d)=>({Fdate:'2026-12-'+d});
test('client only sends eligible flows after a matching calendar, once',async()=>{
 const calls=[],data=[record(11),record(12)];
 const send=async flow=>{
   calls.push(flow);
   if(flow===96938)return {data:{uin:'123456',data}};
   if(flow===96939)data.push(record(13));
   return {data:{}};
 };
 const c=client(send,'slot',null,()=>day);
 assert.equal((await c.calendar('sign')).error,'changed');
 assert.equal((await runSign('sign',c.calendar)).signed,true);
 assert.equal((await c.calendar('sign')).error,'changed');
 for(const action of ['reward-322036','reward-881740','reward-1','unknown'])assert.equal((await c.calendar(action)).error,'changed');
 for(const action of ['reward-322021','reward-324410']){
   assert.ok((await c.calendar(action)).submitted);
   assert.equal((await c.calendar(action)).error,'changed');
 }
 assert.deepEqual(calls,[96938,96938,96939,96938,322021,324410]);
 const other=client(send,'other',c.identity(),()=>day);
 assert.equal((await other.calendar('query')).error,'changed');
 assert.equal((await other.calendar('sign')).error,'changed');
});
test('client rejects malformed calendars, switched dates and a second write after a timeout',async()=>{
 let date=day,data=[record(14)];
 const c=client(async flow=>{
   if(flow===96938)return {data:{uin:'123456',data}};
   throw Error('timeout');
 },'slot',null,()=>date);
 assert.equal((await c.calendar('query')).error,'format');
 data=[record(11),record(11)];
 assert.equal((await c.calendar('query')).days,1);
 date='2026-12-14';
 assert.equal((await c.calendar('sign')).error,'changed');
 assert.equal((await runSign('sign',c.calendar)).error,'timeout');
 assert.equal((await c.calendar('sign')).error,'changed');
});
test('AMS response requires success at both levels and filters unexpected messages',()=>{
 assert.equal(resultOf({flowRet:{iRet:0},modRet:{ret:'-1',msg:'secret=123456'}}).message,'');
 assert.equal(resultOf({flowRet:{iRet:101}}).error,'login');
 assert.equal(resultOf({ret:0}).error,'format');
 assert.equal(resultOf({flowRet:{iRet:-1},modRet:{ret:0}}).code,'-1');
 assert.deepEqual(decode(Buffer.from('{"ret":0}')),{ret:0});
 assert.throws(()=>decode(Buffer.from('callback({})')),/format/);
});
test('only matched, completed, unclaimed PC tasks can be submitted',async()=>{
 const calls=[];
 const api=taskClient(async url=>{
   calls.push(url);
   return {ret:0,data:{list:{day:[
     {iruleId:327091,iStatus:0,iReceive:0,sTask:'incomplete'},
     {iruleId:201266,iStatus:1,iReceive:1,sTask:'received'},
     {iruleId:302128,iStatus:1,iReceive:0,sTask:'available'},
     {iruleId:999999,iStatus:1,iReceive:0,sTask:'unknown'}
   ]}}};
 });
 assert.equal(await api.claim('302128'),false);
 assert.deepEqual((await api.list()).filter(t=>t.claimable).map(t=>t.id),['302128']);
 for(const id of ['327091','201266','999999'])assert.equal(await api.claim(id),false);
 assert.equal(await api.claim('302128'),true);
 await api.list();assert.equal(await api.claim('302128'),false);
 assert.equal(calls.filter(u=>u.includes('receive_usertask')).length,1);
});
test('transport is isolated, denies unknown flows and cancels requests on close',async()=>{
 const session={cookies:{get:async()=>[]}};
 let called=0;
 const t=makeTransport(session,{request(opts){
   called++;
   assert.equal(opts.session,session);
   assert.equal(opts.redirect,'error');
   assert.equal(opts.useSessionCookies,true);
   assert.equal(new URL(opts.url).origin,'https://comm.ams.game.qq.com');
   const req=new EventEmitter();
   req.setHeader=()=>{};
   req.end=()=>setImmediate(()=>t.close());
   req.abort=()=>{};
   return req;
 }});
 await assert.rejects(t.send(99999,day),/invalid/);
 await assert.rejects(t.send(96938,day),/closed/);
 await assert.rejects(t.send(96938,day),/closed/);
 assert.equal(called,1);
});

test('nested business errors survive generic activity failures without leaking response data',()=>{
 const flowRet={iRet:-1,sMsg:'目前访问人数过多！'};
 const r=resultOf({flowRet,ret:-1,msg:flowRet.sMsg,modRet:{ret:22,msg:'当前活动未开放'}});
 assert.equal(r.code,'-1');
 assert.equal(r.message,'目前访问人数过多！ · 签到服务（22） · 当前活动未开放');
 const b=resultOf({flowRet,modRet:{ret:101,msg:'private=123456789'}});
 assert.equal(b.error,'login');
 assert.doesNotMatch(b.message,/private|123456789/);
});
test('pre-existing, newly signed and externally confirmed dates are distinguished',async()=>{
 const existing=await runSign('sign',async a=>{assert.equal(a,'query');return {today:day,signed:true,days:3};});
 assert.equal(existing.signOutcome,'skipped');
 for(const [response,expected] of [[{submitted:true},'submitted'],[{already:true},'already'],[{error:'timeout'},'verified']]){
   let sent=false;
   const result=await runSign('sign',async a=>{
     if(a==='sign'){assert.equal(sent,false);sent=true;return response;}
     return {today:day,signed:sent,days:sent?3:2};
   });
   assert.equal(result.signOutcome,expected);
 }
});
test('video reward follows the server completion flag, never opens the video or submits progress',async()=>{
 let done=0;
 const calls=[];
 const api=taskClient(async url=>{
   calls.push(url);
   return {ret:0,data:{list:{day:[{iruleId:'12345',sTask:'浏览视频',iStatus:done,iReceive:0}]}}};
 });
 assert.equal((await api.list())[0].claimable,false);
 assert.equal(await api.claim('12345'),false);
 done=1;assert.equal((await api.list())[0].claimable,true);
 assert.equal(await api.claim('12345'),true);
 assert.equal(calls.length,3);
 assert.match(calls[2],/receive_usertask/);
});
