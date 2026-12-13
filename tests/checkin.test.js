'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const create=require('../src/main/checkin');
const {runSign,calendar}=require('../src/main/checkin-calendar');
test('signed and uncertain states never trigger duplicate writes',async()=>{
 const before={today:'2026-12-12',days:2,signed:false};
 for(const start of [{error:'login'},{error:'format'},{...before,signed:true}]){
   const calls=[];
   await runSign('sign',async a=>{calls.push(a);return start;});
   assert.deepEqual(calls,['query']);
 }
 const calls=[];
 const result=await runSign('sign',async a=>{calls.push(a);return a==='sign'?{submitted:true}:before;});
 assert.deepEqual(calls,['query','recheck','sign','recheck','recheck']);
 assert.equal(result.error,'uncertain');
});
test('official SDK fixture uses only sign and calendar, checks the calendar again',async()=>{
 const vm=require('node:vm');
 const flow=sFlowName=>({sFlowName,functions:[{method:'checkin.checkin',sExtModuleId:'7932'}]});
 const desc={iActivityId:11117,sServiceType:'dj',sActivityName:'道聚城APP签到抽奖活动',
 flows:{f_96938:flow('查询'),f_96939:flow('提交'),f_322021:flow('累计3天领取5聚豆')}};
 let account='example';
 const ids=[],dates=[];
 const engine={submit(o){
   ids.push(o.iFlowId);
   if(o.iFlowId===96939){
     assert.equal(o.sData.set_info,'newterminals');
     assert.equal('month' in o.sData,false);
   }else{
     assert.equal(o.sData.month,'202612');
     assert.equal('set_info' in o.sData,false);
   }
   if(o.iFlowId===96939)dates.push({Fdate:'2026-12-12'});
   o.fFlowSubmitEnd({ret:'0',data:dates});
 }};
 const window={milo:{ams:{getActivityConfig:(i,cb)=>cb(desc)},getSeverDateTime:()=>new Date('2026-12-12T01:11:00Z')},need:(k,cb)=>cb(engine)};
 const context={window,document:{querySelector:()=>({innerText:account,getClientRects:()=>[1]})},setTimeout:()=>{}};
 const call=vm.runInNewContext('('+calendar.toString()+')',context);
 const changed=await runSign('sign',async action=>{if(action==='recheck')account='other';return call(action);});
 assert.equal(changed.error,'changed');
 assert.deepEqual(ids,[96938]);
 const result=await runSign('sign',call);
 assert.equal(result.signed,true);
 assert.equal(result.next.day,3);
 assert.deepEqual(ids.slice(1),[96938,96938,96939,96938]);
 engine.submit=options=>options.fFlowProssFailed({iRet:-3,sMsg:'系统繁忙，请稍后再试'});
 const failure=await call('sign');
 assert.equal(failure.code,'-3');
 assert.equal(failure.message,'系统繁忙，请稍后再试');
 engine.submit=options=>options.fFlowSubmitFailed({iRet:600,sMsg:'很抱歉，您今日已经签到，无需再次签到'});
 assert.equal((await call('sign')).already,true);
});
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ktf-test-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const state={calls:[],allow:false,name:'A',balance:40,signed:false};
 const open=()=>({
   async load(){},close(){},
   async login(){return {name:state.name,balance:state.balance};},
   async profile(){return this.login();},
   async calendar(a){
     state.calls.push(a);
     if(a==='sign')state.signed=true;
     return {submitted:true,signed:state.signed,days:state.signed?3:2,today:new Date(Date.now()+28800000).toISOString().slice(0,10)};
   },
   async catalog(){return {cost:10};},async chooseRole(){return {area:'一区',name:'测试',first:'1',second:'2',zone:'2',roleId:'12'};},
   async exchange(role){
     state.selectedRole=role;state.calls.push('exchange');
     if(state.simulate)return state.simulate();
     return {submitted:true};
   },
   async ledger(){return state.entries||[{time:new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' '),cost:'10'}];}
 });
 state.reopen=()=>create(root,open,async()=>state.allow);
 state.call=state.reopen();
 return state;
}
test('own profiles, reloading preferences, and mismatched login protection',async t=>{
 const s=fixture(t),id=(await s.call('new')).selected;
 assert.ok(id);assert.deepEqual(s.calls,['query']);
 s.name='B';const b=(await s.call('new')).selected;
 assert.notEqual(id,b);
 assert.ok((await s.call('toggle10',null,b)).saved);
 assert.equal((await s.call('run',null,id)).error,'changed');
 const r=await s.reopen()('report');
 assert.equal(r.accounts[0][5],'0');assert.equal(r.accounts[1][5],'1');
 assert.equal((await s.call('open')).error,'invalid');
});
test('one click executes tasks without a second prompt and never buys goods',async t=>{
 const s=fixture(t),id=(await s.call('new')).selected;
 assert.equal(s.allow,false);
 await s.call('toggle40',null,id);await s.call('toggle10',null,id);
 await s.call('run',null,id);await s.call('run',null,id);
 assert.equal(s.calls.filter(x=>x==='sign').length,1);
 assert.equal(s.calls.filter(x=>x==='reward-322021').length,1);
 assert.ok(!s.calls.includes('exchange'));
});
async function drawFixture(t,balance,count){
 const s=fixture(t);s.balance=balance;
 const id=(await s.call('new')).selected;
 assert.equal((await s.call('exchange',null,id)).error,'disabled');
 await s.call('toggle40',null,id);
 if(balance>=10)assert.equal((await s.call('exchange',null,id)).error,'role');
 await s.call('role',null,id);
 const entry=()=>({time:new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' '),cost:'10',prize:'测试奖品'});
 s.entries=Array.from({length:count},entry);
 s.simulate=()=>{s.entries.unshift(entry());s.balance-=10;return {submitted:true};};
 s.draw=()=>s.call('exchange',null,id);
 return s;
}
test('one click spends only whole draws and respects the server history and daily limit',async t=>{
 for(const [balance,count,total] of [[17,3,1],[49,0,4],[120,0,10],[120,9,1],[120,10,0],[9,2,0]]){
   const s=await drawFixture(t,balance,count);
   await s.draw();s.call=s.reopen();await s.draw();
   assert.equal(s.calls.filter(a=>a==='exchange').length,total);
   assert.equal(s.balance,balance-10*total);
   assert.equal(s.allow,false);
 }
});
test('draw stops on uncertain order even across restart and does not retry',async t=>{
 const s=await drawFixture(t,50,1);
 s.simulate=()=>{throw Error('timeout');};
 assert.equal((await s.draw()).error,'uncertain');
 s.call=s.reopen();
 assert.equal((await s.draw()).error,'uncertain');
 assert.equal(s.calls.filter(a=>a==='exchange').length,1);
});
test('missing ledger confirmation stops the batch',async t=>{
 const s=await drawFixture(t,80,2);
 s.simulate=()=>({submitted:true});
 assert.equal((await s.draw()).error,'uncertain');
 assert.equal(s.calls.filter(a=>a==='exchange').length,1);
});
test('no dependency on external helper process or attached browser views',()=>{
 for(const file of ['src/main/checkin.js','src/main/checkin-session.js','src/renderer/checkin.js','src/main/application.js','package.json','scripts/build-native.js']){
   const s=fs.readFileSync(file,'utf8');
   assert.doesNotMatch(s,/hyoldjc|easy-checkin\.exe|checkin-official|build-checkin/);
   if(file.includes('checkin'))assert.doesNotMatch(s,/child_process|BrowserView|openExternal/);
 }
});

