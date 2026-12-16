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

test('activity uses Flash controls without screen capture, zoom, or mouse simulation',async()=>{
  const f=fixture(()=>replies.shift());
  const map='live:42:0:0:0';
  const replies=['inside:42',map,map,'map0',map,'map0'];
  assert.match(await f.start(),/剩余攻击次数为 0/);
  assert.equal(f.calls.filter(s=>s.includes('"control",42')).length,2);
  assert.ok(!f.calls.some(s=>s.includes('"press"')));
});

test('native state blocks replays, mismatched scenes and malformed flags before any click',async()=>{
 for(const raw of ['replay','live:43:0:0:0','live:42:1:1:0','live:42:1:2:7']){
  const replies=['inside:42',raw];
  const f=fixture(()=>replies.shift());
  await assert.rejects(f.start(),/录像|活动地图/);
  assert.equal(f.calls.length,2);
  assert.ok(f.calls[1].includes('"snapshot"'));
 }
});
