'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {Gvg,windowAt}=require('../src/main/gvg');
const {Activities,validate}=require('../src/main/timed-activities');
const start=Date.parse('2026-12-16T11:30:00Z');

function fixture(mode='both',history) {
  const events=[],logs=[],toasts=[];
  let now=start,delay=0;
  const clock={now:()=>now,setTimeout(fn,ms){delay=ms;},clearTimeout(){}};
  const c={hasAuthenticatedPlayer:()=>true,readyContexts:new Set([7]),api:{}};
  c.log=m=>logs.push(m);
  const g=new Gvg(c,mode,clock,history,m=>toasts.push(m.message));
  async function step(...replies) {
    now+=delay;
    const expected=events.length+replies.length;
    const movie={easyGvg(action,id,kind){
      events.push({action,id,kind,now});
      const result=replies.shift();
      return typeof result==='function'?result():result;
    }};
    c.api.sendCommand=async(_,params)=>({result:{value:await vm.runInNewContext(params.expression,
      {document:{querySelectorAll:()=>[movie]}})}});
    await g.tick();
    assert.equal(events.length,expected);
    assert.equal(replies.length,0);
  }
  return {events,c,g,step,logs,toasts};
}
test('Beijing Wed/Sat 19:30 only, legacy reminder settings never enable auto-entry',()=>{
  assert.equal(windowAt(start-1).active,false);
  assert.equal(windowAt(start).active,true);
  assert.equal(windowAt(start+12600000).active,false);
  const a=new Activities('',()=>false),c={fairyActivity:{stop(){}},updateFairyActivity(){}};
  const old=validate({...a.read('a'),war:'19:30'});
  assert.equal(old.autoWar,false);
  assert.throws(()=>validate({...old,autoCross:'true'}),/忍战/);
  a.bind(c,'a');
  const b=a.bindings.get(c);
  a.apply(c,b,{...old,autoCross:true});
  const first=b.gvg;
  a.bind(c,'b');
  assert.equal(first.stopped,true);
  assert.equal(a.bindings.get(c).gvg,undefined);
  a.release(c);
});
test('prefer eligible cross, retry unconfirmed entry and only deduplicate confirmed rounds',async()=>{
  const {step,events}=fixture();
  await step('pending');
  await step('ready:1:11','sent');
  assert.equal(events[2].kind,'cross');
  assert.equal(events[2].id,events[0].id);
  for(let i=0;i<10;i++)await step('pending');
  await step('pending');
  await step('ready:1:11','sent');
  await step('inside:cross');
  await step('pending');
  await step('ready:1:11');
  await step('pending');
  await step('ready:2:10','sent');
  assert.deepEqual(events.filter(e=>e.action==='enter').map(e=>e.kind),['cross','cross','war']);
});
test('a late battlefield opening after timeout completes only the matching round',async()=>{
  for(const kind of ['war','cross']){
    const {step,events,g}=fixture(kind);
    await step('pending');
    await step('ready:3:11','sent');
    for(let i=0;i<10;i++)await step('pending');
    await step('inside:'+kind);
    await step('pending');
    await step('ready:3:11');
    assert.match(g.message,/第 3 轮已进入/);
    await step('pending');
    await step('ready:4:11','sent');
    assert.equal(events.filter(e=>e.action==='enter').length,2);
  }
});
test('a different battlefield does not confirm the timed-out request',async()=>{
  const {step}=fixture('war');
  await step('pending');
  await step('ready:1:10','sent');
  for(let i=0;i<10;i++)await step('pending');
  await step('inside:cross');
  await step('pending');
  await step('ready:1:10','sent');
});
test('capacity wording matches battle tips but not inventory or generic failures',()=>{
  const source=require('fs').readFileSync(require.resolve('../scripts/gvg/EasyGvg.as'),'utf8');
  const pattern=source.match(/return \/(.+)\/\.test\(text\)/)[1];
  assert.ok(Buffer.from(require('../src/main/gvg-bridge.json'),'base64').includes(pattern));
  const full=new RegExp(pattern);
  for(const tip of ['战场已满','战场人数已达上限','当前战场参战人数已满！','人数已满，请鼓舞','参战人数已经达到上限','本组织出战人数已经满了','满员']){
    assert.ok(full.test(tip),tip);
  }
  for(const tip of ['网络错误','战场没有开放','战场奖励已满','队伍人数已满','背包已满','战场人数未满']){
    assert.ok(!full.test(tip),tip);
  }
});
test('full tip stops the round, logs and notifies once, even after rebinding',async()=>{
  for(const kind of ['war','cross']){
    const history=new Map();
    const {step,events,logs,toasts}=fixture(kind,history);
    await step('pending');
    await step('ready:1:11',kind==='war'?'full':'sent');
    if(kind==='cross'){
      await step('full');
      assert.equal(events[3].id,events[2].id);
    }
    await step('pending');
    await step('ready:1:11');
    assert.equal(logs.length,1);
    assert.deepEqual(toasts,logs);
    assert.match(logs[0],/人满.*请手动鼓舞.*目前鼓舞未开发/);
    const rebound=fixture(kind,history);
    await rebound.step('pending');
    await rebound.step('ready:1:11');
    await rebound.step('pending');
    await rebound.step('ready:2:11','sent');
    assert.equal(rebound.events.filter(e=>e.action==='enter').length,1);
  }
});
test('first entry plus three retries, no false full report, no more entries this round',async()=>{
  const {step,events,logs,toasts}=fixture();
  for(let n=0;n<4;n++){
    await step('pending');
    await step('ready:2:11','sent');
    assert.equal(logs.length,0);
    for(let i=0;i<10;i++)await step('pending');
  }
  await step('pending');
  await step('ready:2:11');
  const calls=events.filter(e=>e.action==='enter');
  assert.equal(calls.length,4);
  for(let i=1;i<calls.length;i++)assert.ok(calls[i].now-calls[i-1].now>=20000);
  assert.deepEqual(logs,toasts);
  assert.equal(logs.length,1);
  assert.match(logs[0],/重试 3 次.*未确认进场/);
  assert.doesNotMatch(logs[0],/人满/);
});
test('ignore late capacity hints after role release',async()=>{
  const {step,g,logs,toasts}=fixture();
  await step('pending');
  await step('ready:1:10','sent');
  await step(()=>{g.stop();return 'full';});
  assert.deepEqual(logs,[]);
  assert.deepEqual(toasts,[]);
});
test('no entry for wrong mode, ambiguous contexts, stale polls, or unknown states',async()=>{
  for(const mode of ['war','cross']){
    const {step,events,c,g}=fixture(mode);
    c.readyContexts.add(9);
    await step();
    c.readyContexts.delete(9);
    await step('busy');
    await step('pending');
    await step(mode==='war'?'ready:1:01':'ready:1:10');
    await step('pending');
    await step('ready:invalid:11');
    await step('pending');
    await step(()=>{g.stop();return 'ready:2:11';});
    assert.ok(!events.some(e=>e.action==='enter'));
  }
});
test('bridge compiled for AVM2 contains the narrow callback and game commands',()=>{
  const abc=Buffer.from(require('../src/main/gvg-bridge.json'),'base64');
  assert.equal(abc.readUInt16LE(2),46);
  for(const name of ['easyGvg','RequestGvgInfoCommand','OpenGvgPanelCommand','RequestMixGvgEnterCommand'])
    assert.ok(abc.includes(name));
});