test('a successful recheck wins even if the submit callback fails',async()=>{
 const events=[];
 const result=await runSign('sign',async action=>{
   events.push(action);
   if(action==='sign')return {error:'rejected'};
   return {signed:events.length===4,today:'2026-12-13',days:2};
 });
 assert.equal(result.signed,true);
 assert.equal(events.filter(s=>s==='sign').length,1);
});
test('valid calendar plus rejected submit retains diagnostic code',async()=>{
 const result=await runSign('sign',async action=>action==='sign'?{error:'rejected',code:'-3'}:{signed:false,today:'2026-12-13',days:2});
 assert.deepEqual(result,{error:'rejected',code:'-3',stage:'submit',verified:true});
});

test('encrypted session survives restart and removal clears both files', {skip:process.platform!=='win32'}, async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ktf-session-test-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const {remember}=require('../src/main/checkin-memory');
 const id='d0123456789abcdef';
 const initial={name:'fixture',value:'only-a-synthetic-fixture',session:true,path:'/',domain:'.qq.com',httpOnly:true};
 const cookies={get:async()=>[initial,{...initial,domain:'unrelated.invalid'},{...initial,session:false}]};
 assert.equal(await remember(root,id).save({cookies}),true);
 assert.equal(fs.readFileSync(path.join(root,'checkin-'+id+'.enc'),'utf8').includes(initial.value),false);
 const applied=[];
 const reopened=remember(root,id);
 assert.ok(await reopened.restore({cookies:{get:async()=>[],set:async item=>applied.push(item)}}));
 assert.equal(applied.length,1);assert.equal(applied[0].value,initial.value);assert.ok(applied[0].secure);
 assert.equal(await remember(root,'d0123456789abcdee').restore({cookies}),false);
 reopened.forget();assert.deepEqual(fs.readdirSync(root),[]);
});

