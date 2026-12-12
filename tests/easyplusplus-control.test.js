'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { catalog, publish, listen } = require('../src/main/easyplusplus-control');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('card catalog follows group/card order and excludes login secrets', () => {
  const accounts = {
    groups: [{ id: 'b', name: '分组 B' }, { id: 'a', name: '分组 A' }],
    all: () => [
      { id: '1', groupId: 'a', windowName: '甲', zoneId: '1', qqPwd: 'SECRET', loginSaved: true },
      { id: '2', groupId: 'b', windowName: '乙', zoneId: '2', qq: '10002', loginSaved: false },
      { id: '3', groupId: 'b', windowName: '丙', zoneId: '3', credential: 'SECRET', loginSaved: true }
    ]
  };
  const cards = catalog(accounts);
  assert.deepEqual(cards.map(card => [card.index, card.id]), [[1, '2'], [2, '3'], [3, '1']]);
  assert.equal(JSON.stringify(cards).includes('SECRET'), false);
  assert.equal(cards[0].label, 'QQ 10002 · 2区 · 乙');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'EasyLauncher-cards-'));
  try {
    publish(folder, cards);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, 'easyplusplus-cards.json'))), { cards });
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('same-server accounts remain distinct and an empty or repeated alias adds no duplicate zone', () => {
  const cards = catalog({ groups: [{ id: 'g', name: '分组' }], all: () => [
    { id: 'a', groupId: 'g', qq: '10001', zoneName: '1109区', windowName: '' },
    { id: 'b', groupId: 'g', qq: '10002', zoneName: '1109区', windowName: '1109区' }
  ] });
  assert.deepEqual(cards.map(card => card.label), ['QQ 10001 · 1109区', 'QQ 10002 · 1109区']);
});

test('control pipe handles fragmented requests and reports errors without exposing a command executor', async () => {
  const pid = process.pid + '-test';
  const server = listen(command => {
    if (command.type !== 'tabs') throw new Error('unsupported');
    return { active: 2 };
  }, () => {}, pid);
  await new Promise(resolve => server.once('listening', resolve));
  const call = message => new Promise((resolve, reject) => {
    const socket = net.connect("\\\\.\\pipe\\EasyLauncher.EasyPlusPlus." + pid);
    let response = '';
    socket.setEncoding('utf8'); socket.on('error', reject);
    socket.on('connect', () => { socket.write(message.slice(0, 3)); socket.write(message.slice(3) + '\n'); });
    socket.on('data', data => { response += data; });
    socket.on('end', () => resolve(JSON.parse(response)));
  });
  try {
    assert.deepEqual(await call('{"type":"tabs"}'), { success: true, result: { active: 2 } });
    assert.equal((await call('{"type":"anything"}')).success, false);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
