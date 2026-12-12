'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const {SealedNinja,ROUTE}=require('../src/main/sealed-ninja');
function fixture(){let now=0;const calls=[];const r=new SealedNinja(null,()=>[],()=>{},{now:()=>now,setTimeout:()=>1,clearTimeout:()=>{}});r.schedule=()=>{};const state={status:'ok',scene:2015002,village:true,moving:false,busy:false,count:0,target:0,command:'ok',npcs:[],allowed:true};r.call=async(action,scene,npc)=>{calls.push({action,scene,npc});return action==='state'?{...state}:{status:'ok'};};return {r,calls,state,advance:()=>{now+=5000;},expire:()=>{now+=600001;}};}
async function tick(f){f.advance();await f.r.tick();}
async function arrive(f,step){f.state.scene=step.home?2015002:step.id;f.state.village=!!step.home;await tick(f);await tick(f);}
test('exact eight-map order, lower Valley only, native home between Valley and barrier; village is not queried',async()=>{assert.deepEqual(ROUTE.filter(x=>!x.home).map(x=>x.name),['木叶训练场','死亡森林','死亡森林深处','短册街','终末谷下方','五封结界','热沙荒野','风之国沙漠']);const f=fixture();await f.r.start();await tick(f);await tick(f);for(const step of ROUTE){const leg=f.calls.filter(x=>['home','move'].includes(x.action)).at(-1);assert.equal(leg.action,step.home?'home':'move');if(!step.home)assert.equal(leg.scene,step.id);await arrive(f,step);await tick(f);}assert.equal(f.r.active,true);f.state.village=true;f.state.scene=2015002;await tick(f);assert.equal(f.r.active,false);assert.equal(f.r.visited.size,8);assert.equal(f.calls.filter(x=>x.action==='home').length,2);assert.equal(f.calls.filter(x=>x.action==='query').length,8);assert.match(f.r.summary,/指定地图巡查完成/);});
test('full destination is passed to native navigation; intermediate maps never query or attack',async()=>{const f=fixture();await f.r.start();await tick(f);await tick(f);assert.equal(f.calls.filter(x=>x.action==='move')[0].scene,1004001);f.state.scene=1003001;f.state.village=false;f.state.npcs=[{id:77}];await tick(f);await tick(f);assert.equal(f.r.phase,'travel');assert(!f.calls.some(x=>['query','approach','fight'].includes(x.action)));});
test('approaches before fighting and stops at two completed battles regardless of win/loss',async()=>{const f=fixture();await f.r.start();f.state.scene=ROUTE[0].id;f.state.village=false;f.state.npcs=[{id:77}];await tick(f);await tick(f);assert.equal(f.calls.at(-1).action,'approach');await tick(f);assert.equal(f.calls.at(-1).action,'fight');f.state.target=77;await tick(f);assert.equal(f.calls.filter(x=>x.action==='fight').length,1);f.state.count=1;f.state.target=0;await tick(f);f.state.count=2;await tick(f);assert.equal(f.r.active,true);assert.equal(f.calls.at(-1).action,'home');f.state.scene=2015002;f.state.village=true;await tick(f);assert.equal(f.r.active,false);assert.match(f.r.summary,/两场.*已返回木叶村/);});
test('route timeout skips that destination; home failure stops without substituting teleport',async()=>{const f=fixture();await f.r.start();await tick(f);await tick(f);f.expire();await f.r.tick();assert(f.r.skipped.has(ROUTE[0].id));assert.equal(f.r.index,1);f.r.index=5;f.r.phase='route';f.state.village=false;f.state.scene=2014001;f.r.call=async action=>action==='state'?{...f.state}:{status:'failed'};await tick(f);await tick(f);assert.equal(f.r.active,false);assert.match(f.r.summary,/回村失败/);});
test('busy state never starts movement; stop invalidates pending reads',async()=>{const f=fixture();await f.r.start();f.state.busy=true;await tick(f);assert(!f.calls.some(x=>x.action==='move'));let release;f.r.call=a=>a==='state'?new Promise(r=>release=r):Promise.resolve({status:'ok'});const pending=f.r.tick();await f.r.stop();release({...f.state});await pending;assert.equal(f.r.active,false);});
test('target map waits for official NPC refresh before scanning',async()=>{const f=fixture();const prior=f.r.call;f.r.call=async(a,s,n)=>a==='query'?{status:'pending'}:prior(a,s,n);await f.r.start();f.state.scene=ROUTE[0].id;await tick(f);await tick(f);assert.equal(f.r.phase,'query');f.state.command='pending';await tick(f);assert.equal(f.r.visited.size,0);f.state.command='ok';await tick(f);assert.equal(f.r.visited.size,1);});