test('rejected sign with confirmed unsigned calendar still collects only available independent rewards',async t=>{
 const calls=[],claimed=new Set();
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ktf-tasks-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const call=create(root,()=>({
   async load(){},close(){},async login(){return this.profile();},
   async profile(){return {name:'test',balance:claimed.size*2};},
   async calendar(a){
     calls.push(a);
     if(a==='sign')return {error:'rejected',code:'-1'};
     return {today:new Date(Date.now()+28800000).toISOString().slice(0,10),days:2,signed:false,next:{day:3,amount:5}};
   },
   async taskList(){return ['a','a','b','skip'].map(id=>({id,name:id,claimable:id!=='skip'&&!claimed.has(id),state:claimed.has(id)?'已领取':'未完成'}));},
   async claim(id){calls.push(id);claimed.add(id);return true;}
 }));
 const account=(await call('new')).selected;
 for(const n of [1,2,3])await call('toggle'+n+'0',null,account);
 const result=await call('run',null,account);
 assert.equal(result.error,'rejected');
 assert.match(result.message,/任务领奖 2 项/);
 assert.deepEqual(calls,['query','query','recheck','sign','recheck','a','b']);
 const report=await call('report');
 assert.equal(report.accounts[0][3],'4');
 assert.equal(report.accounts[0][9].next.amount,5);
});

test('duplicate and delayed success are verified with reads, never a second submission',async()=>{
 const today='2026-12-13';
 for(const response of [{already:true},{submitted:true}]){
   const calls=[];
   const result=await runSign('sign',async action=>{
     calls.push(action);
     if(action==='sign')return response;
     return {signed:calls.length===5,today,days:calls.length===5?3:2};
   });
   assert.equal(result.signed,true);
   assert.deepEqual(calls,['query','recheck','sign','recheck','recheck']);
 }
});
test('a generic -1 stays a rejection, and changed accounts never enable independent claims',async()=>{
 for(const changed of [true,false]){
   const calls=[];
   const result=await runSign('sign',async action=>{
     calls.push(action);
     if(action==='sign')return {error:'rejected',code:'-1',message:'目前访问人数过多！请稍后再试！谢谢！'};
     if(changed && calls.length===4)return {error:'changed'};
     return {signed:false,today:'2026-12-13',days:2};
   });
   assert.equal(result.error,changed?'changed':'rejected');
   assert.equal(!!result.verified,!changed);
   assert.deepEqual(calls,['query','recheck','sign','recheck']);
 }
});