test('boss activity blocks GVG and invalidates pending eligibility',async()=>{
  const {step,g,events}=fixture();
  let busy=true;
  g.bossBusy=()=>busy;
  await step();
  assert.match(g.message,/暂停忍战/);
  busy=false;
  await step('pending');
  await step(()=>{busy=true;return 'ready:2:11';});
  busy=false;
  await step('pending');
  await step('ready:2:11','sent');
  assert.deepEqual(events.map(e=>e.action),['query','poll','query','poll','enter']);
});

test('saving GVG and capture together preserves reservations and separates callbacks',t=>{
  const dir=require('fs').mkdtempSync(require('path').join(require('os').tmpdir(),'gvg-'));
  t.after(()=>require('fs').rmSync(dir,{recursive:true,force:true}));
  const file=require('path').join(dir,'activities.json');
  const a=new Activities(file,()=>false);
  const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
  const notices=[];
  a.bind(c,'one',()=>assert.fail('unexpected capture'),value=>notices.push(value));
  t.after(()=>a.release(c));
  const state=a.state(c);
  Object.assign(state.value,{beastCapture:true,beastMode:'manual',captureDays:[4],captureTime:'20:05',autoCross:true});
  a.state(c,state);
  const binding=a.bindings.get(c);
  a.reserveCapture(binding,false);
  const saved=new Activities(file,()=>false).read('one');
  assert.equal(saved.autoCross,true);
  assert.equal(saved.autoWar,false);
  assert.deepEqual(saved.captureDays,[4]);
  assert.equal(saved.captureTime,'20:05');
  const gvg=binding.gvg;
  gvg.finish({kind:'cross',round:2},'full');
  assert.match(notices[0].message,/跨服忍战.*手动鼓舞/);
  a.release(c);
  assert.equal(notices[1],null);
  assert.equal(gvg.stopped,true);
});

test('simultaneous GVG ticks cannot send duplicate eligibility requests',async()=>{
 const {g,c}=fixture();
 let calls=0;
 c.api.sendCommand=async()=>{calls++;return {result:{value:'pending'}}};
 await Promise.all([g.tick(),g.tick()]);
 assert.equal(calls,1);
});

test('war calendar covers every Beijing weekday and rolls to the next start after 23:00',()=>{
 for(let i=0;i<7;i++){
  const open=Date.parse('2026-12-14T19:30:00+08:00')+i*86400000;
  const scheduled=i===2||i===5;
  assert.equal(windowAt(open-1).active,false);
  assert.equal(windowAt(open).active,scheduled);
  assert.equal(windowAt(open+12600000-1).active,scheduled);
  assert.equal(windowAt(open+12600000).active,false);
  if(scheduled)assert.equal(windowAt(open+12600000).start,open+(i===2?3:4)*86400000);
 }
});
test('off-day does not inspect game, wakes at next opening',async()=>{
 const {g,c}=fixture();
 let delay;
 const now=Date.parse('2026-12-15T19:30:00+08:00');
 g.clock.now=()=>now;
 g.clock.setTimeout=(_,ms)=>{delay=ms;};
 c.api.sendCommand=assert.fail;
 await g.tick();
 assert.equal(delay,86400000);
});
