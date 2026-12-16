'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'../src/renderer',file),'utf8');
test('every static launcher setting has a unique control and dedicated help',()=>{
 const source=read('setting-help.js');
 const registry=vm.runInNewContext('('+source.split('const descriptions = ')[1].split('};')[0]+'})');
 const ids=new Set();
 for(const [,body] of read('launcher.html').matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)){
  const controls=[...body.matchAll(/<(?:input|select)\b[^>]*>/g)];
  if(!controls.length)continue;
  assert.equal(controls.length,1,body);
  const id=controls[0][0].match(/\bid="([^"]+)"/)?.[1];
  assert.ok(id&&!ids.has(id),body);
  ids.add(id);
  assert.ok(registry[id]?.[0]?.trim()&&registry[id]?.[1]?.trim(),id+' 缺少独立说明');
 }
 assert.ok(ids.size>=69);
 for(const id of ['davURL','davUser','davPass','pairCode'])assert.ok(ids.has(id));
 assert.ok(!ids.has('syncSecret'));
});