test('login expiry hides stale progress and balances but preserves local history',async t=>{
 const s=fixture(t),id=(await s.call('new')).selected;
 s.name=null;
 assert.equal((await s.call('query',null,id)).error,'login');
 const report=await s.call('report');
 assert.equal(report.accounts[0][8],'需重新授权');
 assert.equal(report.accounts[0][3],'—');
 assert.equal(report.accounts[0][9],null);
 assert.ok(report.logs.some(row=>row[2]==='sign'));
});
test('manual role choice never submits a draw, ledger refresh upgrades older rows exactly once',async t=>{
 const s=fixture(t),id=(await s.call('new')).selected;
 await s.call('role',null,id);
 assert.equal(s.calls.includes('exchange'),false);
 const time=new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' ');
 s.entries=[{time,cost:'10'}];
 await s.call('ledger',null,id);
 s.entries=[{time,cost:'10',area:'一区 测试',prize:'碎片 ×2'}];
 s.allow=true;
 await s.call('toggle40',null,id);
 await s.call('exchange',null,id);
 await s.call('ledger',null,id);
 assert.equal(s.selectedRole.label,'一区 · 测试');
 const report=await s.call('report');
 assert.equal(report.logs.filter(l=>l[4].startsWith('兑换成功')).length,1);
 assert.equal(report.goods[0][5],'碎片 ×2 · 一区 测试');
});
test('legacy lottery setting does not run the unrelated activity or a paid chest',async t=>{
 const s=fixture(t),id=(await s.call('new')).selected;
 await s.call('toggle20',null,id);await s.call('toggle40',null,id);
 await s.call('run',null,id);
 assert.ok(!s.calls.includes('reward-324410')&&!s.calls.includes('exchange'));
});
test('automatic chest sends the selected zone and exactly one order without opening the shop dialog',async()=>{
 const {chest}=require('../src/main/checkin-session');
 const vm=require('node:vm');
 const sent=[];
 const order={
  init(opts){assert.equal(opts.biz,'hyol');assert.equal(opts.iActionId,'3164');},
  buy(opts){sent.push([opts.iSeqId,opts.iZone,opts.lRoleId]);opts.judoucallback({ret:0});}
 };
 const card={isConnected:true,querySelector(s){
   if(s==='.judo-num')return {innerText:'10聚豆'};
   if(s==='a.ex-btn#buy_btn')return {innerText:'抽奖',click:()=>assert.fail()};
   return {value:({iActionId:'3164',iType:'27',iGoodsId:'1000',sBizCode:'hyol'})[s.match(/name=(\w+)/)?.[1]]};
 }};
 const run=vm.runInNewContext('('+chest.toString()+')',{
   document:{querySelectorAll:()=>[{innerText:'限定忍者宝箱',getClientRects:()=>[1],closest:()=>card}],
     querySelector:s=>s==='#login_qq_judou'?{innerText:'test'}:{textContent:'17聚豆'}},
   window:{sBizCode:'hyol',D:{judou:{getACSRFToken:()=>null}},need:(_,cb)=>cb(order)},setTimeout:()=>{}
 });
 const args={today:new Date(Date.now()+28800000).toISOString().slice(0,10),account:'test',balance:17,role:{name:'测试',zone:'2',roleId:'42'}};
 assert.equal((await run({...args,balance:30})).error,'changed');
 assert.equal((await run(args)).submitted,true);
 assert.deepEqual(sent,[['1000','2','42']]);
});

test('binding checks account identity without re-reading a hidden nickname after role selection',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ktf-picker-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 let hidden=false,match=true;
 const call=create(root,()=>({
   async load(){hidden=false;},close(){},async login(){return {name:'example',balance:17};},
   async profile(){return hidden?null:this.login();},
   async calendar(){return {signed:true,days:3,today:'2026-12-13'};},
   async chooseRole(){hidden=true;return {zone:'9',roleId:'33',area:'一区',name:'测试角色'};},
   async matchesAccount(){return !hidden||match;}
 }));
 const id=(await call('new')).selected;
 match=false;assert.equal((await call('role',null,id)).error,'changed');
 assert.equal((await call('report')).goods[0][4],'');
 match=true;assert.match((await call('role',null,id)).message,/未扣聚豆/);
 assert.equal((await call('report')).goods[0][4],'一区 · 测试角色');
});
