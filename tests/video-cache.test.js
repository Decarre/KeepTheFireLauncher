'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), http = require('http');
const { execFileSync } = require('child_process');
const { VideoCache, videoKey, byteRange, hash } = require('../src/main/video-cache');
const { RequestRouter } = require('../src/main/request-router');
function setup(t) {
  const base = path.resolve(__dirname, '../.cache/video-tests'); fs.mkdirSync(base, { recursive: true });
  const root = fs.mkdtempSync(path.join(base, 'run-')), resources = path.join(root, 'resources'); fs.mkdirSync(resources);
  const bytes = Buffer.from('FLV-test-payload');
  const item = { file: 'test.flv', source: 'https://res.huoying.qq.com/NarutoBeta1.0Build1/assets/battle/video/test.flv', bytes: bytes.length, sha256: hash(bytes) };
  fs.writeFileSync(path.join(resources, item.file), bytes); fs.writeFileSync(path.join(resources, 'manifest.json'), JSON.stringify([item]));
  const cache = new VideoCache({ directory: path.join(root, 'media/ultimate'), resources });
  t.after(() => { cache.stop(); const resolved = fs.realpathSync(root); assert(resolved.startsWith(base + path.sep)); fs.rmSync(resolved, { recursive: true, force: true }); });
  return { cache, bytes, item, root };
}
function request(url, method = 'GET', headers = {}) {
  return new Promise((resolve, reject) => { const req = http.request(url, { method, headers }, res => { const data = []; res.on('data', b => data.push(b)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(data) })); }); req.on('error', reject); req.end(); });
}
test('video identity retains build, domain and protocol; ranges reject unsupported/invalid requests', () => {
  const url = 'https://res.huoying.qq.com/NarutoBeta1/assets/battle/video/a.flv'; assert(videoKey(url));
  for (const value of [url.replace('https:', 'http:'), url.replace('qq.com/', 'qq.com:99/'), url.replace('qq.com/', 'qq.com.evil/'), url.replace('a.flv', '../a.flv')]) assert.equal(videoKey(value), null);
  assert.deepEqual(byteRange('bytes=-3', 10), { start: 7, end: 9 });
  for (const value of ['bytes=10-', 'bytes=2-1', 'bytes=0-1,4-5', 'bytes=-0']) assert.equal(byteRange(value, 10), false);
});
test('verified shared cache supports GET, HEAD, ranges and explicit corrupt-file fallback', async t => {
  const { cache, bytes, item } = setup(t); await cache.start();
  const url = cache.match(item.source); assert(url); assert.equal(cache.match(item.source.replace('Build1', 'Build2')), null);
  assert((await request(url)).bytes.equals(bytes));
  const head = await request(url, 'HEAD'); assert.equal(head.status, 200); assert.equal(head.bytes.length, 0);
  const partial = await request(url, 'GET', { Range: 'bytes=2-5' }); assert.equal(partial.status, 206); assert(partial.bytes.equals(bytes.subarray(2, 6))); assert.equal(partial.headers['cache-control'], 'no-store');
  assert.equal((await request(url, 'GET', { Range: 'bytes=100-' })).status, 416);
  assert.equal((await request(cache.base + '/video/../../accounts.enc')).status, 404);
  assert.equal((await request(cache.base + '/crossdomain.xml')).status, 200);
  cache.enabled = false; assert.equal(cache.match(item.source), null); cache.enabled = true;
  fs.writeFileSync(path.join(cache.directory, item.file), Buffer.alloc(bytes.length));
  const fallback = await request(url); assert.equal(fallback.status, 307); assert.equal(fallback.headers.location, item.source); assert.equal(cache.match(item.source), null);
});
test('prepare repairs bad cache; clear affects only managed media; stopped service never redirects', async t => {
  const { cache, bytes, item, root } = setup(t); await cache.start();
  const marker = path.join(root, 'accounts.enc'); fs.writeFileSync(marker, 'keep');
  fs.writeFileSync(path.join(cache.directory, item.file), 'bad'); await cache.prepare(); assert(fs.readFileSync(path.join(cache.directory, item.file)).equals(bytes));
  cache.clear(); assert(fs.existsSync(marker)); assert(!fs.existsSync(path.join(cache.directory, item.file))); assert.equal(cache.match(item.source), null);
  cache.stop(); assert.equal(cache.match(item.source), null);
});
test('manifest-only install imports a validated video ZIP and starts playback without restarting', async t => {
  const { cache, bytes, item, root } = setup(t);
  const source = path.join(cache.resources, item.file);
  const archive = path.join(root, 'videos.zip');
  execFileSync(require('7zip-bin').path7za, ['a', '-tzip', '-mx=0', archive, item.file], { cwd: cache.resources });
  fs.unlinkSync(source);
  await cache.start();
  assert.equal(cache.match(item.source), null);
  assert.equal(await cache.importArchive(archive), 1);
  assert.deepEqual((await request(cache.match(item.source))).bytes, bytes);
  assert.deepEqual(fs.readdirSync(cache.directory), [item.file]);
  const incompatible = path.join(root, 'modified.zip');
  fs.writeFileSync(source, Buffer.alloc(bytes.length));
  execFileSync(require('7zip-bin').path7za, ['a', '-tzip', '-mx=0', incompatible, item.file], { cwd: cache.resources });
  await assert.rejects(cache.importArchive(incompatible), /视频校验失败/);
  assert.deepEqual((await request(cache.match(item.source))).bytes, bytes);
});
test('request router owns one listener per session and bypasses unrelated requests', () => {
  const calls = [], session = { webRequest: { onBeforeRequest: (filter, listener) => calls.push({ filter, listener }) } };
  const router = new RequestRouter({ match: url => url === 'known' ? 'http://127.0.0.1/video/token' : null });
  router.attach(session); router.attach(session); assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].filter.urls, [
    'https://res.huoying.qq.com/NarutoBeta*/assets/battle/video/*.flv*',
    'http://huoying.qq.com/webgame_login/qqgame/*'
  ]);
  calls[0].listener({ url: 'other' }, result => assert.deepEqual(result, {}));
  calls[0].listener({ url: 'known' }, result => assert(result.redirectURL));
});

