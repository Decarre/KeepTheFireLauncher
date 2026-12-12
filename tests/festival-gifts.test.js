'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { FestivalGifts } = require('../src/main/festival-gifts');
const { defaults } = require('../src/main/settings');

function fixture(responses) {
  const actions = [];
  const movie = { easyFestivalGift(action) {
    actions.push(action);
    return JSON.stringify(responses[action]?.shift() || { status: 'error' });
  } };
  const timers = new Map();
  let sequence = 0;
  const clock = {
    setTimeout(callback, delay) { timers.set(++sequence, { callback, delay }); return sequence; },
    clearTimeout(id) { timers.delete(id); }
  };
  const api = { async sendCommand(_method, { expression }) {
    const document = { querySelectorAll: () => [movie] };
    return { result: { value: vm.runInNewContext(expression, { document }) } };
  } };
  const messages = [];
  const service = new FestivalGifts(api, () => [1], message => messages.push(message), clock);
  async function fire(expectedDelay) {
    assert.equal(timers.size, 1);
    const [[id, timer]] = timers;
    assert.equal(timer.delay, expectedDelay);
    timers.delete(id);
    await timer.callback();
  }
  return { service, fire, timers, actions, messages };
}

test('festival gifts are enabled by default and query once five seconds after login', async () => {
  assert.equal(defaults.autoFestivalGifts, true);
  const f = fixture({ query: [{ status: 'ok', count: 0 }] });
  f.service.start();
  f.service.start();
  assert.deepEqual(f.actions, []);
  await f.fire(5000);
  assert.deepEqual(f.actions, ['query', 'cancel']);
  assert.equal(f.timers.size, 0);
  assert.match(f.messages[0], /没有可领取/);
});

test('festival gifts claim only from the original query and stop after the last result', async () => {
  const f = fixture({
    query: [{ status: 'pending' }],
    state: [{ status: 'ok', count: 2 }, { status: 'ok' }],
    claim: [{ status: 'pending' }, { status: 'denied' }]
  });
  f.service.start();
  await f.fire(5000);
  await f.fire(500);
  await f.fire(0);
  await f.fire(500);
  await f.fire(0);
  assert.deepEqual(f.actions, ['query', 'state', 'claim', 'state', 'claim', 'cancel']);
  assert.equal(f.timers.size, 0);
  assert.match(f.messages[0], /已领取 1 份/);
});

test('leaving before the check clears the timer and stopping mid-query prevents claims', async () => {
  const f = fixture({ query: [{ status: 'pending' }] });
  f.service.start();
  f.service.stop();
  assert.deepEqual(f.actions, []);
  assert.equal(f.timers.size, 0);
  f.service.start();
  await f.fire(5000);
  f.service.stop();
  assert.deepEqual(f.actions, ['query', 'cancel']);
  assert.equal(f.timers.size, 0);
});
