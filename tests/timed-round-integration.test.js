'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { ActivityRounds } = require('../src/main/activity-round');

function fixture(reply) {
  const guest = new EventEmitter();
  const calls = [];
  const controller = {readyContexts: new Set([3]), api: {async sendCommand(_, {expression}) {
    calls.push(expression);
    return {result: {value: await reply()}};
  }}};
  const rounds = new ActivityRounds();
  const start = () => rounds.run({guest, controller, valid:()=>true, kind:'beast', notify:()=>{}});
  return {guest, rounds, start, calls};
}
test('closed beast event never enters or sends input', async () => {
  const {start, calls, rounds} = fixture(()=>'closed');
  assert.match(await start(), /未开启/);
  assert.equal(calls.length, 1);
  assert.equal(rounds.jobs.size, 0);
});
test('navigation cancels an outstanding check and prevents late entry', async () => {
  let resolve;
  const {guest, start, calls, rounds} = fixture(()=>new Promise(done=>{resolve=done;}));
  const pending=start();
  await assert.rejects(start(), /正在进行/);
  guest.emit('did-start-navigation');
  await assert.rejects(pending, /停止/);
  resolve('open');
  await new Promise(done=>setImmediate(done));
  assert.equal(calls.length, 1);
  assert.equal(rounds.jobs.size, 0);
  assert.equal(guest.listenerCount('destroyed'), 0);
});
