'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const originalUserProfile={APPDATA:process.env.APPDATA,LOCALAPPDATA:process.env.LOCALAPPDATA};
const { resolvePaths, initializePaths } = require('../src/main/paths');
const { Settings } = require('../src/main/settings');
const { Vault, protectWindows } = require('../src/main/vault');
const { Accounts } = require('../src/main/accounts');
const { configureRuntime } = require('../src/main/game-runtime');
const temporary = path.resolve(__dirname, '../.cache/tests');
fs.mkdirSync(temporary, { recursive: true });
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(temporary, 'case-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('runtime paths stay beside executable, independent of working directory', t => {
  const base = fixture(t); const calls = {}; const switches = {};
  const previous = Object.fromEntries(['TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA'].map(key => [key, process.env[key]]));
  t.after(() => { for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  const app = { setName() {}, setPath(k, v) { calls[k] = v; }, commandLine: { appendSwitch(k, v) { switches[k] = v; } } };
  const paths = initializePaths(app, base);
  for (const value of [...Object.values(calls), ...Object.values(switches)]) assert.ok(value.startsWith(paths.root + path.sep));
  assert.equal(calls.userData, path.join(base, 'data/profile'));
  assert.equal(process.env.TEMP, paths.temp);
  assert.deepEqual(resolvePaths(base), paths);
});
test('unwritable data location fails without profile fallback', t => {
  const base = fixture(t); fs.writeFileSync(path.join(base, 'data'), 'blocked');
  let called = false;
  assert.throws(() => initializePaths({ setPath() { called = true; } }, base));
  assert.equal(called, false);
});
test('settings persist only supported keys and reject malformed values', t => {
  const file = path.join(fixture(t), 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ diskCache: false }));
  const store = new Settings(file);
  assert.equal(store.get('diskCache'), undefined);
  store.set('theme', 'dark'); store.set('followSystem', false);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).diskCache, undefined);
  assert.equal(new Settings(file).get('theme'), 'dark');
  assert.throws(() => store.set('theme', 'missing'));
  assert.throws(() => store.set('followSystem', 'false'));
  assert.throws(() => store.set('__proto__', {}));
});
test('game render density defaults to unlocked and migrates all previous choices once', t => {
  const file = path.join(fixture(t), 'settings.json');
  assert.equal(new Settings(file).get('gameRenderDensity'), 'auto');

  for (const legacy of [
    { lockGameRenderDensity: false },
    { lockGameRenderDensity: true, renderDensityDefaultsVersion: 1 },
    { gameRenderDensity: 1, renderDensityDefaultsVersion: 2 },
    { gameRenderDensity: 0.5, renderDensityDefaultsVersion: 2 },
    { gameRenderDensity: 'auto', renderDensityDefaultsVersion: 2 },
  ]) {
    fs.writeFileSync(file, JSON.stringify({ ...legacy, renderWidth: 1600, renderDefaultsVersion: 1 }));
    const migrated = new Settings(file);
    assert.equal(migrated.get('gameRenderDensity'), 'auto');
    assert.equal(migrated.get('renderWidth'), 1600);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.gameRenderDensity, 'auto');
    assert.equal(saved.renderDensityDefaultsVersion, 3);
    assert.equal('lockGameRenderDensity' in saved, false);
  }
  const upgraded = new Settings(file);

  for (const value of [1, 0.4, 0.5, 0.678, 0.9999, 'auto']) {
    upgraded.set('gameRenderDensity', value);
    assert.equal(new Settings(file).get('gameRenderDensity'), value);
  }
  for (const value of [0.3999, 1.001, '0.5', Infinity, NaN]) {
    assert.throws(() => upgraded.set('gameRenderDensity', value), /渲染密度/);
  }
});
test('speed mode defaults to per-tab and upgrades an older global setting once', t => {
  const file = path.join(fixture(t), 'settings.json');
  assert.equal(new Settings(file).get('speedMode'), 'tab');

  fs.writeFileSync(file, JSON.stringify({
    speedMode: 'global', speedToggleRate: 6, speedDefaultsVersion: 2,
    lockGameRenderDensity: false, renderDensityDefaultsVersion: 1,
  }));
  const upgraded = new Settings(file);
  assert.equal(upgraded.get('speedMode'), 'tab');
  assert.equal(upgraded.get('speedToggleRate'), 6);
  assert.equal(upgraded.get('gameRenderDensity'), 'auto');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).speedMode, 'tab');

  upgraded.set('speedMode', 'global');
  assert.equal(new Settings(file).get('speedMode'), 'global');
});
test('vault authenticates ciphertext and never overwrites unreadable data', t => {
  const file = path.join(fixture(t), 'accounts.enc');
  // The deterministic adapter isolates AES behavior from Windows DPAPI in this test.
  const adapter = buffer => buffer;
  const vault = new Vault(file, adapter);
  const records = [{ qq: '12345678', qqPwd: 'test-secret-password', credentials: { default: { skey: 'test-cookie-secret' } } }];
  vault.write(records); const encoded = fs.readFileSync(file, 'utf8');
  assert.ok(!encoded.includes('test-secret')); assert.ok(!encoded.includes('12345678'));
  assert.deepEqual(new Vault(file, adapter).read(), records);
  const corrupt = JSON.parse(encoded); corrupt.tag = Buffer.alloc(16).toString('base64'); fs.writeFileSync(file, JSON.stringify(corrupt));
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => new Vault(file, adapter).read()); assert.equal(fs.readFileSync(file, 'utf8'), before);
});
test('actual Windows DPAPI roundtrip', { skip: process.platform !== 'win32' }, () => {
  const input = Buffer.from('EasyLauncher integration test');
  const encrypted = protectWindows(input); assert.notDeepEqual(encrypted, input);
  assert.deepEqual(protectWindows(encrypted, true), input);
});
test('native DPAPI opens an account vault created by the previous PowerShell implementation', { skip: process.platform !== 'win32' }, t => {
  const { execFileSync } = require('child_process');
  const file = path.join(fixture(t), 'accounts.enc');
  const legacyProtect = input => {
    const script = 'Add-Type -AssemblyName System.Security; ' +
      '$v=[Convert]::FromBase64String([Console]::In.ReadToEnd()); ' +
      '$r=[Security.Cryptography.ProtectedData]::Protect($v,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
      '[Console]::Out.Write([Convert]::ToBase64String($r))';
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    return Buffer.from(execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      input: input.toString('base64'), encoding: 'utf8', windowsHide: true, timeout: 15000
    }).trim(), 'base64');
  };
  const data = [{ qq: '12345678', zoneId: '884' }];
  new Vault(file, legacyProtect).write(data);
  const existingKey = fs.readFileSync(file + '.key');
  assert.deepEqual(new Vault(file).read(), data);
  assert.deepEqual(fs.readFileSync(file + '.key'), existingKey);
});
test('account edits preserve shared passwords without storing login cookies', () => {
  let data=[];const accounts=new Accounts({read:()=>data,write:next=>{data=next;}});
  const a=accounts.save({qq:'12345678',zoneId:'1',password:'secret',windowName:'One'});
  accounts.save({id:a.id,windowName:'Two'});assert.equal(accounts.pick(a.id).qqPwd,'secret');
  accounts.save({id:a.id,qq:'87654321'});assert.equal(accounts.pick(a.id).qqPwd,'');
  assert.equal(data.format,4);assert.equal(data.logins,undefined);assert.equal(accounts.pick(a.id).credential,undefined);
  assert.throws(()=>accounts.save({qq:'87654321',zoneId:'1'}));accounts.remove(a.id);assert.equal(data.accounts.length,0);
});

