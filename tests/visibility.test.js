'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const zlib = require('zlib');
const { EventEmitter } = require('events');
const { applyVisibility, PlayerVisibility } = require('../src/main/player-visibility');
const { isEntryResource, patchEntry, injectBridge, tag, MAX_MOVIE } = require('../src/main/visibility-swf');
const { VisibilityResource } = require('../src/main/visibility-resource');
const { makeVisibilityMovie } = require('../scripts/visibility-fixture');
const { defaults } = require('../src/main/settings');

test('visibility defaults and exact resource scope', () => {
  assert.equal('hideOtherPlayers' in defaults, false); assert.equal(defaults.flashQuality, 'low');
  assert(isEntryResource('https://res.huoying.qq.com/NarutoBeta11.37Build303/entry.swf?v=410'));
  for (const url of ['https://res.huoying.qq.com.attacker.test/NarutoBeta11/entry.swf', 'https://res.huoying.qq.com/NarutoBeta11/login.swf', 'https://res.huoying.qq.com:1234/NarutoBeta11/entry.swf', 'https://game.huoying.qq.com/entry.swf']) assert.equal(isEntryResource(url), false);
});
test('unknown content is unchanged; bridge insertion preserves original timeline bytes', () => {
  const original = makeVisibilityMovie(); const copy = Buffer.from(original);
  assert.equal(patchEntry(original), null);
  const patched = injectBridge(original);
  let restored = patched;
  for (const label of ['EasyLauncher.gvg', 'EasyLauncher.bossActivity', 'EasyLauncher.visibility', 'EasyLauncher.movementInterpolation', 'EasyLauncher.fairy', 'EasyLauncher.festivalGifts', 'EasyLauncher.fragments', 'EasyLauncher.skillTooltipScroll', 'EasyLauncher.sealedNinja', 'EasyLauncher.teamDungeon', 'EasyLauncher.ninjaQuiz', 'EasyLauncher.survival', 'EasyLauncher.rankedBattle', 'EasyLauncher.arena', 'EasyLauncher.doubleArena', 'EasyLauncher.shop', 'EasyLauncher.befall', 'EasyLauncher.wanted', 'EasyLauncher.escort', 'EasyLauncher.battleReplay']) {
    const offset = restored.indexOf(Buffer.from(label + '\0'));
    assert(offset >= 10, 'Missing bridge: ' + label);
    const start = offset - 10;
    assert.equal(restored.readUInt16LE(start) >> 6, 82, label);
    const length = restored.readUInt32LE(start + 2) + 6;
    restored = Buffer.concat([restored.subarray(0, start), restored.subarray(start + length)]);
  }
  restored.writeUInt32LE(restored.length, 4);
  assert(restored.equals(original)); assert(original.equals(copy));
  assert.throws(() => injectBridge(Buffer.alloc(30)), /compression/);
  const truncated = Buffer.from(original); truncated.writeUInt32LE(MAX_MOVIE + 1, 4);
  assert.throws(() => injectBridge(truncated), /length/);
  const compressed = Buffer.concat([Buffer.from(original.subarray(0, 8)), zlib.deflateSync(original.subarray(8))]); compressed.write('CWS');
  const output = injectBridge(compressed);
  assert(zlib.inflateSync(output.subarray(8)).equals(patched.subarray(8)));
});

