'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { defaults, Settings } = require('../src/main/settings');
const { isMapPlayerResource, patchMapPlayers } = require('../src/main/map-player-isolation-swf');
const { VisibilityResource } = require('../src/main/visibility-resource');
const { applyMapPlayerPreference } = require('../src/main/map-player-preferences');

const playerUrl = 'https://res.huoying.qq.com/NarutoBeta11.33Build304/flash/player/PlayerPlugin.swf?v=1';

test('the global visibility choice persists independently of the toolbar feature switch', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-map-players-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'settings.json');
  const prefs = new Settings(file);
  assert.equal(prefs.get('isolateMapPlayers'), true);
  assert.equal(prefs.get('mapPlayersHidden'), false);
  prefs.set('mapPlayersHidden', true);
  prefs.set('isolateMapPlayers', false);
  const reopened = new Settings(file);
  assert.equal(reopened.get('isolateMapPlayers'), false);
  assert.equal(reopened.get('mapPlayersHidden'), true);
});

test('the entry bridge receives the saved preference and distinguishes sync from manual toggle', async () => {
  let movies = [];
  const controller = {
    readyContexts: new Set([1]),
    api: { async sendCommand(_method, { expression }) {
      return { result: { value: vm.runInNewContext(expression, { document: { querySelectorAll: () => movies } }) } };
    } },
  };
  assert.equal(await applyMapPlayerPreference(controller, true, true), 'unavailable');
  const calls = [];
  movies = [{ easyMapPlayerIsolation(...args) { calls.push(args); return 'ok'; } }];
  assert.equal(await applyMapPlayerPreference(controller, true, true), 'ok');
  assert.equal(await applyMapPlayerPreference(controller, false), 'ok');
  assert.deepEqual(calls, [[true, true], [false, false]]);
});

test('the toolbar is enabled with players visible by default and matches only the official player module', () => {
  assert.equal(defaults.isolateMapPlayers, true);
  assert.equal(defaults.mapPlayersHidden, false);
  assert.equal(isMapPlayerResource(playerUrl), true);
  assert.equal(isMapPlayerResource(playerUrl.replace('.qq.com/', '.qq.com.example/')), false);
  assert.equal(isMapPlayerResource(playerUrl.replace('PlayerPlugin.swf', 'PlayerPlugin.swf.txt')), false);
  assert.equal(isMapPlayerResource(playerUrl.replace('/flash/player/', '/flash/ninja/')), false);
});

test('player module passes through when disabled or when its contents are unsupported', async () => {
  const contents = new EventEmitter();
  const api = new EventEmitter();
  const commands = [];
  const body = Buffer.from('Unrecognized player module');
  let enabled = false;
  api.sendCommand = async command => {
    commands.push(command);
    if (command === 'Fetch.getResponseBody') return { body: body.toString('base64'), base64Encoded: true };
  };
  contents.debugger = api;
  contents.isDestroyed = () => false;
  const resource = new VisibilityResource(contents, () => {}, {
    enabled: key => key === 'isolateMapPlayers' && enabled
  });
  await resource.ready;
  commands.length = 0;
  const request = { requestId: 'player', request: { url: playerUrl }, responseStatusCode: 200 };
  await resource.respond(request);
  assert.deepEqual(commands, ['Fetch.continueRequest']);

  enabled = true;
  commands.length = 0;
  await resource.respond(request);
  assert.deepEqual(commands, ['Fetch.getResponseBody', 'Fetch.continueRequest']);
  assert.equal(patchMapPlayers(body), null);
  resource.stop();
});
