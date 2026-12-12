'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Settings } = require('../src/main/settings');
const launch = require('../src/main/easyplusplus-launch');
const { EventEmitter } = require('events');

test('automation preferences persist without changing accounts or unrelated preferences', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'EasyLauncher-launch-'));
  try {
    const file = path.join(folder, 'settings.json');
    const settings = new Settings(file);
    settings.set('theme', 'dark'); settings.set('speedToggleRate', 7);
    launch.configure(settings);
    const saved = new Settings(file);
    for (const [key, value] of Object.entries(launch.preferences)) assert.equal(saved.get(key), value);
    assert.equal(saved.get('theme'), 'dark');
    assert.equal(saved.get('speedToggleRate'), 7);
    assert.equal(saved.get('gameEntry'), settings.get('gameEntry'));
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

function game(loading = false) {
  const win = new EventEmitter();
  win.webContents = new EventEmitter();
  win.webContents.isLoading = () => loading;
  win.isDestroyed = () => false;
  win.isMinimized = () => true;
  win.isMaximized = () => false;
  win.actions = [];
  for (const action of ['setFullScreen', 'restore', 'setContentSize', 'setPosition', 'show', 'focus']) {
    win[action] = (...values) => win.actions.push([action, ...values]);
  }
  return win;
}
function context(windows, createGame) {
  const values = {};
  return {
    games: new Set(windows), settings: { set: (key, value) => { values[key] = value; } }, values,
    speed: { setMode: async mode => { assert.equal(mode, 'tab'); } },
    qualityControllers: new Map(), renderScales: new Map(), broadcast: () => {}, sendSpeeds: () => {},
    createGame
  };
}

test('fresh automation configures before opening the game and fixes its client size after loading', async () => {
  const win = game(true);
  const state = context([], () => { assert.deepEqual(state.values, launch.preferences); return win; });
  const pending = launch.openGame(state);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(win.actions, []);
  win.webContents.emit('did-finish-load');
  assert.equal(await pending, win);
  assert.deepEqual(win.actions, [
    ['setFullScreen', false], ['restore'], ['setContentSize', 1920, 1032],
    ['setPosition', 0, 0], ['show'], ['focus']
  ]);
  assert.equal(win.listenerCount('closed'), 0);
});

test('existing game is reused; ambiguous windows and an early close fail without opening another', async () => {
  const win = game();
  win.isMinimized = () => false;
  win.isMaximized = () => true;
  const create = () => assert.fail('must not create another game window');
  assert.equal(await launch.openGame(context([win], create)), win);
  assert.ok(win.actions.some(action => action[0] === 'restore'));
  await assert.rejects(launch.openGame(context([win, game()], create)), /只保留一个/);
  const loading = game(true);
  const pending = launch.openGame(context([loading], create));
  await new Promise(resolve => setImmediate(resolve));
  loading.emit('closed');
  await assert.rejects(pending, /启动完成前关闭/);
  assert.equal(loading.webContents.listenerCount('did-finish-load'), 0);
});

test('normal startup stays normal; automation requests return a complete result file', () => {
  assert.equal(launch.request(['EasyLauncher.exe']), null);
  assert.equal(launch.request(['--easyplusplus-ready=unused']), null);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'EasyLauncher-launch-'));
  try {
    const receipt = path.join(folder, '启动结果.json');
    const request = launch.request(['EasyLauncher.exe', '--easyplusplus', '--easyplusplus-ready=' + receipt]);
    launch.complete(request, { success: true, pid: 123 });
    assert.deepEqual(JSON.parse(fs.readFileSync(receipt, 'utf8')), { success: true, pid: 123 });
    assert.equal(fs.existsSync(receipt + '.tmp'), false);
    launch.complete(request, { success: false, error: '只保留一个游戏窗口' });
    assert.equal(JSON.parse(fs.readFileSync(receipt, 'utf8')).success, false);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