test('entry compatibility follows the loader contract across repacking and rejects broken movies', () => {
  const fixture = makeVisibilityMovie();
  const markers = tag(77, Buffer.from('versionCompleteHandler resource.cfg flash/core/LoginConfig.xml decryptSWF'));
  const original = Buffer.concat([fixture.subarray(0, -6), markers, fixture.subarray(-6)]);
  original.writeUInt32LE(original.length, 4);
  const patched = patchEntry(original);
  assert(patched);
  assert(patchEntry(patched).equals(patched), 'a repeated response must not register the bridge twice');
  const compressed = Buffer.concat([original.subarray(0, 8), zlib.deflateSync(original.subarray(8))]);
  compressed.write('CWS');
  const output = patchEntry(compressed);
  assert(output);
  assert(zlib.inflateSync(output.subarray(8)).equals(patched.subarray(8)));
  const changed = Buffer.from(original);
  changed.write('Resource.cfg', changed.indexOf('resource.cfg'));
  assert.equal(patchEntry(changed), null);
  assert.equal(patchEntry(original.subarray(0, -1)), null);
  const missingEnd = Buffer.from(original.subarray(0, -6));
  missingEnd.writeUInt32LE(missingEnd.length, 4);
  assert.equal(patchEntry(missingEnd), null);
});
test('frame-rate adapter reads LZMA Flash and leaves unrecognized timelines alone', () => {
  const { compressFile } = require('lzma-purejs');
  const { readSwfBody, patchCoreFrameRate } = require('../src/main/core-frame-rate-swf');
  const movie = makeVisibilityMovie();
  const body = movie.subarray(8);
  const lzma = Buffer.from(compressFile(body, undefined, 1));
  const header = Buffer.alloc(12);
  movie.copy(header, 0, 0, 8);
  header.write('ZWS');
  header.writeUInt32LE(lzma.length - 13, 8);
  const compressed = Buffer.concat([header, lzma.subarray(0, 5), lzma.subarray(13)]);
  assert.deepEqual(readSwfBody(compressed), body);
  assert.equal(patchCoreFrameRate(compressed), null);

  const malformed = Buffer.from(compressed);
  malformed.writeUInt32LE(1, 8);
  assert.equal(readSwfBody(malformed), null);
  assert.equal(patchCoreFrameRate(malformed), null);
});

function page(host = 'game.huoying.qq.com') {
  let ready = false;
  const movie = {
    easyVisibilityReady: () => 'EasyLauncher.visibility.1',
    easyVisibilityRead: () => JSON.stringify({ status: ready ? 'ready' : 'loading' }),
  };
  const context = vm.createContext({ location: { hostname: host }, window: {}, document: { querySelectorAll: () => [movie] } });
  return { movie, enter: () => { ready = true; },
    apply: () => JSON.parse(JSON.stringify(vm.runInContext('(' + applyVisibility.toString() + ')(["game.huoying.qq.com"])', context))) };
}
test('the shared bridge detects login without changing the player visibility state', () => {
  const p = page();
  assert.deepEqual(p.apply(), []);
  p.enter();
  assert.deepEqual(p.apply(), ['player-ready', 'visibility-settled']);
  const other = page('xui.ptlogin2.qq.com');
  other.enter();
  assert.deepEqual(other.apply(), []);
  p.movie.easyVisibilityReady = () => 'unknown';
  assert.deepEqual(p.apply(), []);
});
test('response interception releases requests on mismatch/error and retains certificate failure', async () => {
  for (const scenario of ['mismatch', 'error', 'certificate', 'success']) {
    const calls = [], wc = new EventEmitter(); wc.isDestroyed = () => false;
    wc.debugger = new EventEmitter();
    wc.debugger.sendCommand = async (method, args) => { calls.push({ method, args }); if (method === 'Fetch.getResponseBody') return { body: 'AA==', base64Encoded: true }; };
    const control = new VisibilityResource(wc, () => {}, { patch: () => { if (scenario === 'error') throw new Error('test'); return scenario === 'success' ? Buffer.from([42]) : null; } });
    await control.ready;
    await control.respond({ requestId: 'a', request: { url: 'https://res.huoying.qq.com/NarutoBeta11.37Build303/entry.swf' }, responseStatusCode: 200, responseErrorReason: scenario === 'certificate' ? 'CertificateError' : undefined, responseHeaders: [{ name: 'Content-Encoding', value: 'gzip' }] });
    const fulfill = calls.filter(c => c.method === 'Fetch.fulfillRequest');
    assert.equal(fulfill.length, scenario === 'success' ? 1 : 0);
    assert.equal(calls.filter(c => c.method === 'Fetch.continueRequest').length, scenario === 'success' ? 0 : 1);
    if (fulfill.length) assert(!fulfill[0].args.responseHeaders.some(h => h.name === 'Content-Encoding'));
  }
});

