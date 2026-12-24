'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Modules}=require('../src/main/modules');
const {Updates,select,verify,message,request}=require('../src/main/online-updates');
const crypto=require('crypto');
const spec=(id,deps=[],extra={})=>({id,key:id,deps,start(){},stop(){},...extra});
test('registry rejects duplicate, missing and circular dependencies',()=>{
 assert.throws(()=>new Modules([spec('a'),spec('a')]),/重复/);
 assert.throws(()=>new Modules([spec('a',['none'])]).set('a',true),/依赖/);
 const reg=new Modules([spec('a',['b'],{required:true}),spec('b',['a'],{required:true})]);
 assert.throws(()=>reg.set('a',true),/循环/);
});
test('lifecycle is idempotent, isolates errors and stops dependents first',()=>{
 const log=[];
 const reg=new Modules([spec('a',[],{required:true,start(){log.push('start');},stop(){log.push('a');}}),
  spec('b',['a'],{stop(){log.push('b');}}),spec('bad',[],{start(){throw Error('broken');}}),spec('good')]);
 reg.boot({get:()=>true});reg.set('b',true);
 assert.deepEqual(reg.list().map(m=>m.state),['on','on','error','on']);
 assert.throws(()=>reg.set('a',false),/先关闭/);
 reg.close();reg.close();assert.deepEqual(log,['start','b','a']);
});
test('failed setting write restores previous state',()=>{
 const m=new Modules([spec('x')]);
 assert.throws(()=>m.change({set(){throw Error('disk');}},'x',true),/disk/);
 assert.equal(m.list()[0].state,'off');
});
const row={tag_name:'trial-v1.7.14',prerelease:true,assets:[{name:'app.asar'},{name:'app.asar.sig'}],body:'notes'};
test('ignore stable, iOS, drafts, old or unsigned packages',()=>{
 assert.equal(select([{...row,tag_name:'ios-v9.0.0'},{...row,draft:true},{...row,prerelease:false}],'1.7.13'),null);
 assert.equal(select([row],'1.7.14'),null);
 assert.equal(select([{...row,assets:[]}],'1.7.13').ready,false);
 assert.equal(select([row],'1.7.13').latest,'1.7.14');
});
test('tampered bytes and replay with a different version are rejected',()=>{
 const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const b=Buffer.from('fixture'),sig=crypto.sign('sha256',message('1.7.14',b),privateKey);
 assert.equal(verify('1.7.14',b,sig,publicKey).length,64);
 assert.throws(()=>verify('1.7.15',b,sig,publicKey));
 assert.throws(()=>verify('1.7.14',Buffer.from('changed'),sig,publicKey));
});
test('cancel invalidates pending response, no concurrent checks or silent retries',async()=>{
 let finish;
 const u=new Updates('1.7.13',()=>new Promise(r=>{finish=r;}));
 u.start();const checking=u.check();
 await assert.rejects(u.check(true),/正在/);u.stop();finish(Buffer.from(JSON.stringify([row])));
 await assert.rejects(checking,/取消/);
 assert.equal(await u.check(),null);
 await assert.rejects(u.download('1.7.14'),/启用/);
});
test('reject insecure origin and foreign redirect without network',async()=>{
 for(const url of ['http://github.com','https://github.com.invalid','file:///tmp/update'])await assert.rejects(request(url,1024,{}));
});
test('public feed fallback needs both the trial tag and prerelease badge',async()=>{
 const root='https://github.com/Decarre/KeepTheFireLauncher/releases';
 let badge=false;
 const u=new Updates('1.7.13',async url=>{
  if(url.includes('api.github.com'))throw Error('GitHub 返回 403');
  if(url.endsWith('.atom'))return Buffer.from('<feed xmlns="atom"><entry><id>tag:github.com,2008:Repository/123/trial-v1.7.14</id><link href="'+root+'/tag/trial-v1.7.14"/></entry></feed>');
  if(url.includes('expanded_assets'))return Buffer.from(['app.asar','app.asar.sig'].map(n=>'href="/Decarre/KeepTheFireLauncher/releases/download/trial-v1.7.14/'+n+'"').join(' '));
  return Buffer.from(badge?'<span>Pre-release</span>':'<span>Latest</span>');
 });
 u.start();await assert.rejects(u.check(),/渠道/);
 badge=true;assert.equal((await u.check(true)).ready,true);
});
test('formal package checks stable releases only and never stages a trial',async()=>{
 let row={tag_name:'v1.7.15',body:'release',prerelease:true};
 const u=new Updates('1.7.14',async url=>{assert.match(url,/releases\/latest$/);return Buffer.from(JSON.stringify(row))},true);
 u.start();assert.equal(await u.check(true),null);
 row.prerelease=false;
 assert.deepEqual(await u.check(true),{latest:'1.7.15',stable:true,ready:false,notes:'release'});
 await assert.rejects(u.download('1.7.15'));u.stop();
});
