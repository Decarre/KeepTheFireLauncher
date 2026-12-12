'use strict';
const fs = require('fs');
const path = require('path');

function developmentPaths(workspace) {
  const root = fs.realpathSync(workspace);
  return { base: path.join(root, '.dev-session'), data: path.join(root, '.dev-session', 'data'), lock: path.join(root, '.dev-session', 'active.json') };
}
function samePath(a, b) { return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b; }
function validate(paths) {
  // Verify resolved targets before any recursive removal. Refuse links/junctions into other folders.
  if (fs.lstatSync(paths.base).isSymbolicLink() || !samePath(fs.realpathSync(paths.base), paths.base)) throw new Error('开发目录包含链接，拒绝清理');
  if (fs.existsSync(paths.data) && (fs.lstatSync(paths.data).isSymbolicLink() || !samePath(fs.realpathSync(paths.data), paths.data))) throw new Error('开发数据目录包含链接，拒绝清理');
  if (path.relative(paths.base, paths.data) !== 'data') throw new Error('开发数据目录不在预期位置');
}
function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; }
}
function prepareDevelopment(workspace, keep = false) {
  const paths = developmentPaths(workspace);
  fs.mkdirSync(paths.base, { recursive: true }); validate(paths);
  if (fs.existsSync(paths.lock)) {
    let previous;
    try { previous = JSON.parse(fs.readFileSync(paths.lock, 'utf8')); } catch (_) { throw new Error('开发会话锁无法读取，未清理数据'); }
    if (alive(previous.runnerPid) || alive(previous.childPid)) throw new Error('已有开发会话正在运行。请先从托盘退出开发版，再重新启动；数据未清理。');
    fs.unlinkSync(paths.lock);
  }
  fs.writeFileSync(paths.lock, JSON.stringify({ runnerPid: process.pid, childPid: null }), { flag: 'wx' });
  let released = false;
  const release = () => {
    if (released) return; released = true;
    try {
      const current = JSON.parse(fs.readFileSync(paths.lock, 'utf8'));
      if (current.runnerPid === process.pid) fs.unlinkSync(paths.lock);
    } catch (_) {}
  };
  try {
    validate(paths);
    if (!keep && fs.existsSync(paths.data)) fs.rmSync(paths.data, { recursive: true, force: true });
    fs.mkdirSync(path.join(paths.data, 'temp'), { recursive: true });
  } catch (error) { release(); throw error; }
  return { ...paths, release, recordChild(pid) { fs.writeFileSync(paths.lock, JSON.stringify({ runnerPid: process.pid, childPid: pid })); } };
}
module.exports = { developmentPaths, prepareDevelopment };
