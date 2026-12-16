'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'easy-tasks-'));
const target = path.join(temp,'core.js');
execFileSync(process.execPath,[path.join(__dirname,'../build-core.cjs'),target]);
const source = fs.readFileSync(target,'utf8');
fs.rmSync(temp,{recursive:true});
function fixture() {
  const timers = new Map();
  let serial = 0;
  const sandbox = {crypto:require('node:crypto').webcrypto, Date,
    setTimeout(fn,ms) {
      if (this.crypto !== sandbox.crypto) throw Error('Can only call Window.setTimeout on instances of Window');
      timers.set(++serial,{fn,ms});return serial;},
    clearTimeout(id) {
      if (this.crypto !== sandbox.crypto) throw Error('Invalid clearTimeout receiver');
      timers.delete(id);}};
  vm.runInNewContext(source,sandbox);
  const {prepareTransfer,createCore} = sandbox.EasyMobileCore;
  const input = {format:'easy-ios-1',settings:{startupTarget:'account:abc',audioVolume:4,muted:true,flashQuality:'low',gameFrameRate:0},
    accounts:[{id:'abc',qq:'12345678',zoneId:'31',groupId:'default',qqPwd:'SECRET',credentials:{private:'SECRET'}}],
    groups:[{id:'default',name:'默认',secret:'SECRET'}],
    daily:{format:2,plans:{'12345678:31':{activeId:'a',configurations:[{id:'a',name:'日常',items:[],options:{trustAfter:false}}]}}}};
  const {values} = prepareTransfer(input);
  const core = createCore({getItem:k=>values[k]??null,setItem:(k,v)=>{values[k]=v;}});
  async function tick() {
    const next = timers.entries().next().value;
    assert.ok(next,'missing timer');
    timers.delete(next[0]);
    await next[1].fn();
    await new Promise(resolve=>setImmediate(resolve));
  }
  return {mobile:sandbox.EasyMobileCore,input,prepareTransfer,core,tick,timers};
}

test('transfer only retains mobile fields and rejects malformed inactive configurations', () => {
  const {input,prepareTransfer} = fixture();
  const transfer = prepareTransfer(input);
  assert.ok(!JSON.stringify(transfer).includes('SECRET'));
  assert.equal(transfer.values['easy.startup-target'],'account:abc');
  assert.equal(JSON.parse(transfer.values['easy.display']).audioVolume,4);
  input.daily.plans['12345678:31'].configurations.push({id:'b',name:'b',items:[{type:'unknown',enabled:true}]});
  assert.throws(()=>prepareTransfer(input));
});

test('map preferences transfer as booleans without enabling device power or PiP', () => {
  const {input,prepareTransfer} = fixture();
  Object.assign(input.settings,{isolateMapPlayers:true,mapPlayersHidden:true,keepAwake:true,autoPiP:true});
  const display = JSON.parse(prepareTransfer(input).values['easy.display']);
  assert.equal(display.isolateMapPlayers,true);
  assert.equal(display.mapPlayersHidden,true);
  assert.equal(display.keepAwake,undefined);
  assert.equal(display.autoPiP,undefined);
  input.settings.mapPlayersHidden = 'false';
  assert.throws(()=>prepareTransfer(input));
});

test('all desktop daily types reach their AIR runners, then stop', async () => {
  const mapping = {'double-arena':'DoubleArena','arena-ranked':'Arena','arena-casual':'Arena','arena-first-win':'Arena',
    escort:'Escort','weekend-pursuit':'Wanted',wanted:'Wanted',befall:'Befall','ranked-battle':'RankedBattle',
    survival:'Survival','ninja-quiz':'NinjaQuiz','sealed-ninja':'SealedNinja','team-dungeon':'TeamDungeon',abundance:'TeamDungeon'};
  for (const [type,kind] of Object.entries(mapping)) {
    const {core,tick,timers} = fixture();
    await core.editPlan('abc');
    core.savePlan([{type,enabled:true,options:core.catalog.get(type).defaults}],false,'a');
    const calls = [];
    const run = core.execution(async (runner,args) => {
      calls.push({runner,args});
      return {status:'ok',teamMode:'auto',firstWin:true,firstWinLeader:args[5],attemptCount:args[4],allowHalfRewards:args[3]};
    });
    await run.start('12345678:31','a');
    await tick();
    assert.equal(calls[0]?.runner,kind,type+JSON.stringify(run.state().activity));
    assert.equal(calls[0].args[0],'start');
    assert.ok(run.state().active,type+JSON.stringify(run.state().activity));
    if (type==='weekend-pursuit') assert.equal(JSON.parse(calls[0].args[1]).practice,true);
    if (type==='abundance') assert.equal(JSON.parse(calls[0].args[1]).task,'abundance');
    await run.stop();
    assert.equal(calls.at(-1).args[0],'stop',type);
    assert.equal(timers.size,0,type);
  }
});