function destructibleContents(send) {
  const contents = new EventEmitter(), api = new EventEmitter(); let destroyed = false;
  api.isAttached = () => true; api.sendCommand = send;
  contents.isDestroyed = () => destroyed;
  Object.defineProperty(contents, 'debugger', { get() { if (destroyed) throw new TypeError('Object has been destroyed'); return api; } });
  return { contents, api, destroy() { destroyed = true; contents.emit('destroyed'); } };
}
test('mail assistance defaults on and respects the setting before loading the game resource', async () => {
  const { defaults } = require('../src/main/settings');
  const calls = [];
  const fixture = destructibleContents(async method => {
    calls.push(method);
    if (method === 'Fetch.getResponseBody') return { body: 'AA==', base64Encoded: true };
    return {};
  });
  let enabled = false;
  const control = new VisibilityResource(fixture.contents, () => {}, {
    enabled: key => key === 'mailAssist' && enabled,
    patch: () => Buffer.from([42]),
  });
  await control.ready;
  const response = {
    requestId: 'mail', request: { url: 'https://res.huoying.qq.com/NarutoBeta11.37Build303/flash/mail/MailPlugin.swf' },
    responseStatusCode: 200,
  };
  assert.equal(defaults.mailAssist, true);
  await control.respond(response);
  assert.deepEqual(calls.splice(0), ['Fetch.enable', 'Fetch.continueRequest']);
  enabled = true;
  await control.respond(response);
  assert.deepEqual(calls, ['Fetch.getResponseBody', 'Fetch.fulfillRequest']);
  fixture.destroy();
});
test('destroyed native debugger getter is never accessed during controller cleanup', async () => {
  const { contents, api, destroy } = destructibleContents(async () => ({}));
  const controller = new PlayerVisibility(contents, () => {});
  await controller.resource.ready;
  assert.equal(api.listenerCount('message'), 2);
  assert.doesNotThrow(destroy);
  assert.equal(api.listenerCount('message'), 0);
  assert.equal(controller.stopped, true); assert.equal(controller.resource.stopped, true);
  assert.doesNotThrow(() => controller.stop());
  await controller.check();
});
test('closing while a response body is pending cancels patching and further protocol commands', async () => {
  let resolveBody; const calls = [], logs = [];
  const { contents, destroy } = destructibleContents(async method => {
    calls.push(method);
    if (method === 'Fetch.getResponseBody') return new Promise(resolve => { resolveBody = resolve; });
  });
  const controller = new VisibilityResource(contents, message => logs.push(message), { patch: () => { throw new Error('Must not patch after destruction'); } });
  await controller.ready;
  const pending = controller.respond({ requestId: 'closing', request: { url: 'https://res.huoying.qq.com/NarutoBeta11/entry.swf' }, responseStatusCode: 200 });
  destroy(); resolveBody({ body: 'AA==', base64Encoded: true }); await pending;
  assert.deepEqual(calls, ['Fetch.enable', 'Fetch.getResponseBody']); assert.deepEqual(logs, []);
  assert.equal(controller.pending.size, 0);
});

test('polling waits for bridge readiness and saved login then sleeps; settings and new frame contexts restart it', async t => {
  let hud = false, evaluations = 0;
  const fixture = destructibleContents(async method => {
    if (method !== 'Runtime.evaluate') return {};
    evaluations++;
    return { result: { value: ['player-ready', ...(hud ? ['visibility-settled'] : [])] } };
  });
  const controller = new PlayerVisibility(fixture.contents, () => {}, { waitForLogin: true });
  t.after(() => fixture.destroy());
  const createContext = id => fixture.api.emit('message', {}, 'Runtime.executionContextCreated', { context: { id, auxData: { isDefault: true } } });
  createContext(1);
  await controller.check();
  assert(controller.timer);
  hud = true;
  await controller.check();
  assert(controller.timer);
  assert(controller.hasAuthenticatedPlayer());
  controller.confirmLogin();
  await controller.check();
  assert.equal(controller.timer, null);
  const before = evaluations;
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(evaluations, before);
  assert(controller.hasAuthenticatedPlayer());

  controller.updateDisplaySettings();
  assert(controller.timer);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controller.timer, null);
  fixture.contents.emit('did-start-navigation', {}, 'https://game.huoying.qq.com/main.html', false, true);
  assert(controller.timer);
  assert.equal(controller.hasAuthenticatedPlayer(), false);
  assert.equal(controller.loginConfirmed, false);
  fixture.api.emit('message', {}, 'Runtime.executionContextsCleared', {});
  createContext(2);
  await controller.check();
  assert(controller.timer);
  controller.confirmLogin();
  await controller.check();
  assert.equal(controller.timer, null);
  createContext(3);
  assert(controller.timer);
});

