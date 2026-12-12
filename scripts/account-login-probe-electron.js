'use strict';
const assert = require('assert').strict;
const path = require('path');
const { app, session } = require('electron');
const { initializePaths } = require('../src/main/paths');
const { Vault } = require('../src/main/vault');
const { Accounts } = require('../src/main/accounts');
const { captureTicket, prepareTicket, SELECT } = require('../src/main/credentials');

const root = path.resolve(__dirname, '..');
const paths = initializePaths(app, path.join(root, '.cache', 'direct-login-integration-' + process.pid));

app.whenReady().then(async () => {
  const qq = '12345678';
  const zone = '883';
  const url = 'https://game.huoying.qq.com/main.html?sFrom=website&sServerID=' + zone;
  const manual = session.fromPartition('manual-login');
  const profile = session.fromPartition('persist:qq-' + qq);
  const other = session.fromPartition('persist:qq-87654321');

  await manual.cookies.set({ url, name: 'skey', value: 'synthetic-ticket', domain: '.huoying.qq.com', httpOnly: true });
  await manual.cookies.set({ url, name: 'uin', value: 'o' + qq, domain: '.huoying.qq.com' });
  const ticket = captureTicket(url, qq, await manual.cookies.get({}));
  assert(ticket);
  const vault = new Vault(paths.accounts);
  const accounts = new Accounts(vault);
  accounts.rememberLogin(qq, zone, '', ticket);
  const reloaded = new Accounts(vault);
  const card = reloaded.find(reloaded.all()[0].id);
  const shared = reloaded.loginFor(qq);
  const initial = await prepareTicket(profile, card, shared, SELECT);
  assert.equal(new URL(initial.url).searchParams.get('sServerID'), zone);
  assert.equal(initial.revision, shared.revision);
  let skey = (await profile.cookies.get({ url, name: 'skey' })).find(cookie => cookie.domain === '.huoying.qq.com');
  assert.equal(skey.value, 'synthetic-ticket');
  assert.equal(skey.session, true);
  assert.equal(skey.httpOnly, true);
  assert.deepEqual(await other.cookies.get({ url, name: 'skey' }), []);

  await profile.cookies.set({ url, name: 'skey', value: 'newer-native-ticket', domain: '.huoying.qq.com', httpOnly: true });
  const expired = { ...shared, expiresAt: 1 };
  assert.deepEqual(await prepareTicket(profile, card, expired, SELECT), { url: initial.url, revision: null });
  assert(reloaded.rejectLogin(card.id, initial.revision));
  assert.deepEqual(await prepareTicket(profile, card, reloaded.loginFor(qq), SELECT), { url: initial.url, revision: null });
  skey = (await profile.cookies.get({ url, name: 'skey' })).find(cookie => cookie.domain === '.huoying.qq.com');
  assert.equal(skey.value, 'newer-native-ticket');

  console.log('Direct login: encrypted reload, real Electron session Cookie restore, QQ isolation and native fallback passed.');
  console.log('EASY_VISIBILITY_RESULT:PASS');
  app.exit(0);
}).catch(error => {
  console.error(error);
  console.log('EASY_VISIBILITY_RESULT:FAIL');
  app.exit(1);
});