test('parallel range requests share asynchronous validation and never synchronously read a movie',async t=>{
  const {cache,bytes,item}=setup(t);await cache.start();
  const file=path.join(cache.directory,item.file),url=cache.match(item.source);
  const read=fs.readFileSync,stream=fs.createReadStream;let hashes=0;
  fs.readFileSync=function(name,...args){if(path.resolve(String(name))===file)throw new Error('Synchronous movie read');return read.call(this,name,...args);};
  fs.createReadStream=function(name,options){if(path.resolve(String(name))===file&&options&&typeof options.fd==='number')hashes++;return stream.call(this,name,options);};
  try{
    const responses=await Promise.all(Array.from({length:8},()=>request(url,'GET',{Range:'bytes=2-5'})));
    assert(responses.every(r=>r.status===206&&r.bytes.equals(bytes.subarray(2,6))));assert.equal(hashes,1);
    await request(url,'HEAD');assert.equal(hashes,1);
    await new Promise(resolve=>setTimeout(resolve,5));fs.writeFileSync(file,Buffer.alloc(bytes.length));
    assert.equal((await request(url)).status,307);assert.equal(hashes,2);
  }finally{fs.readFileSync=read;fs.createReadStream=stream;}
});

test('clearing during asynchronous preparation does not resurrect video entries; concurrent starts share one server',async t=>{
  const {cache,item}=setup(t);
  const preparation=cache.prepare();cache.clear();await preparation;assert.equal(cache.entries.size,0);assert.equal(cache.match(item.source),null);
  await Promise.all([cache.start(),cache.start(),cache.start()]);assert(cache.server.listening);assert.equal(cache.entries.size,1);
  assert.equal((await request(cache.match(item.source),'HEAD')).status,200);
});


test('hall frame upgrade retains all official parameters without redirecting unrelated URLs',()=>{
 const calls=[],router=new RequestRouter(),ses={webRequest:{onBeforeRequest:(filter,listener)=>calls.push({filter,listener})}};
 router.attach(ses);const {filter,listener}=calls[0];assert(filter.urls.includes('http://huoying.qq.com/webgame_login/qqgame/*'));
 const source='http://huoying.qq.com/webgame_login/qqgame/?pf=qqgame&openid=synthetic%2Bname&openkey=synthetic%3Dkey&appid=1103286479';
 listener({url:source},result=>assert.equal(result.redirectURL,source.replace('http:','https:')));
 for(const url of [source.replace('huoying.qq.com','huoying.qq.com.attacker.test'),source.replace('/webgame_login/qqgame/','/other/'),source.replace('http:','https:')])listener({url},result=>assert.deepEqual(result,{}));
});