test('Flash runtime retains the plugin compatibility mode required for native speed', t => {
  const resource = fixture(t);
  fs.mkdirSync(path.join(resource, 'flash'));
  fs.writeFileSync(path.join(resource, 'flash/pepflashplayer64_34_0_0_376.dll'), 'fixture');
  const switches = new Map();
  configureRuntime({ commandLine: { appendSwitch: (key, value) => switches.set(key, value) } }, { get: key => key === 'flashChoice' ? 'system' : false }, (...parts) => path.join(resource, ...parts));
  assert(switches.has('no-sandbox'));
  assert(switches.get('ppapi-flash-path').startsWith(resource));
  assert(!switches.has('ignore-certificate-errors'));
  for(const flag of ['disable-background-timer-throttling','disable-renderer-backgrounding','disable-backgrounding-occluded-windows'])assert(!switches.has(flag));
});

test('cache cleanup removes retired temporary profiles and preserves persistent account files', async t => {
  const { clearPartitionCaches, clearSessionCache } = require('../src/main/game-partitions');
  const profile = fixture(t);
  const partitions = path.join(profile, 'Partitions');
  const retired = path.join(partitions, 'game-2-1-tab-1796880000000-1');
  const account = path.join(partitions, 'qq-12345678-zone-884');
  fs.mkdirSync(retired, { recursive: true });
  fs.mkdirSync(account);
  fs.writeFileSync(path.join(retired, 'cache.txt'), 'old cache');
  fs.writeFileSync(path.join(account, 'Cookies'), 'synthetic session');
  fs.writeFileSync(path.join(partitions, 'metadata'), 'keep');

  let bytes = 12;
  const cleared = [];
  const report = await clearPartitionCaches(profile, name => {
    cleared.push(name);
    return clearSessionCache({
      getCacheSize: async () => bytes,
      clearCache: async () => { bytes = 2; }
    });
  });
  assert.deepEqual(cleared, ['qq-12345678-zone-884']);
  assert.deepEqual(report, { removed: 1, removedBytes: 9, cacheSessions: 1, cacheBytes: 10, unmeasured: 0 });
  assert.equal(fs.existsSync(retired), false);
  assert.equal(fs.readFileSync(path.join(account, 'Cookies'), 'utf8'), 'synthetic session');
  assert.equal(fs.readFileSync(path.join(partitions, 'metadata'), 'utf8'), 'keep');
});

