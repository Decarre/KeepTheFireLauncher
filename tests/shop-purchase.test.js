'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { ShopPlans, ShopPurchase } = require('../src/main/shop-purchase');

test('shop selections are saved per role and only catalog items and valid quantities are stored', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-shop-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'shop-plans.json');
  const store = new ShopPlans(file);
  const plan = { 'day-refine': null, 'sign-refine': 3, 'mystery-protect': 2 };
  store.write('123456:884', plan);
  assert.deepEqual(store.read('123456:883'), {});
  for (const invalid of [{ password: 'pass' }, { 'moon-potion': 0 }, { 'moon-potion': 2.5 }])
    assert.throws(() => store.write('123456:884', invalid), /购买数量/);
  assert.deepEqual(new ShopPlans(file).read('123456:884'), plan);
});

test('a paused purchase stays pinned to the starting role and game context until it completes', async () => {
  const calls = [];
  const movie = {
    easyShop(action, plan, token) {
      calls.push({ action, plan, token });
      return JSON.stringify({ status: action === 'start' ? 'password' : action === 'resume' ? 'done' : 'running' });
    },
  };
  const controller = {
    readyContexts: new Set([1, 2]),
    api: { async sendCommand(_method, { contextId, expression }) {
      const document = { querySelectorAll: () => contextId === 2 ? [movie] : [] };
      return { result: { value: vm.runInNewContext(expression, { document }) } };
    } },
  };
  const shop = new ShopPurchase(controller);
  assert.equal((await shop.call('start', '{"day-refine":null}', 'a')).status, 'password');
  assert.equal((await shop.call('resume', '', 'b')).status, 'idle');
  await assert.rejects(shop.call('start', '{}', 'a'), /已有一批/);
  assert.equal((await shop.call('resume', '', 'a')).status, 'done');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].token, calls[1].token);
  assert.equal((await shop.call('state', '', 'a')).status, 'idle');
});

test('disabling purchases while looking for the shop prevents a delayed start', async () => {
  let resolveFirstContext;
  const firstContext = new Promise(resolve => { resolveFirstContext = resolve; });
  const attempts = [];
  const shop = new ShopPurchase({
    readyContexts: new Set([1, 2]),
    api: { async sendCommand(_method, { contextId, expression }) {
      if (contextId === 1) return firstContext;
      const movie = { easyShop(action) {
        attempts.push(action);
        return JSON.stringify({ status: 'idle' });
      } };
      const document = { querySelectorAll: () => [movie] };
      return { result: { value: vm.runInNewContext(expression, { document }) } };
    } },
  });
  const starting = shop.call('start', '{"mystery-protect":1}', 'a');
  const stopping = shop.stop();
  resolveFirstContext({ result: { value: { status: 'unsupported' } } });
  assert.equal((await starting).status, 'idle');
  await stopping;
  assert.deepEqual(attempts, ['cancel']);
  assert.equal((await shop.call('state', '', 'a')).status, 'idle');
});