test('queue advances after completion, skips disabled tasks, stops on error and handles trusteeship', async () => {
  for (const fail of [false,true]) {
    const {core,tick} = fixture();
    await core.editPlan('abc');
    core.savePlan(['double-arena','wanted','ninja-quiz'].map(type=>({type,enabled:type!=='wanted',options:
      type==='double-arena'?{formation:1,rewardGoal:'wins-and-kills'}:{}})),true,'a');
    const starts = [];
    const run = core.execution(async (kind,args) => {
      if(args[0]==='start') starts.push(kind);
      if(kind==='DoubleArena' && args[0]==='start') {
        assert.equal(args[3],1);
        assert.equal(args[4],true);
        assert.equal(args[5],'auto');
        return {status:'ok',teamMode:'auto',formation:1,requireKillBoxes:true,batchKillBoxes:true};
      }
      if (args[0]==='trustStart') starts.push('trust');
      return {status:args[0]==='state'||args[0]==='trustState'?(fail?'error':'done'):'ok',completed:1};
    });
    await run.start('12345678:31','a');
    for(let i=0;i<25 && run.state().active;i++) await tick();
    assert.deepEqual(starts,fail?['DoubleArena']:['DoubleArena','NinjaQuiz','trust']);
    assert.equal(run.state().active,false);
    assert.equal(run.state().results['double-arena'],fail?'error':'success');
    if(!fail) assert.match(run.state().summary,/已进入游戏托管/);
  }
});

test('direct game login edits the connected role without a saved account and rejects role switches', async () => {
  const {core,tick} = fixture();
  const key = '88776655:72';
  const runner = core.execution(async () => ({status:'ok'}));
  const initial = await runner.command(key,'state');
  assert.equal(initial.items.length,0);
  const options = {expectedId:initial.configurationId};
  await runner.command(key,'save',{...options,items:[{type:'ninja-quiz',enabled:true,options:{}}]});
  await runner.command(key,'start',options);
  await tick();
  await assert.rejects(runner.command(key,'create',options));
  await assert.rejects(runner.command('12345678:31','state'));
  await runner.command(key,'stop');
  const reopened = core.execution(async()=>{});
  assert.equal((await reopened.command(key,'state')).items[0].type,'ninja-quiz');
  assert.equal(core.accounts.all().length,1);
});

test('PC import retains full file, gates execution, and leaves on-device settings independent',()=>{
 const {input,prepareTransfer,mobile}=fixture();
 const key='12345678:31';
 const c=input.daily.plans[key].configurations[0];
 c.items=[{type:'double-arena',enabled:true,options:{teamMode:'premade'}}];
 c.options.trustAfter=true;
 const before=JSON.stringify(input);
 const {file,values,blocked}=prepareTransfer(input);
 assert.equal(JSON.stringify(input),before);
 assert.equal(file.daily.plans[key].configurations[0].items[0].enabled,true);
 const local=JSON.parse(values['easy.daily-plans']).plans[key].configurations[0];
 assert.equal(local.items[0].enabled,false);
 assert.equal(local.items[0].options.teamMode,'premade');
 assert.equal(local.options.trustAfter,false);
 assert.deepEqual([...blocked],['daily.double-arena','game.trusteeship']);
 const timed={battlefield:true,arena:true,autoWar:true,autoCross:true,autoFox:true,beastCapture:true,visual:true};
 const result=mobile.mobileProfile(1,{timed});
 assert.equal(result.blocked.length,6);
 assert.equal(result.view.timed.visual,undefined);
 assert.equal(result.view.timed.autoFox,false);
 assert.equal(timed.autoFox,true);
 assert.throws(()=>mobile.mobileProfile(2,{timed}));
});
