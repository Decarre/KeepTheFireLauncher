'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { OnlineGifts } = require('../src/main/online-gifts');
const { defaults } = require('../src/main/settings');
function harness(reply) {
  let task = null;
  const requests = [], logs = [];
  const clock = { setTimeout(fn, delay) { task = { fn, delay }; return 1; }, clearTimeout() { task = null; } };
  const api = { async sendCommand(method, params) {
    const movie = { easyOnlineGift(action, index, token) {
      requests.push({ action, index, token });
      return JSON.stringify(reply(action, index));
    } };
    return { result: { value: vm.runInNewContext(params.expression, { document: { querySelectorAll: () => [movie] } }) } };
  } };
  const controller = new OnlineGifts(api, () => [1], text => logs.push(text), clock);
  return { controller, requests, logs, task: () => task, async step() { assert(task); task = null; await controller.tick(); } };
}
const info = (time, states = [1, 1, 1]) => ({ status: 'ok', onlineTime: time, gifts: states.map((state, i) => ({ state, seconds: [600, 1800, 3600][i] })) });
test('online gifts default off and idle controllers schedule nothing', () => {
  assert.equal(defaults.autoOnlineGifts, false);
  const h = harness(() => info(0));
  assert.equal(h.task(), null); assert.equal(h.requests.length, 0);
});
test('server time schedules bounded real-time waits, with no early claims', async () => {
  const h = harness(() => info(0)); h.controller.start();
  assert.equal(h.task().delay, 5000);
  assert.equal(h.requests.length, 0);
  h.controller.start(); assert.equal(h.task().delay, 5000);
  await h.step();
  assert.equal(h.task().delay, 600000);
  assert.deepEqual(h.requests.map(r => r.action), ['query']);
  h.controller.stop(); assert.equal(h.task(), null);
  const near = harness(() => info(3590)); near.controller.start(); await near.step();
  assert.equal(near.task().delay, 11500);
});
test('claims only unclaimed tiers in sequence then confirms completion and sleeps', async () => {
  const states = [1, 2, 1];
  const h = harness((action, index) => { if (action === 'claim') { states[index] = 2; return { status: 'ok' }; } return info(3600, states); });
  h.controller.start();
  for (let i = 0; i < 4; i++) await h.step();
  assert.deepEqual(h.requests.map(r => [r.action, r.index]), [['query', -1], ['claim', 0], ['claim', 2], ['query', -1]]);
  assert.equal(h.task(), null);
  h.controller.start(); assert.equal(h.task(), null); // Repeated login notifications don't restart a completed run.
});
test('pending replies are inspected without resending the purchase-like command; failures back off', async () => {
  let attempts = 0;
  const h = harness(() => ++attempts === 1 ? { status: 'pending' } : { status: 'error' });
  h.controller.start(); await h.step(); assert.equal(h.task().delay, 500);
  await h.step(); assert.deepEqual(h.requests.map(r => r.action), ['query', 'state']);
  assert.equal(h.task().delay, 60000);
  await h.step(); await h.step(); assert.equal(h.task().delay, 600000);
});
test('unexpected reward layout never claims and disabling cancels an in-flight reply', async () => {
  const h = harness(() => ({ ...info(3600), gifts: [] })); h.controller.start(); await h.step();
  assert.equal(h.requests.length, 1); assert.equal(h.task().delay, 60000);
  let resolve;
  const clock = { setTimeout() { return 1; }, clearTimeout() {} };
  const controller = new OnlineGifts({ sendCommand: () => new Promise(r => { resolve = r; }) }, () => [1], assert.fail, clock);
  controller.start(); const pending = controller.tick(); controller.stop();
  resolve({ result: { value: info(3600) } }); await pending;
  assert.equal(controller.active, false); assert.equal(controller.timer, null);
});