test('temporary map-loading state waits without actions, then resumes; prolonged loading stops',async()=>{const f=fixture();const prior=f.r.call;let loading=true;f.r.call=async(a,s,n)=>a==='state'&&loading?{status:'loading'}:prior(a,s,n);await f.r.start();await tick(f);assert.equal(f.r.active,true);assert(!f.calls.some(x=>x.action==='move'));loading=false;await tick(f);await tick(f);assert(f.calls.some(x=>x.action==='move'));loading=true;await tick(f);f.expire();await f.r.tick();assert.equal(f.r.active,false);assert.match(f.r.summary,/加载等待超时/);});

test('finish waits for battle cleanup, returns home once and does not query or fight again',async()=>{
 const f=fixture();await f.r.start();f.state.count=2;f.state.village=false;f.state.scene=ROUTE[0].id;f.state.busy=true;
 await tick(f);assert(!f.calls.some(x=>x.action==='home'));assert.equal(f.r.active,true);
 f.state.busy=false;await tick(f);await tick(f);assert.equal(f.calls.filter(x=>x.action==='home').length,1);
 assert(!f.calls.some(x=>['query','approach','fight'].includes(x.action)));
 f.state.village=true;f.state.scene=2015002;await tick(f);assert.equal(f.r.active,false);assert.match(f.r.summary,/已返回木叶村/);
});
test('home finishing failures stop with an error; manual stop never starts a return',async()=>{
 const f=fixture();await f.r.start();f.state.count=2;f.state.village=false;const prior=f.r.call;
 f.r.call=async(a,s,n)=>a==='home'?{status:'failed'}:prior(a,s,n);await tick(f);assert.equal(f.r.active,false);assert.match(f.r.summary,/回村失败/);
 const g=fixture();await g.r.start();await g.r.stop();assert(!g.calls.some(x=>x.action==='home'));
 const h=fixture();await h.r.start();h.state.count=2;h.state.village=false;await tick(h);h.expire();await h.r.tick();assert.equal(h.r.active,false);assert.match(h.r.summary,/回村失败/);
});
test('sealed ninja waits for confirmation of the selected formation before moving',async()=>{
 const f=fixture(),call=f.r.call;
 f.r.call=async(a,scene,npc)=>{const result=await call(a,scene,npc);return a==='formation'?{status:'pending'}:result;};
 await f.r.start({formation:6});
 await tick(f);assert.deepEqual(f.calls.at(-1),{action:'formation',scene:6,npc:undefined});
 f.state.command='pending';await tick(f);
 assert(!f.calls.some(x=>x.action==='move'));
 f.state.command='ok';await tick(f);await tick(f);
 assert.equal(f.calls.at(-1).action,'move');
 assert.equal(f.calls.filter(x=>x.action==='formation').length,1);

 const g=fixture(),startCall=g.r.call;
 g.r.call=(a,scene,npc)=>a==='formation'?Promise.resolve({status:'failed'}):startCall(a,scene,npc);
 await g.r.start({formation:6});await tick(g);
 assert.match(g.r.summary,/编队切换失败/);
 assert(!g.calls.some(x=>x.action==='move'));
});
