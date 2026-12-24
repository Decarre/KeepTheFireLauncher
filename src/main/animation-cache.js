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
    this.assist.read = this.prepareEffect.bind(this);
    this.prime = require('./effect-assist').prime;
    this.pendingEffects = new Map();
    this.reads = new Map();
    this.earlyHits = this.notReady = 0;
    this.misses = this.deferred = this.hotReads = this.diskReads = 0;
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
    return !this.closed && !this.suspended && this.settings.get('animationCache');
  }
  get focus() {
    return !this.closed && !this.suspended && !this.enabled && this.settings.get('animationAssist');
  }
  get serving() {
    return this.enabled || (this.focus && 'effects');
  }
  async prepareEffect(session, url, request, id) {
    const key = parseAsset(url)?.key;
    const state = this.clients.get(id);
    const target = state?.wanted.get(key);
    if (!this.focus || !key?.startsWith('assets/battle/effect/') || target?.url !== url) throw Error('stale');
    const job = { ...target, generation: this.generation, client:id, epoch:state.epoch };
    const old = this.records.get(key);
    if (old && !old.invalid && old.url === url && old.release === target.release &&
        (!target.expected || target.expected === old.size) && old.size <= 8 * MB) {
      try {
        if (!this.hot.has(url)) {
          // Cold reads are verified on demand when the working set is full.
          if (!this.settings.get('animationPreload') || this.memory + 4 * Math.ceil(old.size / 3) >
              (this.runtimeCap ?? this.settings.get('animationMemoryMB') * MB)) return;
          const body = await this.readOnce(old);
          if (!this.active(job) || job.generation !== this.generation) return;
          this.keepHot(old, body);
        }
        const owners = this.mergeOwners(old, job);
        if (owners.length !== old.owners.length) { old.owners = owners; this.persist(); }
        return;
      } catch (_) { old.invalid = true; this.evict(url); }
    }
    // Share one in-flight response per exact URL, never wait in the game request path.
    const pending = this.pendingEffects.get(url);
    if (pending) {
      try { await pending; } catch (_) { /* The original owner may have closed. */ }
      if (!this.active(job) || job.generation !== this.generation) return;
      const item=this.records.get(key);
      if(item && !item.invalid && item.url===url && item.release===job.release)return;
      if(this.pendingEffects.get(url)!==pending) return this.prepareEffect(session,url,request,id);
      return;
    }
    const work = this.captureEffect(session, job, request);
    this.pendingEffects.set(url, work);
    try { await work; }
    finally { if (this.pendingEffects.get(url) === work) this.pendingEffects.delete(url); }
  }
  async captureEffect(session, job, request) {
    const free = require('os').freemem();
    request.limit = Math.min(free < 1024 * MB ? MB : 8 * MB, this.cap - this.used);
    if (!this.critical && request.limit > 0 && this.pendingEffects.size < 2) request.chunks = [];
    const size = await this.prime(session, job.url, request);
    if (!this.active(job) || job.generation !== this.generation) return;
    if (!request.chunks) { this.deferred++; return; }
    const res = require('stream').Readable.from(request.chunks);
    request.chunks = null;
    res.statusCode = 200;
    res.headers = { 'content-length': size };
    try { await this.prepare(job, res); }
    catch (_) { this.errors++; this.log('技能特效：本地保存失败，继续使用游戏加载'); }
  }
  keepHot(item, body) {
    if (this.settings.get('animationPreload') && !this.hot.has(item.url) &&
        this.memory + body.length <= (this.runtimeCap ?? this.settings.get('animationMemoryMB') * MB)) {
      this.hot.set(item.url, { url: item.url, key: item.key, body });
      this.memory += body.length;
    }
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
  attach(controller, scope) {
    const state = { controller, roster: new Map(), wanted: new Map(), seen: new Map(), key: '' };
    const id = controller.contents.id;
    this.clients.set(id, state);
    const release = reason => {
      if (this.clients.get(id)!==state) return;
      state.epoch=(state.epoch||0)+1;
      this.assist.remove(id);
      state.seen.clear(); state.roster.clear(); state.wanted.clear();
      state.early=false;
      state.context=undefined;
      state.uncertain=true;
      state.key=state.status=state.rosterStatus=state.release='';
      state.nextScan=state.retryAt=state.waitCount=0;
      if(reason==='close') this.clients.delete(id);
      this.prune();
      if(!this.clients.size) this.reset();
    };
    if(scope) scope.onReset(release);
    else controller.contents.once('destroyed',()=>release('close'));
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
    this.pendingEffects.clear();
    clearInterval(this.timer);
    this.wake?.();
    this.timer = null;
    this.generation++;
    this.queue.clear();
    this.hot.clear();
    this.memory = 0;
    if (this.running) this.running.cancel?.();
    for (const state of this.clients.values()) {
      state.nextScan = state.retryAt = state.waitCount = 0;
      state.key = '';
      state.early=false;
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
    for (const state of this.clients.values()) state.controller.resource?.setAnimationEnabled(this.serving);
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
        // A tab can finish reloading between ticks. Never reuse the former page's roster.
        const context = c.readyContexts.size === 1 ? c.readyContexts.values().next().value : undefined;
        if (!c.loginConfirmed || c.stopped || context === undefined || state.context !== context) {
          state.epoch=(state.epoch||0)+1;
          state.early=false;
          state.context = context;
          state.rosterStatus = '';
          this.assist.remove(id);
          state.retryAt = state.waitCount = state.nextScan = 0;

          state.key = '';
          state.roster.clear();
          state.wanted.clear();
          state.seen.clear();
          if (!c.loginConfirmed || c.stopped || context === undefined) {
            this.report(state, c.loginConfirmed ? '等待唯一游戏画面就绪' : '等待登录确认');
            continue;
          }
        }
        const epoch=state.epoch;
        if (state.retryAt && Date.now() < state.retryAt) continue;
        if (this.focus && state.key && !state.uncertain && Date.now() < state.nextScan) {
          const check = await c.battleReplays.call('effectHealth', state.key).catch(() => null);
          if (generation !== this.generation) return;
          if (epoch!==state.epoch) continue;
          if (this.clients.get(id) !== state || c.stopped || !c.loginConfirmed ||
              c.readyContexts.size !== 1 || !c.readyContexts.has(context)) continue;
          if (check?.status === 'same') {
            this.assist.flash(id, check.health);
            continue;
          }
        }
        const now = Date.now(),
          scan = this.settings.get('animationScanMS');
        // Carry fractional intervals (e.g. 4.5s over 1s ticks) without accumulating drift.
        state.nextScan = state.nextScan && now >= state.nextScan && now - state.nextScan < scan ? state.nextScan + scan : now + scan;
        state.uncertain = true;
        const result = await c.battleReplays
          .call(this.focus ? 'effectAssist' : 'animationRoster', state.key)
          .catch(() => null);
        if (generation !== this.generation) return;
        if (epoch!==state.epoch) continue;
        if (c.stopped || !c.loginConfirmed || this.clients.get(id) !== state ||
              c.readyContexts.size !== 1 || !c.readyContexts.has(context)) continue;
        if (!result || !['same', 'ok'].includes(result.status)) {
          state.waitCount = Math.min(4, (state.waitCount || 0) + 1);
          state.retryAt = Date.now() + (result?.status==='waiting' && state.early ? 2000 :
            Math.min(10000, 1000 * 2 ** state.waitCount));
          state.nextScan = 0;
        } else {
          state.retryAt = state.waitCount = 0;
        }
        if(state.early && (!result || !['same','ok','waiting'].includes(result.status))){
          state.early=false;state.wanted.clear();state.release='';
        }
        if (!result) {
          this.report(state, '暂时无法读取阵容，将自动重试');
          continue;
        }
        if (result.status === 'same') {
          if (state.rosterStatus) this.report(state, state.rosterStatus);
          state.uncertain = false;
          if (this.focus) this.assist.flash(id, result.health);
          continue;
        }
        if (result.status === 'ok' && Array.isArray(result.rows)) {
          this.update(state, result);
          state.rosterStatus = state.status;
          state.uncertain = false;
        } else if (result.status === 'waiting') {
          this.assist.remove(id);
          this.report(state, result.stage === 'model' ? '等待角色资料' :
            result.stage === 'members' ? '已读取阵位，等待忍者资料' : '等待己方阵容，自动重查中');
          state.key = '';
          state.roster.clear();
          this.prepareKnown(id,state,result.version);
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
  // Only local, verified assets for the release reported by the current Flash context.
  // Never guess the roster, substitute another build or fetch files during this phase.
  prepareKnown(id,state,version) {
    if (!this.focus || !/^NarutoBeta[\w.]{1,48}$/.test(version || '')) {
      state.early=false;
      state.wanted.clear();
      return;
    }
    if(state.early && state.release===version){ state.uncertain=false; return; }
    const known=new Map();
    for(const item of this.records.values()){
      if(item.release!==version || item.invalid || !item.key.startsWith('assets/battle/effect/') ||
         item.size>8*MB || item.size<8 || parseAsset(item.url)?.key!==item.key)continue;
      known.set(item.key,{key:item.key,url:item.url,release:version,expected:item.size,owners:item.owners});
    }
    state.release=version;
    state.early=true;
    state.uncertain=false;
    state.wanted=known;
    if(!known.size || !this.settings.get('animationPreload') || this.critical)return;
    const generation=this.generation,epoch=state.epoch;
    const current=()=>this.clients.get(id)===state && state.epoch===epoch && state.wanted===known &&
      generation===this.generation && this.focus && !this.critical;
    const jobs=[...known.values()].sort((a,b)=>a.expected-b.expected).slice(0,64);
    const run=async()=>{
      for(const job of jobs){
        if(!current())return;
        const item=this.records.get(job.key);
        if(!item || item.invalid || item.url!==job.url || this.hot.has(item.url))continue;
        if(this.memory+4*Math.ceil(item.size/3)>(this.runtimeCap??this.settings.get('animationMemoryMB')*MB))break;
        try {
          const body=await this.readOnce(item);
          if(!current() || this.records.get(job.key)!==item || item.invalid)return;
          this.keepHot(item,body);
        } catch(_){ if(this.records.get(job.key)===item)item.invalid=true; }
        await new Promise(resolve=>setImmediate(resolve));
      }
    };
    state.warming=run().catch(()=>{this.errors++;});
  }
  update(state, result) {
    state.early=false;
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
    if (this.focus && (!result.skillReady || result.partial)) {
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
          (result.source === 'self' ? ' · 角色阵容' : '') +
          (result.partial ? ' · 等待完整忍者资料' : '') +
          (result.skillReady
            ? (targets.length ? ' · 已解析技能配置' : ' · 等待技能资源地址')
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
      (this.enabled || (this.focus && job.key.startsWith('assets/battle/effect/'))) &&
      !job.cancelled &&
      (job.client===undefined || (this.clients.has(job.client) &&
        this.clients.get(job.client).epoch===job.epoch &&
        this.clients.get(job.client).wanted.get(job.key)?.url===job.url)) &&
      [...this.clients.values()].some((s) => s.wanted.get(job.key)?.url === job.url)
    );
  }
  prune() {
    for (const [url, job] of this.queue) if (!this.active(job)) this.queue.delete(url);
    for (const [url, value] of this.hot) if (!this.active(value)) this.evict(url);
    if (this.running && !this.active(this.running)) this.running.cancel?.();
    if(!this.queue.size)this.wake?.();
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
  readOnce(item) {
    // One immutable disk read per indexed file. Each consumer still verifies its own epoch.
    const active=this.reads.get(item);
    if(active)return active;
    const task=this.read(item).finally(()=>{
      if(this.reads.get(item)===task)this.reads.delete(item);
    });
    this.reads.set(item,task);
    return task;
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
    const body = await this.readOnce(item);
    if (this.active(job) && job.generation === this.generation) this.keepHot(item, body);
  }
  async prepare(job, captured) {
    const old = this.records.get(job.key);
    if (!captured && old && !old.invalid && old.url === job.url && (!job.expected || old.size === job.expected)) {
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
    const res = captured || await this.fetch(job.url, job);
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
    const client = this.clients.get(id), epoch=client?.epoch;
    if (!this.serving || !asset || (this.focus && !asset.key.startsWith('assets/battle/effect/'))) return null;
    if(!client || client.wanted.get(asset.key)?.url!==url || (client.uncertain && !client.early)){
      this.notReady++;return null;
    }
    const item = this.records.get(asset.key);
    if (!item || item.invalid || item.url !== url || (this.focus && item.release !== client.release)) {
      this.misses++;
      return null;
    }
    const expected = this.clients.get(id).wanted.get(asset.key).expected;
    if (expected && item.size !== expected) return null;
    const warm = this.hot.get(url);
    if (warm) {
      this.hotReads++;
      if(client.early)this.earlyHits++;
      this.hot.delete(url); this.hot.set(url,warm);
      return warm.body;
    }
    // Share disk I/O only. Never wait for network traffic or hold a Flash request past the deadline.
    if ((!this.reads.has(item)&&this.reads.size>=(this.critical?1:2)) || (this.critical && item.size>MB) ||
        item.size>8*MB || this.running?.url===url) {this.deferred++;return null;}
    const generation=this.generation;
    let timer,body;
    try {
      body=await Promise.race([this.readOnce(item),new Promise(resolve=>{
        timer=setTimeout(()=>resolve(null),35);
      })]);
    } catch (_) {
      if(this.records.get(item.key)===item)item.invalid=true;
    } finally { clearTimeout(timer); }
    if (!body) { this.deferred++; return null; }
    if(generation !== this.generation || epoch!==client.epoch || !this.active(item) || this.clients.get(id)!==client ||
       (client.uncertain&&!client.early) || client.wanted.get(asset.key)?.url!==url || this.records.get(asset.key)!==item ||
       (this.focus && client.release!==item.release))return null;
    this.diskReads++;
    if(client.early)this.earlyHits++;
    this.keepHot(item,body);
    return body;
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
      pending: this.pendingEffects.size + this.queue.size + (this.running ? 1 : 0),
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
  async rescan() {
    for (const state of this.clients.values()) {
      state.retryAt = state.nextScan = 0;
    }
    await this.tick();
    return this.list();
  }
  manage(action, id, token) {
    if (action === 'rescan') return this.rescan();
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
    if (this.focus) this.generation++;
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