test('unready Flash checks slow down, stop, and resume after a game navigation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let evaluations = 0, ready = false;
  const fixture = destructibleContents(async method => {
    if (method !== 'Runtime.evaluate') return {};
    evaluations++;
    return { result: { value: ready ? ['player-ready', 'visibility-settled'] : [] } };
  });
  const controller = new PlayerVisibility(fixture.contents, () => {});
  t.after(() => fixture.destroy());
  const createContext = (id, origin) => fixture.api.emit('message', {}, 'Runtime.executionContextCreated', {
    context: { id, origin, auxData: { isDefault: true } }
  });
  const advance = async ms => {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  };

  createContext(1, 'https://game.huoying.qq.com');
  for (let i = 0; i < 5; i++) await advance(1000);
  assert.equal(evaluations, 5);
  await advance(1000);
  assert.equal(evaluations, 5);
  await advance(1000);
  assert.equal(evaluations, 6);
  for (let i = 0; i < 45; i++) await advance(5000);
  assert.equal(evaluations, 40);
  assert.equal(controller.timer, null);

  createContext(2, 'https://example.test');
  await advance(5000);
  assert.equal(evaluations, 40);
  ready = true;
  fixture.contents.emit('did-start-navigation', {}, 'https://game.huoying.qq.com/main.html', false, true);
  fixture.api.emit('message', {}, 'Runtime.executionContextsCleared', {});
  createContext(3, 'https://game.huoying.qq.com');
  await advance(1000);
  assert.equal(evaluations, 41);
  assert(controller.hasAuthenticatedPlayer());
  assert.equal(controller.timer, null);
});

test('game feature watches register once, then handle shop and battle events without idle polling', async t => {
  let enabled=true;
  const configurations=[], shop=[], replays=[];
  const fixture=destructibleContents(async (method,params)=>{
    if(method!=='Runtime.evaluate')return {};
    if(params.expression.includes('function watchGameFeatures')){
      const args = params.expression.slice(params.expression.lastIndexOf(')(') + 2, -1);
      configurations.push(JSON.parse('[' + args + ']'));
      return {result:{value:{shop:true,replay:true,fps:true}}};
    }
    return {result:{value:['player-ready','visibility-settled']}};
  });
  const controller=new PlayerVisibility(fixture.contents, ()=>{}, {
    shopEnabled:()=>enabled,replayEnabled:()=>enabled,onShopVisibility:value=>shop.push(value)
  });
  controller.battleReplays={notify:context=>replays.push(context),stop(){}};
  t.after(()=>fixture.destroy());
  fixture.api.emit('message',{},'Runtime.executionContextCreated',{context:{id:1,auxData:{isDefault:true}}});
  await controller.check();
  assert.equal(controller.timer,null);
  const signal=(contextId,payload)=>fixture.api.emit('message',{},'Runtime.bindingCalled',
    {name:'easyLauncherGameFeature',executionContextId:contextId,payload:JSON.stringify(payload)});
  signal(2,['shop',true]); signal(1,['shop',true]); signal(1,['replay',7]); signal(1,['shop',false]);
  assert.deepEqual(shop,[true,false]);
  assert.deepEqual(replays,[1]);
  await controller.check();
  assert.deepEqual(configurations, [[true, true, null]]);
  controller.setFpsVisible(true);
  await new Promise(setImmediate);
  assert.deepEqual(configurations.at(-1), [null, null, true]);
  controller.setFpsVisible(false);
  await new Promise(setImmediate);
  assert.deepEqual(configurations.at(-1), [null, null, false]);
  enabled=false;
  controller.updateFeatureWatches();
  await new Promise(setImmediate);
  assert.deepEqual(configurations, [[true, true, null], [null, null, true], [null, null, false], [false, false, null]]);
  assert.equal(controller.timer,null);
});

