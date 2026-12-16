'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../game/entry.js'), 'utf8');

function read({ url = 'https://game.huoying.qq.com/main.html?sServerID=31',
  asset = 'http://res.huoying.qq.com/NarutoBeta11.40Build303/entry.swf?zone_id=31&ip=zone.huoying.qq.com',
  uin = 'o012345678', player = null, baseURI = url, host } = {}) {
  return vm.runInNewContext(source, {
    URL, URLSearchParams, location: { href: url }, navigator: { userAgent: 'fixture' },
    document: { baseURI, getElementById: () => player },
    window: { web: { host, getUin: () => uin, getEntrySwfUrl: () => asset } },
  });
}

test('extracts the official HTTPS entry with the game role and Flash parameters', () => {
  const entry = read();
  assert.equal(entry.asset, 'https://res.huoying.qq.com/NarutoBeta11.40Build303/entry.swf');
  assert.equal(entry.qq, '12345678');
  assert.equal(entry.zone, '31');
  assert.equal(entry.parameters.ip, 'zone.huoying.qq.com');
});

test('accepts object/embed parameters and rejects mismatched or untrusted entries', () => {
  const player = { getAttribute: () => null, querySelectorAll: () => [
    { name: 'movie', value: 'https://res.huoying.qq.com/NarutoBeta11.40Build303/entry.swf' },
    { name: 'flashvars', value: 'zone_id=32&ip=zone.huoying.qq.com' },
  ] };
  assert.equal(read({ player, url: 'https://game.huoying.qq.com/main.html?zone_id=32' }).zone, '32');
  assert.equal(read({ url: 'https://game.huoying.qq.com.example/net' }), null);
  assert.equal(read({ asset: 'https://res.huoying.qq.com.example/NarutoBeta11Build2/entry.swf' }).problem, 'movie');
  assert.equal(read({ asset: 'https://res.huoying.qq.com/NarutoBeta11Build2/entry.swf?zone_id=31&ip=127.0.0.1' }).problem, 'zone');
  assert.equal(read({ uin: 'not-an-id' }).problem, 'login');
  assert.equal(read({ url: 'https://game.huoying.qq.com/main.html?sServerID=99' }).problem, 'zone');
  assert.equal(read({ url: 'https://game.huoying.qq.com/main.html?sServerID=31&zone_id=99' }).problem, 'zone');
});


test('resolves the relative official entry when WebKit displays the Flash placeholder', () => {
  const asset = 'NarutoBeta11.42Build302/entry.swf?zone_id=31&ip=zone.huoying.qq.com' +
    '&host=https://res.huoying.qq.com&port=10028&baseURL=https://game.huoying.qq.com';
  const expected = 'https://res.huoying.qq.com/NarutoBeta11.42Build302/entry.swf';
  const entry = read({ asset, baseURI: 'https://res.huoying.qq.com/' });
  assert.equal(entry.asset, expected);
  assert.equal(entry.parameters.port, '10028');
  assert.equal(read({ asset, baseURI: 'https://res.huoying.com/', host: 'https://res.huoying.qq.com' }).asset, expected);
  assert.equal(read({ asset, baseURI: 'https://fake.invalid/', host: 'https://res.huoying.qq.com.fake.invalid/' }).problem, 'movie');
});
