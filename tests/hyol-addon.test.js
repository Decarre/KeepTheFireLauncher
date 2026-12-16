'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),os=require('os');
const {createAddon}=require('../src/main/hyol-addon');
const {unpack}=require('../src/main/hyol-unpack');
const input='D:\\Downloads\\新版安装包.exe',win={isDestroyed:()=>false};
function fixture(t,options={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'hyol-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const dir=path.join(root,'addons','hyolhelper-desktop'),file=path.join(dir,'hyolhelper-desktop.exe');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(file,'2.2.0');
  let prompts=0;
  const dialog={showMessageBox:async(w,o)=>{
    assert.equal(o.defaultId,0);
    prompts++;
    return {response:options.cancel?0:1};
  }};
  const call=createAddon('',root,dialog,async(src,dest)=>{
    assert.equal(src,input);
    if(options.fail)throw Error('invalid');
    fs.writeFileSync(dest,options.version||'2.10.0');
  },async(action,f)=>{
    if(action==='open'){assert.equal(f,file);return {opened:true};}
    return {running:options.running,version:fs.readFileSync(f,'utf8')};
  });
  return {file,call,prompts:()=>prompts};
}
test('opens fixed local copy, updates only on confirmation and retains backup',async t=>{
  const {file,call,prompts}=fixture(t);
  assert.ok((await call('open',win,input)).opened);
  assert.equal(prompts(),0);
  assert.ok((await call('update',win,input)).updated);
  assert.equal(prompts(),1);
  assert.equal(fs.readFileSync(file,'utf8'),'2.10.0');
  assert.equal(fs.readFileSync(file+'.bak','utf8'),'2.2.0');
});
for(const [name,options,key] of [
  ['cancel',{cancel:true},'cancelled'],['already installed',{version:'2.2.0'},'same'],
  ['busy',{running:true},'running'],['downgrade',{version:'2.1.0'},'older'],['bad installer',{fail:true},'package']
])test('preserves installed add-on on '+name,async t=>{
  const {file,call}=fixture(t,options);
  const result=await call('update',win,input);
  assert.ok(result[key] || result.error===key);
  assert.equal(fs.readFileSync(file,'utf8'),'2.2.0');
  assert.deepEqual(fs.readdirSync(path.dirname(file)),[path.basename(file)]);
});
test('no concurrent updates, no legacy task execution or non-exe import',async t=>{
  const {call}=fixture(t);
  const pending=call('update',win,input);
  assert.equal((await call('update',win,input)).error,'busy');
  await pending;
  assert.equal((await call('run',win)).error,'invalid');
  assert.equal((await call('update',win,input+'.txt')).error,'invalid');
});
test('invalid archive rejected without running or writing it',()=>{
  assert.throws(()=>unpack(__filename,__filename+'.tmp'),/unsupported/);
});
