'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const core=require('../src/shared/core'),{registry:r,config:c}=core;
const {bundle,publish}=require('../scripts/export-core');
const {queueServices}=require('../src/main/task-services');
const json=x=>JSON.parse(JSON.stringify(x));
function web(){
 const ctx=vm.createContext({}, {codeGeneration:{strings:false,wasm:false}});
 vm.runInContext(bundle(),ctx);
 return ctx.KeepTheFireCore;
}
test('PC adapters share real configuration and schedule functions',()=>{
 assert.equal(require('../src/main/daily-queue').normalizeItems,c.normalizeItems);
 assert.equal(require('../src/main/profile-transfer').clean,c.clean);
 assert.equal(require('../src/main/timed-activities').validate,c.validate);
 assert.equal(require('../src/main/gvg').windowAt,core.calendar.windowAt);
 assert.equal(require('../src/main/fairy-activity').activityWindow,core.calendar.activityWindow);
 assert.equal(require('../src/main/boss-entry').foxDelay,core.calendar.foxDelay);
 assert.equal(require('../src/main/beast-schedule').due,core.calendar.due);
 assert.equal(require('../src/main/task-ledger').day,core.calendar.day);
});
test('feature IDs, native service bindings and adapter needs are explicit',()=>{
 assert.equal(new Set(r.features.map(f=>f.id)).size,r.features.length);
 assert.deepEqual(Object.keys(r.KEYS).sort(),core.daily.tasks.map(t=>t.type).sort());
 assert.equal(r.timed.length,6);
 assert.throws(()=>queueServices({}),/未注册/);
 const host=Object.fromEntries(r.services.map(s=>[s,{}]));
 const queue=queueServices({...host,trusteeship:{}});
 for(const [id,service] of Object.entries(r.KEYS))assert.equal(queue[service],host[service],id);
 const map=new Map(r.assess(['game.gvg']).map(f=>[f.id,f.status]));
 assert.equal(map.get('timed.autoWar'),'needs-test');
 assert.equal(map.get('timed.fox'),'needs-adapter');
 assert.equal(map.get('desktop.hyol'),'pc-only');
});
test('WebKit-compatible bundle and PC normalize all tasks and drop local progress identically',()=>{
 const w=web();
 const payload={daily:{activeId:'default',configurations:[{id:'default',name:'demo',
  items:core.daily.tasks.map(t=>({type:t.type,enabled:true,options:t.defaults}))}]},
  timed:{arena:true,battlefield:false,autoWar:true,captureDate:'local',foxDate:'local'}};
 const native=c.decodeProfile(1,payload);
 assert.deepEqual(json(w.config.decodeProfile(1,payload)),native);
 assert.equal(native.daily.configurations[0].items.length,14);
 assert.equal(native.timed.captureDate,undefined);
 for(const api of [c,w.config]){
  assert.throws(()=>api.decodeProfile(2,payload));
  assert.throws(()=>api.decodeProfile(1,{accounts:[]}));
  assert.throws(()=>api.normalizeItems([{type:'constructor',enabled:true}]));
  assert.throws(()=>api.normalizeItems([{type:'ninja-quiz',enabled:true},{type:'ninja-quiz',enabled:true}]));
 }
});
test('shared weekly windows return matching Beijing boundaries in isolated JS runtime',()=>{
 const {calendar:a}=core,b=web().calendar;
 for(let i=0;i<7;i++)for(const time of ['15:30','19:29','19:30','20:10','20:20','23:00']){
  const now=Date.parse('2026-12-14T'+time+':00+08:00')+i*86400000;
  for(const id of ['windowAt','activityWindow','foxDelay','day','beijingDate'])assert.deepEqual(json(b[id](now)),a[id](now));
 }
});
test('export is deterministic and reports changes against the last mobile baseline',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ktf-shared-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const m=publish(dir),file=path.join(dir,'manifest.json');
 assert.equal(m.sha256,publish(dir,file).sha256);
 m.features[0].capability='old';
 m.features.splice(1,1);
 fs.writeFileSync(file,JSON.stringify(m));
 publish(dir,file);
 assert.match(fs.readFileSync(path.join(dir,'ios-review.md'),'utf8'),/有变化[\s\S]*新增/);
 assert.deepEqual(fs.readdirSync(dir).sort(),['core.js','ios-review.md','manifest.json']);
});

test('mobile execution view excludes unverified operations without changing the original profile',()=>{
 const data={daily:{activeId:'default',configurations:[{id:'default',name:'sample',options:{trustAfter:true},
  items:[{type:'ninja-quiz',enabled:true}]}]},timed:{arena:true,battlefield:true,visual:true,autoFox:true}};
 const before=JSON.stringify(data);
 const {view,blocked}=web().config.executionView(1,data,['timed.arena']);
 assert.equal(view.timed.arena,true);
 assert.equal(view.timed.battlefield,false);
 assert.equal(view.timed.visual,undefined);
 assert.equal(view.daily.configurations[0].options.trustAfter,false);
 assert.deepEqual(Array.from(blocked).sort(),['daily.ninja-quiz','game.trusteeship','timed.battlefield','timed.fox']);
 assert.equal(JSON.stringify(data),before);
});
