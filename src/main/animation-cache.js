'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { Transform, pipeline } = require('stream');
const pump = require('util').promisify(pipeline);
const { parseAsset, resolveCurrent, assetPattern, patterns } = require('./battle-assets');
const MB = 1024 * 1024;
const validId = (id) => /^(?:shared|\d{5,12})$/.test(id);
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
function download(url, job) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'Accept-Encoding': 'identity' } }, resolve);
    job.cancel = () => req.destroy(new Error('cancelled'));
    req.setTimeout(10000, job.cancel);
    req.on('error', reject);
  });
}
class AnimationCache {
  constructor(root, settings, log, fetch = download) {
    this.dir = path.join(root, 'media', 'animations');
    this.index = path.join(this.dir, 'index.json');
    this.settings = settings;
    this.log = log;
    this.assist = new (require('./effect-assist').EffectAssist)(this.dir, settings, log);
    this.fetch = fetch;
    this.records = new Map();
    this.pins = new Set();
    this.clients = new Map();
    this.queue = new Map();
    this.hot = new Map();
    this.memory = this.used = this.hits = this.saves = this.errors = 0;
    this.closed = false;
    this.timer = null;
    this.generation = 0;
  }
  get enabled() {
    return !this.closed && this.settings.get('animationCache');
  }
  get focus() {
    return !this.closed && !this.enabled && this.settings.get('animationAssist');
  }
  get cap() {
    return this.settings.get('animationLimitMB') * MB;
  }
  safe() {
    for (const dir of [path.dirname(this.dir), this.dir]) {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.lstatSync(dir).isSymbolicLink() || fs.realpathSync(dir).toLowerCase() !== dir.toLowerCase())
        throw new Error('动画缓存目录不能使用链接');
    }
  }
  file(item) {
    return path.join(this.dir, item.hash + '.swf');
  }
  load() {
    if (this.loaded) return;
    this.safe();
    if (fs.existsSync(this.index)) {
      if (fs.lstatSync(this.index).isSymbolicLink()) throw new Error('缓存索引无效');
      const data = JSON.parse(fs.readFileSync(this.index, 'utf8'));
      for (const id of data.pins || []) if (validId(id)) this.pins.add(id);
      for (const item of data.items) {
        const parsed = parseAsset(item.url);
        if (
          !parsed ||
          item.key !== parsed.key ||
          !/^[0-9a-f]{64}$/.test(item.hash) ||
          !Array.isArray(item.owners) ||
          !item.owners.every((o) => validId(o.id))
        )
          continue;
        const file = this.file(item);
        if (!fs.existsSync(file)) continue;
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        this.records.set(item.key, item);
      }
    }
    this.recount();
    // Only remove staging files created by interrupted downloads.
    for (const file of fs.readdirSync(this.dir)) {
      if (/^[0-9a-f]{24}\.part$/.test(file)) fs.unlinkSync(path.join(this.dir, file));
    }
    this.loaded = true;
  }
  recount() {
    const sizes = new Map();
    for (const item of this.records.values()) sizes.set(item.hash, item.size);
    this.used = [...sizes.values()].reduce((a, b) => a + b, 0);
  }
  persist() {
    this.safe();
    const tmp = this.index + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ pins: [...this.pins], items: [...this.records.values()] }), {
      flag: 'wx',
    });
    fs.renameSync(tmp, this.index);
    this.recount();
  }
  attach(controller) {
    const state = { controller, roster: new Map(), wanted: new Map(), seen: new Map(), key: '' };
    const id = controller.contents.id;
    this.clients.set(id, state);
    controller.contents.once('destroyed', () => {
      this.assist.remove(id);
      this.clients.delete(id);
      this.prune();
      if (!this.clients.size) this.reset();
    });
    this.start();
    return state;
  }
  start() {
    if (!(this.enabled || this.focus) || !this.clients.size || this.timer) return;
    const scan = this.settings.get('animationScanMS');
    const cadence = this.focus ? this.settings.get('animationHealthMS') || 1000 : scan;
    this.timer = setInterval(() => this.tick(), cadence);
    this.tick();
  }
  reset() {
    this.assist.reset();
    clearInterval(this.timer);
    this.wake?.();
    this.timer = null;
    this.generation++;
    this.queue.clear();
    this.hot.clear();
    this.memory = 0;
    if (this.running) this.running.cancel?.();
    for (const state of this.clients.values()) {
      state.nextScan = 0;
      state.key = '';
      state.wanted.clear();
      state.roster.clear();
      state.seen.clear();
      state.status = '';
    }
  }
  stop() {
    this.closed = true;
    this.reset();
  }
  configure() {
    this.reset();
    for (const state of this.clients.values()) state.controller.resource?.setAnimationEnabled(this.enabled);
    this.start();
  }
  report(state, status) {
    if (state.status === status) return;
    state.status = status;
    this.log('战斗缓存：' + status);
  }
  async tick() {
    if (!(this.enabled || this.focus) || this.polling) return;
    this.polling = true;
    const generation = this.generation;
    try {
      this.load();
      for (const [id, state] of this.clients) {
        const c = state.controller;
        if (!c.loginConfirmed || c.stopped || !c.readyContexts.size) {
          this.assist.remove(id);
          this.report(state, c.loginConfirmed ? '等待游戏画面就绪' : '等待登录确认');
          state.key = '';
          state.roster.clear();
          state.wanted.clear();
          state.seen.clear();
          continue;
        }
        if (this.focus && state.key && !state.uncertain && Date.now() < state.nextScan) {
          const check = await c.battleReplays.call('effectHealth', state.key).catch(() => null);
          if (generation !== this.generation) return;
          if (this.clients.get(id) !== state || c.stopped || !c.loginConfirmed) continue;
          if (check?.status === 'same') {
            this.assist.flash(id, check.health);
            continue;
          }
        }
        const now = Date.now(),
          scan = this.settings.get('animationScanMS');
        // Carry fractional intervals (e.g. 4.5s over 1s ticks) without accumulating drift.
        state.nextScan = state.nextScan && now - state.nextScan < scan ? state.nextScan + scan : now + scan;
        state.uncertain = true;
        const result = await c.battleReplays
          .call(this.focus ? 'effectAssist' : 'animationRoster', state.key)
          .catch(() => null);
        if (generation !== this.generation) return;
        if (c.stopped || !c.loginConfirmed || this.clients.get(id) !== state) continue;
        if (!result) {
          this.report(state, '暂时无法读取阵容，将自动重试');
          continue;
        }
        if (result.status === 'same') {
          state.uncertain = false;
          if (this.focus) this.assist.flash(id, result.health);
          continue;
        }
        if (result.status === 'ok' && Array.isArray(result.rows)) {
          this.update(state, result);
          state.uncertain = false;
        } else if (result.status === 'waiting') {
          this.assist.remove(id);
          this.report(state, result.stage === 'model' ? '等待角色资料' : '等待普通阵容上阵信息');
          state.key = '';
          state.roster.clear();
          state.wanted.clear();
        } else
          this.report(
            state,
            result.status === 'unsupported' ? '阵容接口未就绪，请刷新游戏标签' : '阵容读取失败，将自动重试'
          );
      }
      this.prune();
    } catch (_) {
      this.log('战斗缓存：读取失败，保留原游戏加载方式');
    } finally {
      this.polling = false;
    }
  }
  update(state, result) {
    const roster = new Map(),
      wanted = new Map();
    for (const row of result.rows.slice(0, 12)) {
      if (
        !validId(row.id) ||
        !Array.isArray(row.files) ||
        (row.id === 'shared' && !this.settings.get('animationShared'))
      )
        continue;
      const owner = { id: String(row.id), name: String(row.name || row.id).slice(0, 48) };
      roster.set(owner.id, owner);
      for (const file of row.files.slice(0, 400)) {
        if (
          !file ||
          !assetPattern.test(file.path) ||
          file.path.startsWith('assets/battle/share/') !== (owner.id === 'shared')
        )
          continue;
        if (
          !this.focus &&
          !this.settings.get('animationEffects') &&
          file.path.startsWith('assets/battle/effect/')
        )
          continue;
        const asset = resolveCurrent(
          file,
          result.version,
          state.seen.get(file.path),
          this.records.get(file.path)
        );
        const entry = wanted.get(file.path) || { key: file.path, owners: [], release: result.version };
        if (asset) Object.assign(entry, asset);
        entry.priority = Math.min(entry.priority ?? 2, [0, 1, 2].includes(file.priority) ? file.priority : 2);
        if (Number.isSafeInteger(file.bytes) && file.bytes > 0) entry.expected = file.bytes;
        if (!entry.owners.some((o) => o.id === owner.id)) entry.owners.push(owner);
        wanted.set(file.path, entry);
      }
    }
    // Before battle configuration becomes available reuse previously verified links only for this release.
    if (!result.skillReady)
      for (const item of this.records.values()) {
        if (
          !this.focus &&
          !this.settings.get('animationEffects') &&
          item.key.startsWith('assets/battle/effect/')
        )
          continue;
        if (item.release !== result.version || wanted.has(item.key)) continue;
        const owners = item.owners.filter((o) => roster.has(o.id));
        if (owners.length) wanted.set(item.key, { ...parseAsset(item.url), owners, release: result.version });
      }
    if (this.focus && !result.skillReady) {
      for (const item of this.assist.previous(result.version, roster)) {
        const old = wanted.get(item.key);
        if (!old || old.url === item.url) wanted.set(item.key, item);
      }
    }
    if (state.release !== result.version) state.seen.clear();
    state.release = result.version;
    state.key = result.key;
    state.roster = roster;
    state.wanted = wanted;
    this.prune();
    const jobs = [...wanted.values()].filter((j) => j.url);
    if (this.focus) {
      const targets = jobs.filter((j) => j.key.startsWith('assets/battle/effect/'));
      this.assist.update(state.controller.contents.id, state.controller.contents.session, targets);
      if (result.skillReady) this.assist.remember(targets);
      this.report(
        state,
        '己方 ' +
          [...roster.keys()].filter((k) => k !== 'shared').length +
          ' 人' +
          (result.skillReady
            ? ' · 已解析技能配置'
            : targets.length
              ? ' · 复用同版本资源索引'
              : ' · 等待首次战斗配置')
      );
      return;
    }
    const priority = this.settings.get('animationPriority');
    const rank = (j) =>
      priority === 'small'
        ? j.expected || Number.MAX_SAFE_INTEGER
        : j.key.includes('/' + priority + '/')
          ? 0
          : j.key.includes('/share/')
            ? 2
            : 1;
    jobs.sort((a, b) => rank(a) - rank(b));
    this.report(
      state,
      '己方 ' +
        [...roster.keys()].filter((k) => k !== 'shared').length +
        ' 人，已定位 ' +
        jobs.length +
        ' / ' +
        wanted.size +
        ' 项' +
        (!result.skillReady && this.settings.get('animationEffects') ? '，等待技能配置' : '')
    );
    for (const job of jobs) this.enqueue(job);
  }
  observe(details) {
    if (this.focus) this.assist.observe(details);
    if (!(this.enabled || this.focus) || details.statusCode !== 200 || details.method !== 'GET') return;
    const asset = parseAsset(details.url),
      state = this.clients.get(details.webContentsId);
    if (!asset || !state) return;
    if (!state.release || !state.key || state.uncertain) return;
    const job = state.wanted.get(asset.key);
    if (!job || (job.url && job.url !== asset.url)) return;
    state.seen.set(asset.key, { release: state.release, url: asset.url });
    if (this.focus) {
      if (job.url !== asset.url && asset.key.startsWith('assets/battle/effect/')) {
        const updated = { ...job, ...asset };
        state.wanted.set(asset.key, updated);
        this.assist.remember([updated]);
        this.assist.update(details.webContentsId, state.controller.contents.session, [
          ...state.wanted.values(),
        ]);
      }
      return;
    }
    if (job.url === asset.url) {
      if (
        (this.records.get(asset.key)?.url !== job.url || this.records.get(asset.key)?.invalid) &&
        !job.retried
      ) {
        job.retried = true;
        this.enqueue(job);
      }
      return;
    }
    const updated = { ...job, ...asset, expected: 0 };
    state.wanted.set(asset.key, updated);
    this.enqueue(updated);
  }
  active(job) {
    return (
      this.enabled &&
      !job.cancelled &&
      [...this.clients.values()].some((s) => s.wanted.get(job.key)?.url === job.url)
    );
  }
  prune() {
    for (const [url, job] of this.queue) if (!this.active(job)) this.queue.delete(url);
    for (const [url, value] of this.hot) if (!this.active(value)) this.evict(url);
    if (this.running && !this.active(this.running)) this.running.cancel?.();
  }
  enqueue(job) {
    if (
      !this.active(job) ||
      (this.running?.url === job.url && this.running.generation === this.generation) ||
      this.queue.has(job.url)
    )
      return;
    this.queue.set(job.url, { ...job, generation: this.generation });
    this.drain();
  }
  async drain() {
    if (this.running || !this.enabled) return;
    while (this.queue.size && this.enabled) {
      const job = this.queue.values().next().value;
      this.queue.delete(job.url);
      this.running = job;
      try {
        if (this.active(job)) await this.prepare(job);
      } catch (_) {
        if (this.active(job) && job.generation === this.generation) {
          this.errors++;
          this.log('战斗缓存：未能准备 ' + path.basename(job.key) + '，使用游戏原资源');
        }
      } finally {
        const delay = this.settings.get('animationIntervalMS');
        if (job.downloaded && delay && this.queue.size && job.generation === this.generation) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, delay);
            this.wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          this.wake = null;
        }
        this.running = null;
      }
    }
  }
  evict(url) {
    const item = this.hot.get(url);
    if (item) {
      this.memory -= item.body.length;
      this.hot.delete(url);
    }
  }
  async read(item) {
    const file = this.file(item);
    const stat = await fs.promises.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== item.size || stat.size > 32 * MB)
      throw Error('size');
    const bytes = await fs.promises.readFile(file);
    if (digest(bytes) !== item.hash) throw Error('digest');
    return bytes.toString('base64');
  }
  async warm(item, job) {
    if (
      !this.settings.get('animationPreload') ||
      this.hot.has(item.url) ||
      this.memory + Math.ceil(item.size / 3) * 4 > (this.runtimeCap??this.settings.get('animationMemoryMB') * MB)
    )
      return;
    const body = await this.read(item);
    if (this.active(job) && job.generation === this.generation && !this.hot.has(item.url) && this.memory+body.length<=(this.runtimeCap??this.settings.get("animationMemoryMB")*MB)) {
      this.hot.set(item.url, { url: item.url, key: item.key, body });
      this.memory += body.length;
    }
  }
  async prepare(job) {
    const old = this.records.get(job.key);
    if (old && !old.invalid && old.url === job.url && (!job.expected || old.size === job.expected)) {
      try {
        await this.warm(old, job);
        if (job.generation !== this.generation) return;
        const owners = this.mergeOwners(old, job);
        if (old.owners.length !== owners.length || old.release !== job.release) {
          old.owners = owners;
          old.release = job.release;
          this.persist();
        }
        return;
      } catch (_) {
        /* re-fetch corrupt or missing content */
      }
    }
    if (this.used >= this.cap && !old) return;
    if (job.expected && job.expected + this.used - (old?.size || 0) > this.cap) return;
    job.downloaded = true;
    const res = await this.fetch(job.url, job);
    const size = Number(res.headers['content-length']);
    if (
      res.statusCode !== 200 ||
      !Number.isSafeInteger(size) ||
      size < 8 ||
      size > 32 * MB ||
      (job.expected && size !== job.expected) ||
      !this.active(job) ||
      this.generation !== job.generation
    ) {
      res.destroy();
      throw Error('invalid response');
    }
    if (this.used + size - (old?.size || 0) > this.cap) {
      res.destroy();
      return;
    }
    const temp = path.join(this.dir, crypto.randomBytes(12).toString('hex') + '.part');
    const hash = crypto.createHash('sha256');
    let count = 0,
      header = Buffer.alloc(0);
    const check = new Transform({
      transform(chunk, _, next) {
        count += chunk.length;
        if (count > size) return next(Error('size'));
        if (header.length < 8) header = Buffer.concat([header, chunk.slice(0, 8 - header.length)]);
        hash.update(chunk);
        next(null, chunk);
      },
    });
    try {
      await pump(res, check, fs.createWriteStream(temp, { flags: 'wx' }));
      if (count !== size || !/^[CFZ]WS$/.test(header.toString('latin1', 0, 3))) throw Error('invalid SWF');
      if (!this.active(job) || this.generation !== job.generation) return;
      const item = {
        key: job.key,
        url: job.url,
        hash: hash.digest('hex'),
        size,
        release: job.release,
        owners: this.mergeOwners(old, job),
        time: Date.now(),
      };
      if (this.used + size - (old && !this.shared(old) ? old.size : 0) > this.cap) return;
      this.safe();
      fs.renameSync(temp, this.file(item));
      this.records.set(item.key, item);
      try {
        this.persist();
      } catch (error) {
        if (old) this.records.set(old.key, old);
        else this.records.delete(item.key);
        throw error;
      }
      if (old) {
        this.evict(old.url);
        this.discard(old);
      }
      this.saves++;
      this.log('战斗缓存：' + (old ? '已更新 ' : '已保存 ') + path.basename(item.key));
      await this.warm(item, job);
    } finally {
      await fs.promises.unlink(temp).catch(() => {});
    }
  }
  mergeOwners(old, job) {
    const owners = new Map((old?.owners || []).map((o) => [o.id, o]));
    for (const state of this.clients.values()) {
      for (const owner of state.wanted.get(job.key)?.owners || []) owners.set(owner.id, owner);
    }
    return [...owners.values()];
  }
  shared(item) {
    return [...this.records.values()].some((i) => i !== item && i.hash === item.hash);
  }
  discard(item) {
    if (![...this.records.values()].some((i) => i.hash === item.hash) && fs.existsSync(this.file(item)))
      fs.unlinkSync(this.file(item));
  }
  async lookup(id, url) {
    const asset = parseAsset(url);
    if (!this.enabled || !asset || this.clients.get(id)?.wanted.get(asset.key)?.url !== url) return null;
    const item = this.records.get(asset.key);
    if (!item || item.invalid || item.url !== url) return null;
    const expected = this.clients.get(id).wanted.get(asset.key).expected;
    if (expected && item.size !== expected) return null;
    const warm = this.hot.get(url);
    if (warm) return warm.body;
    // No waiting for a download or prefetch. A cold disk read has a short deadline.
    if (this.cold || item.size > 8 * MB || this.running?.url === url) return null;
    this.cold = true;
    const generation = this.generation;
    const read = this.read(item)
      .catch(() => {
        if (this.records.get(item.key) === item) item.invalid = true;
        return null;
      })
      .finally(() => {
        this.cold = false;
      });
    const body = await Promise.race([read, new Promise((resolve) => setTimeout(() => resolve(null), 35))]);
    return generation === this.generation && this.active(item) ? body : null;
  }
  list() {
    this.load();
    const current = new Map();
    const waiting = [...this.clients.values()].some((state) => {
      const c = state.controller;
      if (c && (c.stopped || !c.loginConfirmed)) return false;
      return state.uncertain || !state.key || ![...state.roster.keys()].some((id) => id !== 'shared');
    });
    for (const state of this.clients.values()) {
      if (state.controller && (!state.controller.loginConfirmed || state.controller.stopped)) continue;
      for (const [id, o] of state.roster) current.set(id, o);
    }
    const groups = new Map();
    const group = (o) => {
      if (!groups.has(o.id))
        groups.set(o.id, {
          ...o,
          active: current.has(o.id),
          locked: this.pins.has(o.id),
          size: 0,
          files: [],
        });
      return groups.get(o.id);
    };
    for (const o of current.values()) group(o);
    for (const item of this.records.values())
      for (const owner of item.owners) {
        const row = group(owner);
        row.size += item.size;
        row.files.push({ key: item.key, size: item.size, build: parseAsset(item.url).build });
      }
    const status = [...new Set([...this.clients.values()].map((s) => s.status).filter(Boolean))].join(' · ');
    return {
      status,
      assist: this.assist.summary(),
      memory: this.memory,
      groups: [...groups.values()],
      used: this.used,
      cap: this.cap,
      hot: this.hot.size,
      hits: this.hits,
      saves: this.saves,
      errors: this.errors,
      pending: this.queue.size + (this.running ? 1 : 0),
      ready: !waiting && [...current.keys()].some((id) => id !== 'shared'),
    };
  }
  removalPlan(info, action, id) {
    if (
      !['clear', 'unused', 'delete'].includes(action) ||
      (action === 'delete' && !info.groups.some((g) => g.id === id && !g.locked))
    ) {
      throw Error('无效的清理请求');
    }
    if (action === 'unused' && !info.ready) throw Error('请等待所有已登录账号完成阵容识别');
    const remove = new Set(
      info.groups
        .filter(
          (g) =>
            !g.locked &&
            (action === 'clear' ||
              (action === 'delete' && g.id === id) ||
              (action === 'unused' && !g.active && g.id !== 'shared'))
        )
        .map((g) => g.id)
    );
    const retained = new Set(),
      files = new Map(),
      changes = [];
    for (const item of this.records.values()) {
      const affected = item.owners.filter((o) => remove.has(o.id));
      if (affected.length) changes.push([item.key, item.hash, affected.map((o) => o.id)]);
      if (affected.length && affected.length === item.owners.length) files.set(item.hash, item.size);
      else retained.add(item.hash);
    }
    for (const hash of retained) files.delete(hash);
    const bytes = [...files.values()].reduce((total, n) => total + n, 0);
    const token = digest(JSON.stringify([action, id, changes, [...files]]));
    return { remove, preview: { token, bytes, count: files.size, entries: changes.length } };
  }
  manage(action, id, token) {
    const info = this.list();
    if (action === 'list') return info;
    const selected = info.groups.find((g) => g.id === id);
    if (action === 'pin' && selected) {
      if (selected.locked) this.pins.delete(id);
      else this.pins.add(id);
      try {
        this.persist();
      } catch (error) {
        if (selected.locked) this.pins.add(id);
        else this.pins.delete(id);
        throw error;
      }
      return this.list();
    }
    if (action === 'preview') return this.removalPlan(info, id?.action, id?.id).preview;
    const { remove, preview } = this.removalPlan(info, action, id);
    if (token !== undefined && token !== preview.token) throw Error('缓存或阵容已变化，请重新确认');
    if (!preview.entries && action !== 'clear') return info;
    const before = this.records,
      removed = [];
    const next = new Map();
    for (const item of before.values()) {
      const owners = item.owners.filter((o) => !remove.has(o.id));
      if (!owners.length) removed.push(item);
      else next.set(item.key, owners.length === item.owners.length ? item : { ...item, owners });
    }
    this.records = next;
    try {
      this.persist();
    } catch (error) {
      this.records = before;
      throw error;
    }
    for (const [url, job] of this.queue) {
      if (job.owners.every((owner) => remove.has(owner.id))) this.queue.delete(url);
    }
    if (this.running?.owners.every((owner) => remove.has(owner.id))) {
      this.running.cancelled = true;
      this.running.cancel?.();
    }
    for (const item of removed) {
      this.evict(item.url);
      this.discard(item);
    }
    return this.list();
  }
}
module.exports = { AnimationCache, parseAsset, patterns };
