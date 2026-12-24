'use strict';
const fs = require('fs').promises;
const path = require('path');
const {performance} = require('perf_hooks');
const {version} = require('../../package.json');

function writer(directory, limit = 2 * 1024 * 1024) {
  const file = path.join(directory, 'stutter.jsonl');
  let tail = Promise.resolve(), queued = 0;
  return record => {
    if (queued >= 8) return Promise.resolve(false);
    const line = JSON.stringify(record) + '\n';
    queued++;
    tail = tail.then(async () => {
      const size = await fs.stat(file).then(s => s.size, e => {
        if (e.code === 'ENOENT') return 0;
        throw e;
      });
      if (size && size + Buffer.byteLength(line) > limit) await fs.rename(file, file + '.previous');
      await fs.appendFile(file, line);
      return true;
    }).catch(() => false).finally(() => { queued--; });
    return tail;
  };
}

// One sampler per launcher, only while at least one selected game is visible.
// Never serialize controller objects, user-supplied strings or raw Electron metrics.
class StutterLog {
  constructor({directory, metrics, now = () => performance.now(), write = writer(directory)}) {
    this.metrics = metrics;
    this.now = now;
    this.write = write;
    this.tabs = new Map();
    this.history = [];
    this.enabled = true;
    this.lastEvent = -Infinity;
    this.lastSample = -Infinity;
  }
  watch(id) {
    if (!this.enabled || this.tabs.has(id)) return;
    this.tabs.set(id, {last:null, fps:null, baseline:0, slow:0});
    if (!this.timer) {
      this.lastTick = this.now();
      this.timer = setInterval(() => this.tick(), 1000);
      this.timer.unref();
      this.sample(this.lastTick);
    }
  }
  forget(id) {
    this.tabs.delete(id);
    if (!this.tabs.size) {
      clearInterval(this.timer);
      this.timer = null;
      // Preserve recent samples for a manual mark after minimizing.
      this.follow = false;
      this.lastEvent = -Infinity;
    }
  }
  stop() {
    for (const id of this.tabs.keys()) this.forget(id);
    this.history = [];
  }
  timing(){
    return [...this.tabs].filter(([,t])=>t.pacing).map(([id,t])=>({id,...t.pacing}));
  }
  frame(id, fps, timing, count) {
    const t = this.tabs.get(id);
    if (!t || !Number.isFinite(fps) || fps < 0) return;
    const now = this.now();
    const gap = t.last === null ? 0 : now - t.last;
    t.last = now;
    t.gapMs = Math.round(gap);
    // The Flash clock may be accelerated. Reject mixed/accelerated windows instead of
    // treating game time as real milliseconds. No IPC is added to individual frames.
    t.pacing=null;
    if(gap>0 && typeof timing==='string' && timing.length<=2048 && count>0 && count<=256){
      const values=timing.split(',').map(Number);
      const total=values.reduce((a,b)=>a+b,0);
      if(values.length===count && values.every(n=>Number.isInteger(n)&&n>=0&&n<=60000) &&
          Math.abs(total-gap)<=Math.max(60,0.15*gap)){
        values.sort((a,b)=>a-b);
        t.pacing={frames:count,p95:values[Math.ceil(count*.95)-1],max:values[count-1],over100:values.filter(n=>n>100).length};
      }
    }
    t.fps = fps;
    t.slow = fps < 12 || fps < t.baseline * 0.55 ? t.slow + 1 : 0;
    t.baseline = t.baseline ? t.baseline * 0.9 + fps * 0.1 : fps;
    if (gap >= 2800) this.event('fps-gap', id, Math.round(gap));
    else if (t.slow >= 2) this.event('low-fps', id);
    else if (t.pacing?.over100) this.event('frame-stall',id,t.pacing.max);
  }
  sample(now) {
    if (now - this.lastSample > 35000) this.history = [];
    let system = null;
    try { system = this.metrics(); } catch (_) { /* A process may have exited. */ }
    const tabs = Array.from(this.tabs, ([id,t]) => ({
      id, fps:t.fps, pacing:t.pacing, gapMs:t.gapMs, ageMs:t.last === null ? null : Math.round(now-t.last)
    }));
    this.lastSample = now;
    this.history.push({at:new Date().toISOString(), tabs, system});
    if (this.history.length > 7) this.history.shift();
  }
  event(reason, id, delayMs, force = false) {
    if (!this.enabled || (!this.tabs.size && !force)) return;
    const now = this.now();
    if (!force && now - this.lastEvent < 15000) return;
    this.lastEvent = now;
    this.sample(now);
    this.follow = !!this.tabs.size;
    return this.write({at:new Date().toISOString(),version,pid:process.pid,reason,id,delayMs,samples:this.history.slice()});
  }
  tick() {
    const now = this.now(), delay = Math.round(now - this.lastTick - 1000);
    this.lastTick = now;
    if (delay >= 500) this.event('main-delay', undefined, delay);
    for (const [id,t] of this.tabs) {
      if (t.last !== null && now-t.last >= 3200) this.event('fps-silent', id, Math.round(now-t.last));
    }
    if (now - this.lastSample >= 5000) {
      this.sample(now);
      if (this.follow) {
        this.follow = false;
        this.write({at:new Date().toISOString(),version,pid:process.pid,reason:'follow-up',samples:this.history.slice(-1)});
      }
    }
  }
}
function collect(health) {
  const processes = [];
  for (const m of health.app.getAppMetrics()) {
    if (!/^(browser|gpu|tab|renderer|ppapi plugin|pepper plugin)$/i.test(m.type)) continue;
    processes.push({type:m.type,pid:m.pid,cpu:m.cpu ? Math.round(m.cpu.percentCPUUsage*10)/10 : null,
      mb:m.memory ? Math.round(m.memory.workingSetSize/1024) : null});
  }
  const tabs = [];
  for (const [g,c] of health.controllers) {
    if (c.stopped || g.isDestroyed()) continue;
    tabs.push({id:g.id,pid:g.getOSProcessId(),visible:!!c.visible(),target:health.rate(g),
      daily:!!c.dailyQueue.active,timed:!!c.dailyQueue.timed?.standaloneBusy()});
  }
  return {processes,tabs,freeMB:Math.round(require('os').freemem()/1048576),
    sessions:{live:health.controllers.size,closed:health.closedSessions,resets:health.sessionResets,
      pressure:health.pressure,evictions:health.evictions},
    jobs:health.clock.jobs.size,animation:{diskMB:Math.round(health.animations.used/1048576),
      earlyHits:health.animations.earlyHits,notReady:health.animations.notReady,hotReads:health.animations.hotReads,diskReads:health.animations.diskReads,deferred:health.animations.deferred,
      files:health.animations.records?.size,hits:health.animations.hits,misses:health.animations.misses,
      saves:health.animations.saves,failed:health.animations.errors,pending:health.animations.pendingEffects?.size},
    cacheMB:Math.round(health.animations.memory/1048576)};
}
module.exports = {StutterLog, collect, writer};
