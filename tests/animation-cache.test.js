'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path'),
  fs = require('fs');
const { Readable } = require('stream');
const { AnimationCache, parseAsset } = require('../src/main/animation-cache');
const { Settings } = require('../src/main/settings');
const role = 'assets/battle/role/left/11014501.swf';
const fx = 'assets/battle/effect/sample.swf';
const shared = 'assets/battle/share/bitmapShare.swf';
const url = (key, version = 1) => 'https://res.huoying.qq.com/NarutoBeta7.26Build' + version + '/' + key;
const fixture = Buffer.from('4657530a100000000800001801000000', 'hex');
const row = (id, keys, v = 1) => ({
  id,
  name: id,
  files: keys.map((key) => ({ path: key, url: url(key, v), bytes: fixture.length })),
});
const snap = (...rows) => ({ rows, version: 'release', skillReady: true, key: 'active' });
function setup(t) {
  const dir = path.resolve(__dirname, '../.cache');
  fs.mkdirSync(dir, { recursive: true });
  const root = fs.mkdtempSync(path.join(dir, 'anim-unit-'));
  const settings = new Settings(path.join(root, 'settings.json'));
  settings.set('animationCache', true);
  const calls = [];
  const fetch = async (src) => {
    calls.push(src);
    const res = Readable.from([fixture]);
    res.statusCode = 200;
    res.headers = { 'content-length': fixture.length };
    return res;
  };
  const cache = new AnimationCache(root, settings, () => {}, fetch);
  const state = { roster: new Map(), wanted: new Map(), seen: new Map() };
  cache.load();
  cache.clients.set(1, state);
  t.after(() => {
    cache.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { cache, state, settings, calls, root, fetch };
}
async function idle(cache) {
  for (let i = 0; i < 200 && cache.running; i++) await new Promise((done) => setTimeout(done, 5));
  assert.equal(cache.running, null);
}
test('only selected assets, share filter, duplicates, pins, inactive cleanup and restart', async (t) => {
  const { cache, state, settings, calls, root, fetch } = setup(t);
  const a = row('11014501', [role, fx, fx]),
    b = row('11014502', [fx]);
  settings.set('animationShared', false);
  cache.update(state, snap(a, b, row('shared', [shared])));
  await idle(cache);
  assert.deepEqual(calls, [url(role), url(fx)]);
  assert.equal(cache.used, fixture.length);
  assert.equal(await cache.lookup(1, url(role)), fixture.toString('base64'));
  assert.equal(await cache.lookup(2, url(role)), null);
  assert.equal(await cache.lookup(1, url(fx, 2)), null);
  cache.observe({
    webContentsId: 1,
    url: url('assets/battle/effect/enemy.swf'),
    method: 'GET',
    statusCode: 200,
  });
  assert.equal(calls.length, 2);
  cache.manage('pin', a.id);
  cache.update(state, snap(b));
  await idle(cache);
  assert.equal(cache.hot.has(url(role)), false);
  cache.manage('unused');
  assert.equal(cache.records.size, 2);
  cache.manage('pin', a.id);
  cache.manage('unused');
  assert.equal(cache.records.size, 1);
  const next = new AnimationCache(root, settings, () => {}, fetch);
  next.load();
  assert.equal(next.records.size, 1);
  next.clients.set(3, state);
  next.update(state, snap(b));
  await idle(next);
  assert.equal(await next.lookup(3, url(fx)), fixture.toString('base64'));
  assert.equal(calls.length, 2);
  next.manage('clear');
  assert.equal(next.used, 0);
  next.stop();
});
test('updated version never receives old data, failed update preserves disk, successful replacement is durable', async (t) => {
  const { cache, state, fetch } = setup(t);
  cache.update(state, snap(row('11014501', [role])));
  await idle(cache);
  const old = cache.records.get(role);
  cache.fetch = async () => {
    throw Error('offline');
  };
  cache.update(state, snap(row('11014501', [role], 2)));
  await idle(cache);
  assert.equal(cache.records.get(role), old);
  assert.equal(await cache.lookup(1, url(role, 2)), null);
  assert.equal(await cache.lookup(1, url(role)), null);
  assert(fs.existsSync(cache.file(old)));
  cache.fetch = async (src) => {
    const r = await fetch(src);
    const data = Buffer.from(fixture);
    data[3] = 11;
    return Object.assign(Readable.from([data]), { headers: r.headers, statusCode: 200 });
  };
  cache.update(state, snap(row('11014501', [role], 2)));
  await idle(cache);
  assert.equal(cache.records.get(role).url, url(role, 2));
  assert(!fs.existsSync(cache.file(old)));
  assert.notEqual(await cache.lookup(1, url(role, 2)), fixture.toString('base64'));
});
test('no wait on unfinished prefetch; disabling cancels; reject non-game URLs; capacity and cold reads', async (t) => {
  const { cache, state, settings, fetch } = setup(t);
  for (const u of [
    url(role) + '?bad',
    url(role).replace('qq.com', 'example.org'),
    url(role).replace('left', 'other'),
    url('../abc.swf'),
  ])
    assert.equal(parseAsset(u), null);
  let release;
  cache.fetch = (src) =>
    new Promise((resolve) => {
      release = () => resolve(fetch(src));
    });
  cache.update(state, snap(row('11014501', [role])));
  assert.equal(await cache.lookup(1, url(role)), null);
  settings.set('animationCache', false);
  cache.reset();
  release();
  await idle(cache);
  assert.equal(cache.records.size, 0);
  settings.set('animationCache', true);
  settings.set('animationPreload', false);
  settings.set('animationLimitMB', 64);
  cache.fetch = fetch;
  cache.update(state, snap(row('11014501', [role])));
  await idle(cache);
  assert.equal(cache.memory, 0);
  assert.equal(await cache.lookup(1, url(role)), fixture.toString('base64'));
  fs.writeFileSync(cache.file(cache.records.get(role)), Buffer.alloc(fixture.length));
  assert.equal(await cache.lookup(1, url(role)), null);
  assert.throws(() => settings.set('animationLimitMB', 0));
  cache.used = cache.cap;
  cache.update(state, snap(row('11014501', [fx])));
  await idle(cache);
  assert(!cache.records.has(fx));
});

test('tuning persists and effect filters, memory cap and priority affect the real queue', async (t) => {
  const { cache, state, settings, calls, root } = setup(t);
  for (const [key, value] of Object.entries({
    animationMemoryMB: 8,
    animationIntervalMS: 0,
    animationScanMS: 2000,
    animationPriority: 'effect',
  })) {
    settings.set(key, value);
    assert.equal(new Settings(path.join(root, 'settings.json')).get(key), value);
    assert.throws(() => settings.set(key, -1));
  }
  cache.memory = 8 * 1024 * 1024;
  cache.update(state, snap(row('11014501', [role, fx])));
  await idle(cache);
  assert.deepEqual(calls, [url(fx), url(role)]);
  assert.equal(cache.hot.size, 0);
  settings.set('animationEffects', false);
  cache.update(state, { ...snap(row('11014501', [role, fx])), skillReady: false });
  await idle(cache);
  assert.equal(state.wanted.has(fx), false);
  assert.equal(await cache.lookup(1, url(fx)), null);
  assert.equal(state.wanted.has(role), true);
});

test('unused cleanup waits for every authenticated roster and rechecks a preview', async (t) => {
  const { cache, state } = setup(t);
  cache.update(state, snap(row('11000001', [role])));
  await idle(cache);
  cache.update(state, snap(row('11000002', [fx])));
  await idle(cache);
  const preview = cache.manage('preview', { action: 'unused' });
  assert.equal(preview.entries, 1);
  assert.equal(preview.bytes, 0); // identical fixture bytes remain shared
  const other = {
    controller: { loginConfirmed: true },
    roster: new Map(),
    wanted: new Map(),
    seen: new Map(),
  };
  cache.clients.set(2, other);
  assert.equal(cache.list().ready, false);
  assert.throws(() => cache.manage('unused'), /所有已登录/);
  cache.update(other, snap(row('11000001', [role])));
  await idle(cache);
  assert.throws(() => cache.manage('unused', undefined, preview.token), /重新确认/);
  assert.equal(cache.records.size, 2);
  other.uncertain = true;
  assert.equal(cache.list().ready, false);
  const all = cache.manage('preview', { action: 'clear' });
  assert.equal(all.bytes, fixture.length);
  assert.equal(all.count, 1);
});
test('observed URL from an older release cannot fill a missing address', async (t) => {
  const { cache, state } = setup(t);
  cache.update(state, snap(row('11000001', [fx])));
  await idle(cache);
  cache.observe({ url: url(fx), method: 'GET', statusCode: 200, webContentsId: 1 });
  const next = row('11000001', [fx]);
  next.files[0].url = '';
  cache.update(state, { ...snap(next), version: 'new' });
  assert.equal(state.wanted.get(fx).url, undefined);
  assert.equal(state.seen.size, 0);
  cache.update(state, { ...snap(row('11000001', [fx], 2)), version: 'new' });
  cache.observe({ url: url(fx), method: 'GET', statusCode: 200, webContentsId: 1 });
  assert.equal(state.wanted.get(fx).url, url(fx, 2));
  await idle(cache);
});
test('animation mode migrates old flags atomically and validates limits', (t) => {
  const { settings, root } = setup(t);
  assert.equal(settings.all().animationMode, 'full');
  settings.set('animationMode', 'assist');
  const saved = new Settings(path.join(root, 'settings.json'));
  assert.equal(saved.get('animationMode'), 'assist');
  assert.equal(saved.get('animationCache'), false);
  assert.equal(saved.get('animationAssist'), true);
  assert.throws(() => saved.set('animationMode', 'invalid'));
  assert.throws(() => saved.set('animationRetries', 5));
  assert.throws(() => saved.set('animationHealthMS', 0));
  saved.set('animationMode', 'off');
  assert.equal(saved.get('animationAssist'), false);
});
test('lightweight health checks do not rescan the entire roster', async (t) => {
  const { cache, state, settings } = setup(t);
  settings.set('animationMode', 'assist');
  const calls = [];
  state.controller = {
    loginConfirmed: true,
    readyContexts: new Set([1]),
    contents: { id: 1, session: {} },
    battleReplays: {
      call: async (action) => {
        calls.push(action);
        return action === 'effectAssist'
          ? { ...snap(row('11000001', [])), status: 'ok' }
          : { status: 'same', health: null };
      },
    },
  };
  await cache.tick();
  await cache.tick();
  assert.deepEqual(calls, ['effectAssist', 'effectHealth']);
});

test('failed persistence leaves pins, files and cache index unchanged', async (t) => {
  const { cache, state } = setup(t);
  cache.update(state, snap(row('11000001', [role])));
  await idle(cache);
  const original = cache.records.get(role);
  cache.persist = () => {
    throw Error('disk full');
  };
  assert.throws(() => cache.manage('pin', '11000001'), /disk full/);
  assert.equal(cache.pins.size, 0);
  assert.throws(() => cache.manage('clear'), /disk full/);
  assert.equal(cache.records.get(role), original);
  assert.ok(fs.existsSync(cache.file(original)));
  assert.equal(await cache.lookup(1, url(role)), fixture.toString('base64'));
});
test('missing formation backs off, refresh reads self roster and reuses only current release', async (t) => {
  const { cache, state, settings } = setup(t);
  settings.set('animationMode', 'assist');
  let now = 100000, scans = 0, ready = false;
  t.mock.method(Date, 'now', () => now);
  cache.assist.read = async () => {};
  cache.assist.remember([1, 2].map(v => ({
    url: url(fx + v + '.swf', v), key: fx + v + '.swf', owners: [{id:'11000001'}],
    release: v === 1 ? 'release' : 'other'
  })));
  state.controller = {
    loginConfirmed: true, readyContexts: new Set([1]), contents: {id:1, session:{}},
    battleReplays: {call: async () => {
      scans++;
      return ready ? {...snap(row('11000001', [])), partial:true, source:'self', status:'ok'}
        : {status:'waiting',stage:'formation'};
    }}
  };
  for (let i=0; i<60; i++, now+=1000) await cache.tick();
  assert.equal(scans,8);
  assert.equal(cache.list().ready,false);
  ready=true;
  const info=await cache.manage('rescan');
  assert.equal(scans,9);
  assert.equal(info.assist.count,1);
  assert.equal(info.assist.ready,1);
  assert.match(info.status,/角色阵容/);
  assert.equal(state.waitCount,0);
  assert.equal(state.nextScan,now+settings.get('animationScanMS'));
});
test('reload ignores a stale roster, skips ambiguous pages and scans a replacement immediately', async (t) => {
  const {cache, state, settings} = setup(t);
  settings.set('animationMode', 'assist');
  const readyContexts = new Set([11]);
  let scans = 0;
  state.controller = {
    loginConfirmed:true, readyContexts, contents:{id:1, session:{}},
    battleReplays:{call:async (_,key) => {
      scans++;
      assert.equal(key, '');
      if (scans === 1) {
        readyContexts.delete(11);
        readyContexts.add(12);
        return {...snap(row('11000001', [])), status:'ok'};
      }
      return {status:'waiting',stage:'formation'};
    }}
  };
  await cache.tick();
  assert.equal(state.roster.size, 0);
  assert.equal(state.key, '');
  readyContexts.add(13);
  await cache.tick();
  assert.equal(scans, 1);
  readyContexts.delete(13);
  await cache.tick();
  assert.equal(scans, 2);
  assert.ok(state.retryAt);
  readyContexts.clear();
  readyContexts.add(14);
  await cache.tick();
  assert.equal(scans, 3);
});
test('assist saves verified effect bytes from the existing request and can serve them offline after restart', async t=>{
 const {cache,settings,state,root,calls}=setup(t);
 settings.set('animationMode','assist');
 const job={key:fx,url:url(fx),release:'one',owners:[{id:'11014501'}]};
 state.wanted.set(fx,job);state.release='one';
 cache.prime=async (_,u,request)=>{assert.equal(u,url(fx));request.chunks.push(fixture);return fixture.length};
 await cache.prepareEffect({},job.url,{},1);
 assert.equal(cache.saves,1);assert.equal(calls.length,0);
 assert.deepEqual(fs.readFileSync(cache.file(cache.records.get(fx))),fixture);
 const next=new AnimationCache(root,settings,()=>{});next.load();next.clients.set(1,state);
 next.prime=async()=>assert.fail('unexpected download');
 await next.prepareEffect({},job.url,{},1);
 assert.equal(await next.lookup(1,job.url),fixture.toString('base64'));
 state.release='other';assert.equal(await next.lookup(1,job.url),null);
 state.release='one';state.uncertain=true;assert.equal(await next.lookup(1,job.url),null);
 state.uncertain=false;settings.set('animationMode','off');assert.equal(await next.lookup(1,job.url),null);
 next.stop();
});
test('assist ignores stale downloads and rejects corrupt content',async t=>{
 const {cache,settings,state}=setup(t);settings.set('animationMode','assist');
 const job={key:fx,url:url(fx),release:'one',owners:[{id:'11014501'}]};
 state.wanted.set(fx,job);state.release='one';
 cache.prime=async(_,u,r)=>{r.chunks.push(Buffer.alloc(fixture.length));return fixture.length};
 await cache.prepareEffect({},job.url,{},1);
 assert.equal(cache.records.size,0);assert.equal(cache.errors,1);
 cache.prime=async(_,u,r)=>{r.chunks.push(fixture);cache.reset();return fixture.length};
 await cache.prepareEffect({},job.url,{},1);assert.equal(cache.records.size,0);
});
test('waiting for formation prepares matching local effects only, no other builds or network',async t=>{
 const {cache,settings,state,calls}=setup(t);
 cache.update(state,snap(row('11014501',[role,fx])));await idle(cache);
 const before=calls.length,item=cache.records.get(fx);
 settings.set('animationMode','assist');cache.reset();
 item.release='NarutoBeta7.26Build1';
 state.controller={loginConfirmed:true,readyContexts:new Set([8]),contents:{id:1},battleReplays:{call:async()=>({status:'waiting',stage:'formation',version:item.release})}};
 await cache.tick();await state.warming;
 assert.equal(await cache.lookup(1,url(fx)),fixture.toString('base64'));
 assert.equal(cache.earlyHits,1);assert.equal(cache.hotReads,1);
 assert.equal(await cache.lookup(1,url(role)),null);
 assert.equal(await cache.lookup(1,url(fx,2)),null);
 cache.prepareKnown(1,state,'NarutoBeta7.26Build2');
 assert.equal(await cache.lookup(1,url(fx)),null);
 cache.prepareKnown(1,state,undefined);
 assert.equal(await cache.lookup(1,url(fx)),null);
 assert.equal(calls.length,before);
});
test('two requests share a read but the navigated tab cannot consume its result',async t=>{
 const {cache,state}=setup(t);
 const item={key:fx,url:url(fx),size:fixture.length,owners:[]};
 state.wanted.set(fx,item);cache.records.set(fx,item);
 const other={...state,wanted:new Map(state.wanted),roster:new Map(),seen:new Map()};
 cache.clients.set(2,other);
 let count=0,finish;
 cache.read=()=>{count++;return new Promise(resolve=>{finish=resolve;});};
 const a=cache.lookup(1,item.url),b=cache.lookup(2,item.url);
 state.epoch=2;finish('ok');
 assert.equal(await a,null);assert.equal(await b,'ok');assert.equal(count,1);assert.equal(cache.reads.size,0);
});
