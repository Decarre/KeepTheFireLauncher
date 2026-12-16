'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { FairyActivity, activityWindow, decide } = require('../src/main/fairy-activity');
const { defaults } = require('../src/main/settings');
const date = text => Date.parse(text + '+08:00');
const ready = (changes = {}) => ({ phase: 1, player: 0, camp: 0, auto: false, now: 1000, open: 1600,
  enterEnd: 3000, signupPresent: false, reconnectTimes: 0, reconnectTooLate: false, entered: false, busy: false, ...changes });
function harness(time, reply) {
  let now = date(time), task = null;
  const calls = [], logs = [];
  const clock = { now: () => now, setTimeout(fn, delay) { task = { fn, delay }; return 1; }, clearTimeout() { task = null; } };
  const api = { async sendCommand(method, params) {
    const movie = { easyFairyActivity(kind, action, token) { calls.push({ kind, action, token }); return JSON.stringify(reply(kind, action)); } };
    return { result: { value: vm.runInNewContext(params.expression, { document: { querySelectorAll: () => [movie] } }) } };
  } };
  const controller = new FairyActivity(api, () => [1], line => logs.push(line), clock);
  return { controller, calls, logs, task: () => task, now: text => { now = date(text); }, async step() { assert(task); task = null; await controller.tick(); } };
}
test('fairy automation defaults off and Beijing schedule has exact Tuesday/Sunday/Saturday boundaries', () => {
  assert.equal(defaults.autoFairyActivity, false);
  for (const [day, time, kind] of [['2026-11-22', '19:30', 'battlefield'], ['2026-11-24', '19:30', 'battlefield'], ['2026-11-21', '15:30', 'arena']]) {
    const start = date(day + 'T' + time + ':00');
    const w = activityWindow(start);
    assert.equal(w.kind, kind); assert.equal(w.active, true);
    assert.equal(w.signupEnd, start + 600000); assert.equal(w.end, start + 2100000);
    assert.equal(activityWindow(start - 1).active, false);
    assert.notEqual(activityWindow(w.end).key, w.key);
  }
});
test('outside the activity window no frame queries or repeated polling run', async () => {
  const h = harness('2026-11-21T14:00:00', assert.fail);
  assert.equal(h.task(), null);
  h.controller.start(); assert.equal(h.task().delay, 5000);
  await h.step(); assert.equal(h.calls.length, 0); assert.equal(h.task().delay, 5401500);
  h.controller.stop(); assert.equal(h.task(), null);
});
test('signup and opening eligibility reject late registration, eliminations and expired entry', () => {
  const w = activityWindow(date('2026-11-21T15:30:00'));
  assert.equal(decide(w, ready(), w.start), 'signup');
  assert.equal(decide(w, ready(), w.signupEnd), 'done');
  assert.equal(decide(w, ready({ player: 1 }), w.start), 'auto');
  assert.equal(decide(w, ready({ player: 1, auto: true }), w.start), 'wait');
  assert.equal(decide(w, ready({ phase: 2, player: 0 }), w.signupEnd), 'done');
  assert.equal(decide(w, ready({ phase: 2, player: 1 }), w.signupEnd), 'enter');
  for (const change of [{ player: 2 }, { camp: 1 }, { camp: 2 }, { reconnectTimes: 1 }, { reconnectTooLate: true }, { phase: 3 }]) {
    assert.equal(decide(w, ready(change), w.start), 'done');
  }
  for (const change of [{ signupPresent: true }, { enterEnd: 1000 }]) {
    assert.equal(decide(w, ready({ phase: 2, player: 1, ...change }), w.signupEnd), 'done');
  }
  assert.equal(decide(w, ready({ phase: 2, player: 1, busy: true }), w.signupEnd), 'wait');
});
test('registration is confirmed by requery and auto-enter is never toggled twice', async () => {
  let player = 0, auto = false;
  const h = harness('2026-11-24T19:31:00', (_kind, action) => {
    if (action === 'signup') { player = 1; return { status: 'ok' }; }
    if (action === 'auto') { auto = true; return { status: 'ok' }; }
    return { status: 'ok', state: ready({ player, auto }) };
  });
  h.controller.start();
  for (let i = 0; i < 5; i++) await h.step();
  assert.deepEqual(h.calls.map(c => c.action), ['query', 'signup', 'query', 'auto', 'query']);
  assert.equal(h.task().delay, 60000);
});
test('queued sign-up is discarded exactly at cutoff and manual registration is still usable', async () => {
  let player = 0;
  const h = harness('2026-11-21T15:39:59', () => ({ status: 'ok', state: ready({ player }) }));
  h.controller.start(); await h.step(); assert.equal(h.controller.nextAction, 'signup');
  h.now('2026-11-21T15:40:00'); await h.step();
  assert.deepEqual(h.calls.map(c => c.action), ['query', 'query']);
  assert(h.logs.some(line => line.includes('不允许参加')));
  // A separate already-registered role entering after cutoff is eligible.
  player = 1;
  const registered = harness('2026-11-21T15:40:05', () => ({ status: 'ok', state: ready({ phase: 2, player: 1 }) }));
  registered.controller.start(); await registered.step(); assert.equal(registered.controller.nextAction, 'enter');
});
test('entry request is not mistaken for arrival, then actual scene arrival stops this event', async () => {
  let entered = false;
  const h = harness('2026-11-22T19:40:05', (_kind, action) => {
    if (action === 'enter') { entered = true; return { status: 'ok' }; }
    return entered ? { status: 'entered' } : { status: 'ok', state: ready({ phase: 2, player: 1 }) };
  });
  h.controller.start(); await h.step(); await h.step();
  assert.equal(h.task().delay, 10000); assert.equal(h.controller.completed.size, 0);
  await h.step(); assert.equal(h.controller.completed.size, 1);
  const count = h.calls.length; await h.step(); assert.equal(h.calls.length, count);
  assert(h.task().delay > 86400000);
});
test('pending operations only read replies; disabling cancels future operations and activity end stops actions', async () => {
  const h = harness('2026-11-21T15:31:00', () => ({ status: 'pending' }));
  h.controller.start(); await h.step(); await h.step();
  assert.deepEqual(h.calls.map(c => c.action), ['query', 'state']);
  h.now('2026-11-21T16:05:00'); await h.step(); assert.equal(h.calls.length, 2);
  h.controller.stop(); assert.equal(h.task(), null);
});
test('unknown server data fails closed and errors back off within the event', async () => {
  const h = harness('2026-11-21T15:31:00', () => ({ status: 'ok', state: {} }));
  h.controller.start(); await h.step(); assert.equal(h.task().delay, 15000);
  await h.step(); await h.step(); assert.equal(h.task().delay, 60000);
  assert(h.calls.every(c => c.action === 'query'));
});

test('registration stays on the verified frame and expires after a stall',async()=>{
 const h=harness('2026-11-24T19:31:00',()=>({status:'ok',state:ready()}));
 h.controller.start();
 await h.step();
 h.controller.contexts=()=>[2];
 await h.step();
 h.now('2026-11-24T19:31:08');
 await h.step();
 h.controller.contexts=()=>[2,3];
 await h.step();
 assert.deepEqual(h.calls.map(c=>c.action),['query','query','query']);
});
test('concurrent fairy wakeups submit at most one native call',async()=>{
 const h=harness('2026-11-24T19:31:00',()=>({status:'pending'}));
 h.controller.start();
 await Promise.all([h.controller.tick(),h.controller.tick()]);
 assert.equal(h.calls.length,1);
});
