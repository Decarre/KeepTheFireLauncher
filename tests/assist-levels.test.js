'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {isAssistResource,decodeMovie,patchAssist}=require('../src/main/assist-levels-swf');
test('ninja pinning and assistance independently control the shared ninja resource',async()=>{
 const {defaults}=require('../src/main/settings');assert.equal(defaults.assistLevels,true);assert.equal(defaults.ninjaPins,true);
 const {EventEmitter}=require('node:events');const {VisibilityResource}=require('../src/main/visibility-resource');
 const api=new EventEmitter(),contents=new EventEmitter(),calls=[];const settings={};
 api.sendCommand=async(method)=>{calls.push(method);if(method==='Fetch.getResponseBody')return {body:Buffer.from('fixture').toString('base64'),base64Encoded:true};};
 contents.debugger=api;contents.isDestroyed=()=>false;
 const controller=new VisibilityResource(contents,()=>{},{enabled:key=>settings[key],patch:bytes=>bytes});
 await controller.ready;calls.length=0;
 const urls=[
  'https://res.huoying.qq.com/NarutoBeta10.46Build301/flash/ninjaAid/NinjaAidPlugin.swf',
  'https://res.huoying.qq.com/NarutoBeta8.35Build302/flash/secretRoll/SecretRollPlugin.swf',
  'https://res.huoying.qq.com/NarutoBeta10.42Build302/flash/ninja/NinjaPlugin.swf',
 ];
 for(const assistLevels of [false,true]){
  for(const ninjaPins of [false,true]){
   Object.assign(settings,{assistLevels,ninjaPins});
   for(const url of urls){
    calls.length=0;
    await controller.respond({requestId:url,request:{url},responseStatusCode:200});
    const patched=assistLevels || (ninjaPins && url.includes('/flash/ninja/'));
    assert.deepEqual(calls,patched?['Fetch.getResponseBody','Fetch.fulfillRequest']:['Fetch.continueRequest']);
   }
  }
 }
 controller.stop();
});
test('assistance levels patches only the official module and rejects unrecognized content',()=>{
 assert(isAssistResource('https://res.huoying.qq.com/NarutoBeta10.46Build301/flash/ninjaAid/NinjaAidPlugin.swf?v=5'));
 for(const url of ['https://res.huoying.qq.com.attacker.test/NarutoBeta10/flash/ninjaAid/NinjaAidPlugin.swf','https://res.huoying.qq.com:8888/NarutoBeta10/flash/ninjaAid/NinjaAidPlugin.swf','https://user@res.huoying.qq.com/NarutoBeta10/flash/ninjaAid/NinjaAidPlugin.swf','https://res.huoying.qq.com/NarutoBeta10/flash/ninja/NinjaPlugin.swf','file:///NarutoBeta10/flash/ninjaAid/NinjaAidPlugin.swf'])assert.equal(isAssistResource(url),false);
 const unknown=Buffer.from('Unknown weekly module');assert.equal(patchAssist(unknown),null);assert.equal(decodeMovie(unknown),unknown);
});
test('published assistance artifact is intact and preserves normal Flash loading',()=>{
 const root=path.join(__dirname,'../src/flash');const manifest=JSON.parse(fs.readFileSync(path.join(root,'assist-levels.json')));const bytes=fs.readFileSync(path.join(root,'assist-levels.swf'));
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),manifest.patched);
 assert(['CWS','FWS'].includes(bytes.toString('ascii',0,3)));
 const body=bytes[0]===67?zlib.inflateSync(bytes.subarray(8)):bytes.subarray(8);assert.equal(body.length+8,bytes.readUInt32LE(4));
 for(const text of ['EasyLauncher.assistLevels','EasyAssistLevels','NinjaListRender'])assert(body.includes(Buffer.from(text)));
 // FileAttributes remains before the first executable ABC.
 const start=Math.ceil((5+(body[0]>>3)*4)/8)+4;
 assert.equal(body.readUInt16LE(start)>>6,69);
});
