'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { NinjaPins, NinjaPinsBridge } = require('../src/main/ninja-pins');
const { patchNinjaPins } = require('../src/main/ninja-pins-swf');
const { Settings } = require('../src/main/settings');

function storeFor(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ninja-pins-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return new NinjaPins(path.join(dir, 'ninja-pins.json'));
}

test('ninja pin order persists separately for every role and formation', (t) => {
  const store = storeFor(t);
  store.set('12345678:88', 0, 42, true);
  store.set('12345678:88', 0, 21, true);
  store.set('12345678:88', 1, 21, true);
  store.set('12345678:89', 0, 16, true);
  store.set('12345678:88', 0, 42, true);
  store.set('12345678:88', 9, 11, true);
  let reopened = new NinjaPins(store.file);
  assert.deepEqual(reopened.read('12345678:88'), { 0: [42, 21], 1: [21] });
  assert.deepEqual(reopened.read('12345678:89'), { 0: [16] });
  reopened.set('12345678:88', 0, 42, false);
  reopened.set('12345678:88', 1, 21, false);
  assert.deepEqual(new NinjaPins(store.file).read('12345678:88'), { 0: [21] });
});

test('turning pinning off persists independently and retains the stored formation lists', (t) => {
  const store = storeFor(t);
  const settingsFile = path.join(path.dirname(store.file), 'settings.json');
  const settings = new Settings(settingsFile);
  assert.equal(settings.get('ninjaPins'), true);
  store.set('12345678:88', 0, 42, true);
  settings.set('ninjaPins', false);
  const reopened = new Settings(settingsFile);
  assert.equal(reopened.get('ninjaPins'), false);
  assert.equal(reopened.get('assistLevels'), true);
  reopened.set('ninjaPins', true);
  assert.equal(new Settings(settingsFile).get('ninjaPins'), true);
  assert.deepEqual(new NinjaPins(store.file).read('12345678:88'), { 0: [42] });
});

test('pin messages are bound to the authenticated game frame', async (t) => {
  const store = storeFor(t);
  const frames = new Map(
    [1, 2].map((id) => [
      id,
      vm.createContext({
        window: {},
        URL,
        location: { href: 'https://game.huoying.qq.com/main.html?sServerID=' + (id === 1 ? 88 : 89) },
      }),
    ])
  );
  const api = {
    async sendCommand(method, options) {
      const frame = frames.get(options.contextId || options.executionContextId);
      if (method === 'Runtime.addBinding') {
        frame.window[options.name] = (payload) =>
          bridge.onMessage('Runtime.bindingCalled', {
            name: options.name,
            executionContextId: options.executionContextId,
            payload,
          });
        return {};
      }
      return { result: { value: vm.runInContext(options.expression, frame) } };
    },
  };
  const bridge = new NinjaPinsBridge(api, () => {});
  await bridge.bind(store, '12345678', '88', frames.keys());
  assert.equal(frames.get(2).window.easySetNinjaPin, undefined);
  assert.equal(frames.get(1).window.easySetNinjaPin(0, 11, true), true);
  assert.deepEqual(store.read('12345678:88'), { 0: [11] });
  const oldPin = frames.get(1).window.easySetNinjaPin;
  frames.get(2).location.href=frames.get(1).location.href;
  await bridge.bind(store,'87654321','88',frames.keys());
  oldPin(0,55,true);
  assert.deepEqual(store.read('87654321:88'),{});
  frames.get(1).window.easySetNinjaPin(0,99,true);
  assert.deepEqual(Array.from(frames.get(2).window.easyReadNinjaPins(0)),[99]);
  bridge.onMessage('Runtime.executionContextDestroyed', { executionContextId: 1 });
  frames.get(1).window.easySetNinjaPin(0, 24, true);
  assert.deepEqual(store.read('12345678:88'), { 0: [11] });
});

test('ninja pin patch preserves the existing ninja practice hook and rejects unknown resources', () => {
  const file = path.join(__dirname, '../src/flash/filtered-practice.swf');
  const { readActivityCode } = require('../src/main/activity-code-swf');
  const data = fs.readFileSync(file);
  const original = readActivityCode(data);
  const patched = readActivityCode(patchNinjaPins(data));
  assert.equal(original.symbols, patched.symbols);
  assert.equal(patched.code.length, original.code.length + 1);
  assert(patched.code.some((entry) => entry.data.includes(Buffer.from('EasyLauncher.filteredPractice\0'))));
  assert(patched.code.some((entry) => entry.data.includes(Buffer.from('KeepTheFireLauncher.ninjaPins\0'))));
  assert.equal(patchNinjaPins(Buffer.concat([data, Buffer.alloc(1)])), null);
});

test('late game frames bind once and failed bindings can recover', async (t) => {
  const store = storeFor(t);
  let calls = 0;
  const bridge = new NinjaPinsBridge(
    {
      async sendCommand(method) {
        if (method === 'Runtime.evaluate') return { result: { value: ++calls > 1 } };
      },
    },
    () => {}
  );
  await bridge.bind(store, '12345678', '88', []);
  await bridge.bind(store, '12345678', '88', [5]);
  assert.equal(bridge.contexts.size, 0);
  await Promise.all([bridge.ensure(5), bridge.ensure(5)]);
  assert.equal(bridge.contexts.size, 1);
  await bridge.ensure(5);
  assert.equal(calls, 2);
  bridge.onMessage('Runtime.executionContextDestroyed', { executionContextId: 5 });
  assert.equal(bridge.contexts.size, 0);
  bridge.reset();
  await bridge.ensure(6);
  assert.equal(calls, 2);
});
