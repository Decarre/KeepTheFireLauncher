'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {isFashionResource,decodeMovie,patchFashion}=require('../src/main/fashion-filters-swf');
test('fashion filtering defaults on and disabled resources pass through without reading or patching',async()=>{
 const {defaults}=require('../src/main/settings');assert.equal(defaults.fashionFilters,true);
 const {EventEmitter}=require('node:events');const {VisibilityResource}=require('../src/main/visibility-resource');
 const api=new EventEmitter(),contents=new EventEmitter(),calls=[];let enabled=false,patches=0;
 api.sendCommand=async(method)=>{calls.push(method);if(method==='Fetch.getResponseBody')return {body:Buffer.from('fixture').toString('base64'),base64Encoded:true};};
 contents.debugger=api;contents.isDestroyed=()=>false;
 const controller=new VisibilityResource(contents,()=>{},{enabled:key=>key==='fashionFilters'&&enabled,patch:bytes=>{patches++;return bytes;}});
 await controller.ready;calls.length=0;
 const request={requestId:'fashion-disabled',request:{url:'https://res.huoying.qq.com/NarutoBeta10.46Build301/flash/tabard/TabardPlugin.swf'},responseStatusCode:200};
 await controller.respond(request);assert.deepEqual(calls,['Fetch.continueRequest']);assert.equal(patches,0);
 enabled=true;calls.length=0;await controller.respond({...request,requestId:'fashion-enabled'});
 assert.deepEqual(calls,['Fetch.getResponseBody','Fetch.fulfillRequest']);assert.equal(patches,1);controller.stop();
});
test('fashion filtering patches only the official module and rejects unrecognized content',()=>{
 assert(isFashionResource('https://res.huoying.qq.com/NarutoBeta10.46Build301/flash/tabard/TabardPlugin.swf?v=5'));
 for(const url of ['https://res.huoying.qq.com.attacker.test/NarutoBeta10/flash/tabard/TabardPlugin.swf','https://res.huoying.qq.com:8888/NarutoBeta10/flash/tabard/TabardPlugin.swf','https://user@res.huoying.qq.com/NarutoBeta10/flash/tabard/TabardPlugin.swf','https://res.huoying.qq.com/NarutoBeta10/flash/ninja/NinjaPlugin.swf','file:///NarutoBeta10/flash/tabard/TabardPlugin.swf'])assert.equal(isFashionResource(url),false);
 const unknown=Buffer.from('Unknown weekly module');assert.equal(patchFashion(unknown),null);assert.equal(decodeMovie(unknown),unknown);
});
test('published fashion artifact is intact and preserves normal Flash loading',()=>{
 const root=path.join(__dirname,'../src/flash');const manifest=JSON.parse(fs.readFileSync(path.join(root,'fashion-filters.json')));const bytes=fs.readFileSync(path.join(root,'fashion-filters.swf'));
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),manifest.patched);
 assert(['CWS','FWS'].includes(bytes.toString('ascii',0,3)));
 const body=bytes[0]===67?zlib.inflateSync(bytes.subarray(8)):bytes.subarray(8);assert.equal(body.length+8,bytes.readUInt32LE(4));
 for(const text of ['EasyLauncher.fashionFilters','EasyFashionFilters','FashionComposePage','FashionTransformPage','FashionStrongPage'])assert(body.includes(Buffer.from(text)));
 // FileAttributes remains before the first executable ABC.
 const start=Math.ceil((5+(body[0]>>3)*4)/8)+4;
 assert.equal(body.readUInt16LE(start)>>6,69);
});
