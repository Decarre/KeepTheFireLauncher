'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const catalog = require('../src/shared/daily-tasks');
const { WeekendPursuit, CLOSED, COMPLETED, ALREADY_HOME } = require('../src/main/weekend-pursuit');

function fixture() {
  const calls = [];
  const service = new WeekendPursuit(null, () => [], () => {}, {
    now: () => 0, setTimeout: () => 1, clearTimeout: () => {}
  });
  const state = { status: 'ok', activity: 'open', command: 'ok', level: 65, tasks: [],
    remaining: 3, village: false, walkable: true };
  service.call = async action => {
    if (action === 'state') return state;
    calls.push(action);
    return { status: 'ok' };
  };
  return { service, state, calls };
}

test('a closed weekend event skips without switching formation or accepting a task', async () => {
  const { service, state, calls } = fixture();
  state.activity = 'closed';
  await service.start(catalog.normalize('weekend-pursuit', { formation: 2 }));
  await service.tick();
  assert.equal(service.state().summary, CLOSED);
  assert.deepEqual(calls, ['start', 'stop']);
});

test('weekend pursuit uses the selected formation, confirms all rewards and returns home', async () => {
  const { service, state, calls } = fixture();
  await service.start({ formation: 2 });
  for (let id = 1; id <= 3; id++) {
    const task = { id, state: 'available', cost: 0, level: 30 };
    state.tasks = [task];
    if (id === 1) await service.tick();
    await service.tick();
    assert.equal(calls.at(-1), 'receive');
    task.state = 'active';
    await service.tick();
    assert.equal(calls.at(-1), 'navigate');
    state.targetStatus = 'waiting';
    const routed = calls.length;
    await service.tick();
    assert.equal(calls.length, routed);
    state.targetStatus = 'approach';
    await service.tick();
    assert.equal(calls.length, routed + 1);
    assert.equal(calls.at(-1), 'navigate');
    state.targetStatus = '';
    task.state = 'reward';
    state.remaining--;
    await service.tick();
    assert.equal(calls.at(-1), 'reward');
    await service.tick();
    assert.equal(service.completed, id - 1);
    state.tasks = [];
    await service.tick();
    assert.equal(calls.at(-1), 'refresh');
  }
  await service.tick();
  assert.equal(calls.at(-1), 'home');
  Object.assign(state, { village: true, scene: 2015002 });
  await service.tick();
  assert.equal(service.state().summary, COMPLETED);
  assert.equal(service.completed, 3);
  const perTask = ['receive', 'navigate', 'navigate', 'reward', 'refresh'];
  assert.deepEqual(calls, ['start', 'formation', ...perTask, ...perTask, ...perTask, 'home', 'stop']);
});

test('an exhausted pursuit already in Konoha South waits for movement to settle without requesting home', async () => {
  const { service, state, calls } = fixture();
  Object.assign(state, { village: true, scene: 2015002, remaining: 0, moving: true });
  await service.start({ formation: 4 });
  await service.tick();
  assert(service.active);
  assert.deepEqual(calls, ['start']);
  state.moving = false;
  await service.tick();
  assert.equal(service.state().summary, ALREADY_HOME);
  assert.deepEqual(calls, ['start', 'stop']);
});

test('pursuit checks the map, walks to the known position and confirms the live target before engaging', async () => {
  const { service, state, calls } = fixture();
  state.tasks = [{ id: 39027, state: 'active' }];
  await service.start({ formation: 0 });
  await service.tick();
  state.targetStatus = 'on-map';
  state.moving = true; // Another scene ID can remain set after the local map is ready.
  await service.tick();
  assert.equal(calls.at(-1), 'searchPractice');
  state.targetStatus = 'location';
  await service.tick();
  assert.equal(calls.at(-1), 'walkPractice');
  state.command = 'pending';
  const count = calls.length;
  await service.tick();
  assert.equal(calls.length, count);
  state.command = 'ok';
  await service.tick();
  assert.equal(calls.at(-1), 'searchPractice');
  await service.tick();
  assert.equal(calls.filter(action => action === 'searchPractice').length, 2);
  state.targetStatus = 'approach';
  await service.tick();
  assert.equal(calls.at(-1), 'navigate');
});

test('an arrived pursuit uses known map coordinates even if an unrelated reward box is still marked open', async () => {
  const { service, state, calls } = fixture();
  state.tasks = [{ id: 39027, state: 'active' }];
  await service.start({ formation: 0 });
  await service.tick();
  Object.assign(state, { targetStatus: 'location', walkable: false, uiBusy: true });
  await service.tick();
  assert.equal(service.state().summary, '已到目标地图，正在等待角色可移动');
  state.walkable = true;
  await service.tick();
  assert.deepEqual(calls, ['start', 'navigate', 'walkPractice']);
});

test('rooftop Naruto is contacted after reaching the roof and pursuit continues if another attempt remains', async () => {
  const { service, state, calls } = fixture();
  const task = { id: 35199, state: 'active' };
  state.tasks = [task];
  await service.start({ formation: 0 });
  await service.tick();
  assert.deepEqual(calls, ['start', 'navigate']);

  Object.assign(state, { targetStatus: 'ready', command: 'pending', walkable: true });
  await service.tick();
  Object.assign(state, { targetStatus: 'roof-ready', walkable: false });
  await service.tick();
  assert.deepEqual(calls, ['start', 'navigate']);

  state.walkable = true;
  await service.tick();
  assert.equal(calls.at(-1), 'contactPracticeRoof');
  assert.match(service.state().summary, /已到楼顶/);
  Object.assign(state, { busy: true, engaged: true, targetStatus: '', command: 'ok' });
  await service.tick();
  assert.equal(calls.filter(action => action === 'contactPracticeRoof').length, 1);
  state.busy = false;
  task.state = 'reward';
  await service.tick();
  assert.equal(calls.at(-1), 'reward');
  const nextTarget = { id: 39027, state: 'available', cost: 0, level: 30 };
  Object.assign(state, { village: true, scene: 2015001, tasks: [nextTarget], remaining: 1 });
  await service.tick();
  assert.equal(calls.at(-1), 'refresh');
  await service.tick();
  assert.equal(calls.at(-1), 'receive');
  nextTarget.state = 'active';
  await service.tick();
  assert.equal(service.taskId, nextTarget.id);
  assert.equal(calls.at(-1), 'navigate');
  assert(!calls.includes('home'));
});

test('the last reward on Naruto’s rooftop returns home even though the current map is already in Konoha', async () => {
  const { service, state, calls } = fixture();
  Object.assign(state, { village: true, scene: 2015001, tasks: [{ id: 35199, state: 'reward' }], remaining: 1 });
  await service.start({ formation: 0 });
  await service.tick();
  assert.equal(calls.at(-1), 'reward');
  Object.assign(state, { tasks: [], remaining: 0 });
  await service.tick();
  await service.tick();
  assert.deepEqual(calls, ['start', 'reward', 'refresh', 'home']);
  state.command = 'pending';
  await service.tick();
  assert(service.active);
  Object.assign(state, { command: 'ok', moving: false });
  await service.tick();
  assert(service.active);
  Object.assign(state, { command: 'pending', scene: 2015002, moving: true });
  await service.tick();
  assert(service.active);
  state.moving = false;
  await service.tick();
  assert.equal(service.state().summary, COMPLETED);
  assert.equal(calls.at(-1), 'stop');
});