test('potion logging wakes a settled game, waits for the bag listener, and stops checking after it attaches', async t => {
  let enabled = false;
  let bagReady = false;
  const logs = [];
  const fixture = destructibleContents(async method => {
    if (method !== 'Runtime.evaluate') return {};
    const value = ['player-ready', 'visibility-settled'];
    if (bagReady) value.push('potion-ready', 'potion-listening');
    return { result: { value } };
  });
  const controller = new PlayerVisibility(fixture.contents, line => logs.push(line), {
    potionLoggingEnabled: () => enabled
  });
  t.after(() => fixture.destroy());
  fixture.api.emit('message', {}, 'Runtime.executionContextCreated', {
    context: { id: 1, origin: 'https://game.huoying.qq.com', auxData: { isDefault: true } }
  });
  await controller.check();
  assert.equal(controller.timer, null);
  enabled = true;
  controller.startPotionLogging();
  await new Promise(resolve => setImmediate(resolve));
  assert(controller.timer);
  assert(controller.potionContexts.has(1));
  bagReady = true;
  await controller.check();
  assert.equal(controller.timer, null);
  assert(logs.some(line => line.includes('背包监听已就绪')));
});

test('enabled potion logging waits for confirmed login before touching the bag bridge', async t => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const calls = [];
  const checks = [];
  const fixture = destructibleContents(async (method, params) => {
    calls.push({ method, params });
    if (method !== 'Runtime.evaluate' || !params.expression.includes('function applyVisibility')) return {};
    const args = params.expression.slice(params.expression.lastIndexOf(')(') + 2, -1);
    const [, listening, , , , , hud] = JSON.parse('[' + args + ']');
    checks.push({ listening, hud });
    return { result: { value: ['player-ready', 'visibility-settled', ...(listening ? ['potion-ready'] : [])] } };
  });
  const controller = new PlayerVisibility(fixture.contents, () => {}, {
    potionLoggingEnabled: () => true,
    waitForLogin: true
  });
  t.after(() => fixture.destroy());
  fixture.api.emit('message', {}, 'Runtime.executionContextCreated', {
    context: { id: 1, origin: 'https://game.huoying.qq.com', auxData: { isDefault: true } }
  });
  await controller.check();
  assert(controller.hasAuthenticatedPlayer());
  assert(!calls.some(call => call.method === 'Runtime.addBinding'));
  assert.deepEqual(checks.at(-1), { listening: false, hud: false });
  controller.confirmLogin();
  await controller.check();
  assert(calls.some(call => call.method === 'Runtime.addBinding'));
  assert.deepEqual(checks.at(-1), { listening: true, hud: false });
  assert(controller.timer);
  now += 4999;
  await controller.check();
  assert.deepEqual(checks.at(-1), { listening: true, hud: false });
  now += 1;
  await controller.check();
  assert.deepEqual(checks.at(-1), { listening: true, hud: true });
  assert.equal(controller.timer, null);
});

test('merchant receipts are independent of bag logging and use one log per character', async t => {
  const fs = require('fs').promises;
  const path = require('path');
  const os = require('os');
  const { createMerchantPurchaseLog } = require('../src/main/merchant-purchase-log');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'easy-merchant-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const writes = [];
  const writer = createMerchantPurchaseLog(root, assert.fail);
  const page = { window: {}, location: { href: 'https://game.huoying.qq.com/main.html?sServerID=884' } };
  page.window.easyLauncherMerchantPurchase = payload => notify(2, payload);
  let enabled = false;
  const fixture = destructibleContents(async (method, params) => {
    if (method === 'Runtime.evaluate' && params.expression.includes('window.easyReportMerchantPurchase')) {
      vm.runInNewContext(params.expression, page);
    }
    return {};
  });
  new PlayerVisibility(fixture.contents, assert.fail, {
    merchantPurchasesEnabled: () => enabled,
    onMerchantPurchase: payload => writes.push(writer(payload)),
    onPotionGain: assert.fail,
    potionLoggingEnabled: () => false
  });
  t.after(() => fixture.destroy());
  const context = (id, origin) => fixture.api.emit('message', {}, 'Runtime.executionContextCreated', {
    context: { id, origin, auxData: { isDefault: true } }
  });
  function notify(executionContextId, payload) {
    fixture.api.emit('message', {}, 'Runtime.bindingCalled', {
      executionContextId, payload, name: 'easyLauncherMerchantPurchase'
    });
  }

  context(1, 'https://game.huoying.qq.com');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.window.easyReportMerchantPurchase, undefined);
  enabled = true;
  context(3, 'https://huoying.qq.com');
  context(2, 'https://game.huoying.qq.com');
  await new Promise(resolve => setImmediate(resolve));
  const receipt = { qq: '12345678', store: 'black-market', itemId: 10200008, count: 2, coupons: 30 };
  const beijingTime = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
  const start = beijingTime();
  notify(1, '{}');
  notify(3, '{}');
  page.window.easyReportMerchantPurchase(receipt);
  page.window.easyReportMerchantPurchase({ ...receipt, store: 'traveling-merchant', itemId: 10200010, count: 3, coupons: 24 });
  page.location.href = 'https://game.huoying.qq.com/main.html?sServerID=883';
  page.window.easyReportMerchantPurchase(receipt);
  const end = beijingTime();
  enabled = false;
  page.window.easyReportMerchantPurchase(receipt);
  assert.equal(writes.length, 3);
  await Promise.all(writes);
  const directory = path.join(root, '黑市行脚自动购买记录');
  assert.deepEqual(await fs.readdir(root), ['黑市行脚自动购买记录']);
  assert.deepEqual((await fs.readdir(directory)).sort(), ['12345678-883区.log', '12345678-884区.log']);
  const rows = (await fs.readFile(path.join(directory, '12345678-884区.log'), 'utf8')).trimEnd().split('\n');
  assert(rows.every(row => row.slice(0, 19) >= start && row.slice(0, 19) <= end));
  assert.deepEqual(rows.map(row => row.split('\t').slice(1)), [
    ['黑市', '30 点券', '体力药水（大） ×2'], ['行脚商人', '24 点券', '体力药水（小） ×3']
  ]);
});

