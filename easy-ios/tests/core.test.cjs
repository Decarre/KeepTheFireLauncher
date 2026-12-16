'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-ios-core-'));
try {
  const output = path.join(temp, 'core.js');
  execFileSync(process.execPath, [path.join(__dirname, '../build-core.cjs'), output]);
  const context = vm.createContext({ crypto: webcrypto, Date, setTimeout, clearTimeout, URL });
  vm.runInContext(fs.readFileSync(output, 'utf8'), context);
  globalThis.createCore = context.EasyMobileCore.createCore;
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

function storage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('uses Easy account identity, groups and the actual default launch algorithm', () => {
  const store = storage();
  const core = createCore(store, qq => qq === '12345678');
  const first = core.accounts.save({ qq: '12345678', zoneId: '31', windowName: '日常' });
  const second = core.accounts.save({ qq: '12345678', zoneId: '32', windowName: '竞技' });
  const pending = core.accounts.save({ qq: '87654321', zoneId: '32' });
  assert.throws(() => core.accounts.save({ qq: '12345678', zoneId: '31' }), /已存在/);
  core.accounts.updateGroup('create', { name: '测试组' });
  const group = core.accounts.groups[1].id;
  core.accounts.updateGroup('move', { groupId: group, accountId: second.id });
  core.accounts.updateGroup('move', { groupId: group, accountId: pending.id });
  core.setDefaultTarget('group:' + group);
  assert.deepEqual([...core.startupAccountIds()], [second.id]);
  core.setDefaultTarget('account:' + first.id);
  assert.deepEqual([...core.startupAccountIds()], [first.id]);
  const reloaded = createCore(store);
  assert.equal(reloaded.defaultTarget(), 'account:' + first.id);
  assert.deepEqual([...reloaded.startupAccountIds()], []);
  reloaded.accounts.remove(first.id);
  assert.equal(reloaded.defaultTarget(), '');
});

test('retains the Easy 羁绊 options and isolates daily plans by QQ and zone', async () => {
  const store = storage();
  const core = createCore(store);
  const first = core.accounts.save({ qq: '12345678', zoneId: '31' });
  const second = core.accounts.save({ qq: '12345678', zoneId: '32' });
  const third = core.accounts.save({ qq: '87654321', zoneId: '31' });
  let plan = await core.editPlan(first.id);
  plan = core.savePlan([{ type: 'double-arena', enabled: true, options: { teamMode: 'premade' } }], false, plan.configurationId);
  assert.equal(plan.items[0].options.teamMode, 'premade');
  assert.equal(plan.items[0].options.rewardGoal, 'wins');
  assert.equal((await core.editPlan(second.id)).items.length, 0);
  assert.equal((await core.editPlan(third.id)).items.length, 0);
  const restored = await createCore(store).editPlan(first.id);
  assert.equal(restored.items[0].options.teamMode, 'premade');
  assert.throws(() => core.savePlan([{ type: 'double-arena', enabled: true, options: { teamMode: 'invalid' } }]), /无效/);
});
