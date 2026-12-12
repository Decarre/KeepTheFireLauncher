'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { spawn, execFileSync, execFile } = require('child_process');
const { promisify } = require('util');
const { createInterface } = require('readline');
const root = path.resolve(__dirname, '..'), dir = path.join(root, '.cache/native-speed'); fs.mkdirSync(dir, { recursive: true });
const binaries = process.env.EASYLAUNCHER_TEST_NATIVE_DIR || path.join(root, 'resources/native');
const exe = path.join(dir, 'clock-probe.exe'), ctl = path.join(binaries, 'easy-clockctl.exe');
execFileSync(process.env.EASYLAUNCHER_CC || 'D:/Dev/mingw64/bin/gcc.exe', ['-O2', '-Wall', '-Wextra', '-Werror',
  '-static-libgcc', '-s', 'native/probe.c', '-lwinmm', '-o', exe], { cwd: root, windowsHide: true, stdio: 'inherit' });
const children = [], report = { checks: [], samples: [] };
function target() {
  const child = spawn(exe, [], { cwd: dir, windowsHide: true, stdio: ['pipe','pipe','inherit'] }); children.push(child);
  const lines = [], waiting = [];
  createInterface({ input: child.stdout }).on('line', line => {
    const value = JSON.parse(line); if (waiting.length) waiting.shift()(value); else lines.push(value);
  });
  const read = () => lines.length ? Promise.resolve(lines.shift()) : new Promise(resolve => waiting.push(resolve));
  const probe = name => { child.stdin.write(name + '\n'); return read(); };
  return { child, read, measure: () => probe('measure'), bench: () => probe('bench') };
}
async function command(target, operation, value) {
  const args = [operation, String(target.child.pid), String(process.pid)];
  if (value !== undefined) args.push(String(value));
  const { stdout } = await promisify(execFile)(ctl, args, { cwd: dir, windowsHide: true, timeout: 16000 });
  const result = JSON.parse(stdout); assert(result.ok && result.ready); assert.equal(result.pid, target.child.pid);
  assert.equal(result.owner, process.pid); return result;
}
async function sample(target, rate) {
  const value = await target.measure();
  for (const key of ['qpc','tick64','tick32','timeGetTime']) assert(Math.abs(value[key]-rate) < Math.max(0.08,rate*0.08), `${key}=${value[key]}, expected ${rate}`);
  assert(value.wallMs >= 270 && value.wallMs < 1000, 'Sleep must remain 300ms at every multiplier');
  report.samples.push({ pid: target.child.pid, rate, ...value });
}
async function benchmark(target) {
  const cpuMs = [];
  for (let i = 0; i < 4; i++) cpuMs.push((await target.bench()).cpuMs);
  const sorted = [...cpuMs].sort((a, b) => a - b);
  return { cpuMs, medianCpuMs: (sorted[1] + sorted[2]) / 2, callsPerRun: 8000000 };
}
const deadline = setTimeout(() => { for (const c of children) c.kill(); process.exit(1); }, 40000);
(async () => {
  const a = target(), b = target(); await Promise.all([a.read(),b.read()]);
  await sample(a,1); await sample(b,1);
  report.unhooked = await benchmark(a);
  for (const t of [a,b]) { const r = await command(t,'inject',path.join(binaries,'easy-clock.dll')); assert(r.hooks >= 4); }
  await command(a,'rate',2); await sample(a,2); await sample(b,1);
  report.scaled2x = await benchmark(a);
  await command(b,'rate',4); await sample(b,4); await sample(a,2);
  report.checks.push('per-process rate isolation; four clocks agree; no Sleep acceleration');
  for (const rate of [0.5,10,20,1]) { await command(a,'rate',rate); await sample(a,rate); }
  const before = await command(a,'status');
  a.child.stdin.write('stress\n');
  for (const rate of [20,0.5,1,10,2,1]) await command(a,'rate',rate);
  assert.equal((await a.read()).backwards,0);
  const after = await command(a,'status'); assert(after.hits > before.hits);
  report.checks.push('0.5x/2x/4x/10x/20x/1x; concurrent clock readers never move backwards during switches; scaled reads are counted');
  report.restored1x = await benchmark(a);
  const restored = await command(a,'status');
  if (!process.env.EASYLAUNCHER_BASELINE_CLOCK) assert.equal(restored.hits, after.hits);
  await assert.rejects(command(a,'rate',21));
  await assert.rejects(promisify(execFile)(ctl,['status',String(a.child.pid),String(process.pid+1)],{windowsHide:true}));
  report.checks.push('invalid rates and unrelated owner rejected');
  report.passed = true;
})().catch(error => { report.error = error.stack; process.exitCode = 1; }).finally(() => {
  clearTimeout(deadline); for (const c of children) c.stdin.end('quit\n');
  fs.mkdirSync(path.join(root,'.cache/verification'),{recursive:true});
  fs.writeFileSync(path.join(root,'.cache/verification/native-speed.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
});