test('merchant choices persist by character and restore once after three seconds', async t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { merchantPotionPreferences } = require('../src/main/merchant-potion-preferences');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'easy-merchant-preferences-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const file = path.join(dir, 'merchant-potions.json');
  const selections = merchantPotionPreferences(file);
  const calls = [];
  const page = {
    window: {}, URL,
    location: { href: 'https://game.huoying.qq.com/main.html?sServerID=884' },
    document: { querySelectorAll: () => [ { easyMerchantPotions: qq => { calls.push(qq); return true; } } ] }
  };
  const fixture = destructibleContents(async (method, params) => {
    if (method !== 'Runtime.evaluate') return {};
    if (params.expression.includes('window.easyReportMerchantPurchase') || params.expression.includes('movie.easyMerchantPotions')) {
      return { result: { value: vm.runInNewContext(params.expression, page) } };
    }
    return { result: { value: ['player-ready', 'visibility-settled'] } };
  });
  const controller = new PlayerVisibility(fixture.contents, assert.fail, { merchantPurchasesEnabled: () => true });
  t.after(() => fixture.destroy());
  let contextId = 0;
  page.window.easyLauncherMerchantPreference = payload => fixture.api.emit('message', {}, 'Runtime.bindingCalled', {
    name: 'easyLauncherMerchantPreference', executionContextId: contextId, payload
  });
  async function newPage() {
    fixture.api.emit('message', {}, 'Runtime.executionContextsCleared', {});
    fixture.api.emit('message', {}, 'Runtime.executionContextCreated', {
      context: { id: ++contextId, origin: 'https://game.huoying.qq.com', auxData: { isDefault: true } }
    });
    await new Promise(resolve => setImmediate(resolve));
    await controller.check();
  }
  function authenticated() {
    controller.bindMerchantPreference('12345678', '884', selections.get('12345678:884'),
      enabled => selections.set('12345678:884', enabled));
  }

  await newPage();
  authenticated();
  page.window.easyReportMerchantPreference(true, '12345678');
  assert(merchantPotionPreferences(file).get('12345678:884'));
  assert.equal(selections.get('12345678:883'), false);
  assert.equal(selections.get('87654321:884'), false);

  await newPage();
  authenticated();
  t.mock.timers.tick(2999);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['12345678']);
  t.mock.timers.tick(30000);
  assert.equal(calls.length, 1);

  await newPage();
  authenticated();
  page.window.easyReportMerchantPreference(false, '87654321');
  assert(selections.get('12345678:884'));
  page.window.easyReportMerchantPreference(false, '12345678');
  t.mock.timers.tick(3000);
  assert.equal(calls.length, 1);
  assert.equal(merchantPotionPreferences(file).get('12345678:884'), false);
});
