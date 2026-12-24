'use strict';
const path = require('path');
const fs = require('fs');
const { atomicWrite } = require('./settings');
const { parseAsset } = require('./battle-assets');
function identity(url) {
  const asset = parseAsset(url);
  return asset?.key.startsWith('assets/battle/effect/') ? asset.key : null;
}

// Use the tab's normal HTTP cache. No redirection, Flash execution or CDP body transfer.
function prime(session, url, job, net = require('electron').net) {
  return new Promise((resolve, reject) => {
    if (!identity(url) || !session) return reject(Error('invalid asset'));
    const req = net.request({ url, session, method: 'GET', redirect: 'error', useSessionCookies: false });
    let done = false;
    const finish = (error, size) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) {
        reject(error);
        req.abort();
      } else resolve(size);
    };
    job.cancel = () => finish(Error('cancelled'));
    const timer = setTimeout(() => finish(Error('timeout')), 15000);
    req.on('error', () => finish(Error('network')));
    req.on('response', (res) => {
      if (res.statusCode !== 200) return finish(Error('HTTP ' + res.statusCode));
      const limit = 32 * 1024 * 1024,
        expected = Number(res.headers['content-length']);
      if (expected > limit) return finish(Error('size'));
      let count = 0,
        header = Buffer.alloc(0);
      res.on('error', () => finish(Error('read')));
      res.on('aborted', () => finish(Error('aborted')));
      res.on('data', (chunk) => {
        if (done) return;
        count += chunk.length;
        if (job.chunks) {
          if (count <= job.limit) job.chunks.push(chunk);
          else job.chunks = null;
        }
        if (count > limit) return finish(Error('size'));
        if (header.length < 8) header = Buffer.concat([header, chunk.slice(0, 8 - header.length)]);
      });
      res.on('end', () => {
        if (done) return;
        if (
          count < 8 ||
          (expected && !res.headers['content-encoding'] && count !== expected) ||
          !/^[CFZ]WS$/.test(header.toString('latin1', 0, 3))
        )
          return finish(Error('incomplete'));
        finish(null, count);
      });
    });
    req.end();
  });
}
class EffectAssist {
  constructor(dir, settings, log, read = prime) {
    this.file = path.join(dir, 'effect-links.json');
    this.settings = settings;
    this.log = log;
    this.read = read;
    this.states = new Map();
    this.links = new Map();
    this.loaded = false;
  }
  load() {
    if (this.loaded) return;
    this.loaded = true;
    if (!fs.existsSync(this.file)) return;
    try {
      const stat = fs.lstatSync(this.file);
      if (!stat.isFile() || stat.size > 2097152) return;
      for (const item of JSON.parse(fs.readFileSync(this.file, 'utf8'))) {
        if (/^\d{5,12}$/.test(item.id) && identity(item.url) && typeof item.release === 'string')
          this.links.set(item.id + ':' + identity(item.url), item);
      }
    } catch (_) {
      this.log('技能特效：忽略不可读的资源索引');
    }
  }
  remove(id) {
    const old = this.states.get(id);
    this.states.delete(id);
    clearTimeout(old?.retryTimer);
    old?.job?.cancel?.();
    old?.resume?.();
  }
  reset() {
    for (const id of this.states.keys()) this.remove(id);
  }
  previous(release, roster) {
    this.load();
    return [...this.links.values()]
      .filter((item) => item.release === release && roster.has(item.id))
      .map((item) => ({
        key: identity(item.url),
        url: item.url,
        priority: item.priority,
        release,
        owners: [roster.get(item.id)],
      }));
  }
  remember(jobs) {
    this.load();
    let changed = false;
    for (const job of jobs) {
      if (!identity(job.url) || identity(job.url) !== job.key) continue;
      for (const { id } of job.owners) {
        if (!/^\d{5,12}$/.test(id)) continue;
        const key = id + ':' + job.key;
        const old = this.links.get(key);
        if (old?.url === job.url && old.release === job.release && old.priority === job.priority) continue;
        this.links.delete(key);
        this.links.set(key, { id, release: job.release, url: job.url, priority: job.priority });
        changed = true;
      }
    }
    if (!changed) return;
    while (this.links.size > 2400) this.links.delete(this.links.keys().next().value);
    try {
      atomicWrite(this.file, JSON.stringify([...this.links.values()]));
    } catch (_) {
      this.log('技能特效：资源索引未写入');
    }
  }
  // One timer per tab, not per file. A new fight can re-arm exhausted retries.
  scheduleRetry(id, state) {
    const delays = [2000, 10000, 30000];
    const limit = this.settings.get('animationRetries') ?? delays.length;
    if (!state.failures.size || state.round >= limit || this.states.get(id) !== state) return;
    state.retryTimer = setTimeout(() => {
      state.retryTimer = null;
      state.round++;
      void this.run(id, state.session, state);
    }, delays[state.round]);
    state.retryTimer.unref?.();
  }
  update(id, session, jobs) {
    const targets = new Set(
      jobs
        .filter((j) => identity(j.url) && identity(j.url) === j.key)
        .sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2))
        .map((j) => j.url)
        .slice(0, 160)
    );
    const old = this.states.get(id);
    if (old && old.targets.size === targets.size && [...targets].every((url) => old.targets.has(url))) return;
    const ready = new Set([...targets].filter((url) => old?.ready.has(url)));
    this.remove(id);
    const state = {
      targets,
      ready,
      session,
      round: 0,
      fighting: false,
      failures: new Set(),
      hits: 0,
      retries: 0,
      pending: 0,
      flashReady: 0,
    };
    this.states.set(id, state);
    return this.run(id, session, state);
  }
  async run(id, session, state) {
    const queue = [...state.targets].filter((url) => !state.ready.has(url));
    state.running = true;
    state.failures.clear();
    while (queue.length && this.states.get(id) === state) {
      const url = queue.shift();
      if (state.ready.has(url)) continue;
      state.job = {};
      try {
        await this.read(session, url, state.job, id);
        if (this.states.get(id) !== state) return;
        state.ready.add(url);
      } catch (error) {
        if (this.states.get(id) !== state) return;
        if (state.ready.has(url)) continue;
        state.failures.add(url);
        if (state.round >= (this.settings.get('animationRetries') ?? 3)) {
          this.log('技能特效：未准备 ' + path.basename(url) + ' ' + error.message);
        }
      } finally {
        state.job = null;
      }
      const delay = this.settings.get('animationIntervalMS');
      if (queue.length && delay)
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, delay);
          state.resume = () => {
            clearTimeout(timer);
            resolve();
          };
        });
    }
    state.running = false;
    this.scheduleRetry(id, state);
    if (state.targets.size && this.states.get(id) === state)
      this.log('技能特效：已准备 ' + state.ready.size + '/' + state.targets.size + ' 项');
  }
  flash(id, health) {
    const state = this.states.get(id);
    if (!state) return;
    if (!health) {
      state.fighting = false;
      state.pending = state.flashReady = 0;
      return;
    }
    const { pending, ready, retried } = health;
    if (![pending, ready, retried].every((v) => Number.isInteger(v) && v >= 0 && v <= 128)) return;
    if (
      !state.fighting &&
      state.failures.size &&
      !state.running &&
      !state.retryTimer &&
      (this.settings.get('animationRetries') ?? 3) > 0
    ) {
      state.round = 0;
      this.scheduleRetry(id, state);
    }
    state.fighting = true;
    if (state.pending !== pending || state.flashReady !== ready || retried)
      this.log('技能特效：Flash 已就绪 ' + ready + '，等待 ' + pending + '，补请求 ' + retried);
    state.pending = pending;
    state.flashReady = ready;
    state.retries += retried;
  }
  observe(details) {
    const state = this.states.get(details.webContentsId);
    if (!state || !state.targets.has(details.url)) return;
    if (details.statusCode === 200) {
      state.failures.delete(details.url);
      state.ready.add(details.url);
    }
    if (details.fromCache && details.statusCode === 200) state.hits++;
    if (details.statusCode !== 200 && details.error !== 'net::OK')
      this.log(
        '技能特效：游戏读取异常 ' + path.basename(details.url) + ' ' + (details.error || details.statusCode)
      );
  }
  summary() {
    const totals = { ready: 0, count: 0, failed: 0, hits: 0, retries: 0, pending: 0, flashReady: 0 };
    for (const state of this.states.values()) {
      totals.ready += state.ready.size;
      totals.count += state.targets.size;
      totals.failed += state.failures.size;
      for (const k of ['hits', 'retries', 'pending', 'flashReady']) totals[k] += state[k];
    }
    return totals;
  }
}
module.exports = { EffectAssist, prime, identity };
