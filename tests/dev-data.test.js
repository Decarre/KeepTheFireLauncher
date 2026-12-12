'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { prepareDevelopment } = require('../scripts/dev-data');
function workspace(t) {
  const parent = path.resolve(__dirname, '../.cache/dev-data-tests');
  fs.mkdirSync(parent, { recursive: true });
  const root = fs.mkdtempSync(path.join(parent, 'workspace-'));
  t.after(() => { assert.equal(path.dirname(fs.realpathSync(root)), fs.realpathSync(parent)); fs.rmSync(root, { recursive: true, force: true }); });
  return root;
}
test('fresh development session deletes only isolated test data', t => {
  const root = workspace(t);
  fs.mkdirSync(path.join(root, 'data')); fs.writeFileSync(path.join(root, 'data/accounts.enc'), 'formal-accounts');
  fs.mkdirSync(path.join(root, '.dev-session/data'), { recursive: true }); fs.writeFileSync(path.join(root, '.dev-session/data/accounts.enc'), 'scratch');
  const session = prepareDevelopment(root); t.after(session.release);
  assert(!fs.existsSync(path.join(session.data, 'accounts.enc')));
  assert.equal(fs.readFileSync(path.join(root, 'data/accounts.enc'), 'utf8'), 'formal-accounts');
  assert(fs.existsSync(path.join(session.data, 'temp')));
});
test('running development session blocks cleanup', t => {
  const root = workspace(t); const session = prepareDevelopment(root); t.after(session.release);
  const marker = path.join(session.data, 'accounts.enc'); fs.writeFileSync(marker, 'active');
  assert.throws(() => prepareDevelopment(root), /已有开发会话/);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'active');
});
test('keep-data mode preserves the previous development session', t => {
  const root = workspace(t); const first = prepareDevelopment(root);
  fs.writeFileSync(path.join(first.data, 'accounts.enc'), 'keep'); first.release();
  const next = prepareDevelopment(root, true); t.after(next.release);
  assert.equal(fs.readFileSync(path.join(next.data, 'accounts.enc'), 'utf8'), 'keep');
});
test('cleanup refuses a junction or symlink pointing to a different directory', t => {
  const root = workspace(t); fs.mkdirSync(path.join(root, '.dev-session')); fs.mkdirSync(path.join(root, 'untouched'));
  const marker = path.join(root, 'untouched/accounts.enc'); fs.writeFileSync(marker, 'preserve');
  try { fs.symlinkSync(path.join(root, 'untouched'), path.join(root, '.dev-session/data'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (error.code === 'EPERM') return t.skip('Symlinks unavailable'); throw error; }
  assert.throws(() => prepareDevelopment(root), /链接/);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'preserve');
});
