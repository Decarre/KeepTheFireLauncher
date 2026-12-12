'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { Readable } = require('stream');
const { VideoCache } = require('../src/main/video-cache');
const { LearnedVideos } = require('../src/main/learned-videos');
const { RequestRouter } = require('../src/main/request-router');
const { Settings } = require('../src/main/settings');
const url = 'https://res.huoying.qq.com/NarutoBeta11.42Build301/assets/battle/video/skill.flv';
const data = Buffer.from('464c560105000000090000000009000003000000000000001701000000000e','hex');
function setup(t) {
  const root = fs.mkdtempSync(path.resolve(__dirname,'../.cache/learn-test-'));
  const base = new VideoCache({directory:path.join(root,'ultimate'),resources:path.resolve(__dirname,'../resources/videos')});
  const calls = [];
  const auto = new LearnedVideos(base, async source => {
    calls.push(source);
    const response = Readable.from([source.includes('bad') ? Buffer.alloc(data.length) : data]);
    response.statusCode = 200;
    response.headers = {'content-length': String(data.length)};
    return response;
  });
  t.after(() => {auto.stop();base.stop();fs.rmSync(root,{recursive:true,force:true});});
  return {auto,base,calls,root};
}
async function idle(auto) {
  for (let i=0; i<200 && auto.busy; i++) await new Promise(resolve => setTimeout(resolve,10));
  assert(!auto.busy);
}
const event = {url,method:'GET',statusCode:200};
test('learn after success, deduplicate, serve ranges, reuse across restarts, isolate imported files', async t => {
  const {auto,base,calls} = setup(t);
  let complete, before;
  new RequestRouter(base, auto).attach({webRequest:{
    onBeforeRequest:(_,fn)=>{before=fn;}, onCompleted:(_,fn)=>{complete=fn;}
  }});
  complete(event);
  assert.equal(calls.length,0);
  await auto.toggle(true);
  complete({...event,statusCode:404});
  complete({...event,url:url.replace('qq.com','example.org')});
  complete({...event,url:url+'?private=1'});
  complete(event);
  await idle(auto);
  assert.deepEqual(calls,[url]);
  before(event,result=>assert.equal(result.redirectURL,auto.match(url)));
  const response = await fetch(auto.match(url),{headers:{Range:'bytes=0-2'}});
  assert.equal(response.status,206);
  assert.equal(await response.text(),'FLV');
  assert.equal(auto.match(url.replace('301','302')),null);
  await auto.toggle(false);
  assert.equal(auto.match(url),null);
  auto.stop();
  await auto.toggle(true);
  assert(auto.match(url));
  complete({...event,url:url.replace('301','302')});
  await idle(auto);
  const items = await auto.manage('list','auto');
  assert.equal(items.length,2);
  base.safeDirectory();
  const file = path.join(base.directory,base.manifest[0].file);
  fs.writeFileSync(file,data);
  await assert.rejects(auto.manage('delete','auto','../ultimate/a.flv'));
  await auto.manage('delete','auto',items[0].id);
  assert.equal(auto.scan().length,1);
  await auto.manage('clear','auto');
  assert.equal(auto.scan().length,0);
  assert(fs.existsSync(file));
  await auto.manage('clear','import');
  assert(!fs.existsSync(file));
});
test('reject non-video, oversize and cancelled downloads; persist capacity', async t => {
  const {auto,root} = setup(t);
  const file = path.join(root,'settings.json');
  const settings = new Settings(file);
  assert.equal(settings.get('videoLimitMB'),3072);
  settings.set('videoLimitMB',789);
  assert.equal(new Settings(file).get('videoLimitMB'),789);
  for(const value of [0,3.5,102401,'512']) assert.throws(()=>settings.set('videoLimitMB',value));
  await auto.toggle(true);
  auto.observe({...event,url:url.replace('skill','bad')});
  await idle(auto);
  auto.limit=10;
  auto.observe(event);
  await idle(auto);
  auto.limit=500;
  auto.observe(event);
  await auto.toggle(false);
  await idle(auto);
  assert.deepEqual(fs.readdirSync(auto.directory),[]);
});