test('default startup is opt-in and preserves a selected target on restart', t => {
  const file = path.join(fixture(t), 'settings.json');
  const settings = new Settings(file);
  assert.equal(settings.get('startupTarget'), '');
  assert.throws(() => settings.set('startupTarget', 'group:'), /默认启动/);
  assert.throws(() => settings.set('startupTarget', { type: 'account' }), /默认启动/);
  settings.set('startupTarget', 'group:default');
  assert.equal(new Settings(file).get('startupTarget'), 'group:default');
  settings.set('startupTarget', 'account:legacy-card');
  assert.equal(new Settings(file).get('startupTarget'), 'account:legacy-card');
  settings.set('startupTarget', '');
  assert.equal(new Settings(file).get('startupTarget'), '');
});

test('HYOL uses the original Windows profile while the game retains its isolated folders',t=>{
 const {helperEnvironment}=require('../src/main/paths');
 const previous={APPDATA:process.env.APPDATA,LOCALAPPDATA:process.env.LOCALAPPDATA};
 t.after(()=>{for(const [k,v] of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const isolated=resolvePaths(fixture(t));
 process.env.APPDATA=isolated.roaming;
 process.env.LOCALAPPDATA=isolated.local;
 const env=helperEnvironment();
 assert.equal(env.APPDATA,originalUserProfile.APPDATA);
 assert.equal(env.LOCALAPPDATA,originalUserProfile.LOCALAPPDATA);
 assert.equal(process.env.APPDATA,isolated.roaming);
 assert.equal(process.env.LOCALAPPDATA,isolated.local);
 assert.notEqual(env,process.env);
});
