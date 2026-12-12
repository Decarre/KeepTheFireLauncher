'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { pipeline, Transform } = require('stream');
const { promisify } = require('util');
const { execFile } = require('child_process');
const { VideoCache, videoKey } = require('./video-cache');
const origin = 'https://res.huoying.qq.com';
const maxFile = 64 * 1024 * 1024;

const diskName = /^(NarutoBeta[\w.]+)!([\w.-]+\.flv)!([a-f0-9]{64})\.flv$/;
function fetchMovie(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { 'Accept-Encoding': 'identity' } }, resolve);
    request.setTimeout(15000, () => request.destroy(new Error('timeout')));
    request.on('error', reject);
  });
}
class LearnedVideos extends VideoCache {
  constructor(imported, download = fetchMovie) {
    super({ directory: path.join(path.dirname(imported.directory), 'learned'), resources: imported.resources, log: imported.log });
    this.imported = imported;
    this.download = download;
    this.enabled = false;
    this.queue = new Set();
    this.generation = 0;
    this.used = 0;
    this.limit = 3072 * 1024 ** 2;
  }
  scan() {
    this.safeDirectory();
    const items = [];
    for (const name of fs.readdirSync(this.directory)) {
      const match = diskName.exec(name);
      const file = path.join(this.directory, name);
      if (!match) {
        if (!this.busy && /^learn-[a-f0-9]{24}\.tmp$/.test(name)) fs.unlinkSync(file);
        continue;
      }
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      const [, build, movie, sha256] = match;
      items.push({ file: name, source: origin + '/' + build + '/assets/battle/video/' + movie,
        bytes: stat.size, sha256, path: file, modified: stat.mtimeMs });
    }
    return items;
  }
  async prepare() {
    this.revision++;
    this.entries.clear();
    this.tokens.clear();
    this.verified.clear();
    this.used = 0;
    for (const item of this.scan()) {
      this.used += item.bytes;
      this.register(item, item.path);
    }
  }
  async toggle(value) {
    this.enabled = value;
    if (value) await this.start();
    else this.cancel();
  }
  cancel() {
    this.generation++;
    this.queue.clear();
    if (this.response) this.response.destroy();
  }
  stop() { this.enabled = false; this.cancel(); super.stop(); }
  observe(details) {
    const key = videoKey(details.url);
    if (!this.enabled || !key || key.length > 164 || details.method !== 'GET' ||
        ![200,206].includes(details.statusCode) || this.entries.has(key) ||
        this.imported.match(details.url) || this.queue.size >= 32 || this.used >= this.limit) return;
    this.queue.add(key);
    this.drain().catch(() => this.log('自动缓存：无法写入视频目录'));
  }
  async drain() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.enabled && this.queue.size) {
        if (this.used >= this.limit) { this.queue.clear(); break; }
        const key = this.queue.values().next().value;
        try { await this.save(key, this.generation); }
        catch (_) { this.log('自动缓存：未保存 ' + path.basename(key)); }
        finally { this.queue.delete(key); }
      }
    } finally { this.busy = false; }
  }
  async save(key, generation) {
    this.safeDirectory();
    const source = origin + key;
    if (this.entries.has(key) || this.imported.match(source)) return;
    const response = await this.download(source);
    const bytes = Number(response.headers['content-length']);
    if (generation !== this.generation || response.statusCode !== 200 || !Number.isSafeInteger(bytes) ||
        bytes < 13 || bytes > maxFile || bytes + this.used > this.limit) {
      response.destroy();
      if (generation === this.generation) throw new Error('invalid size or response');
      return;
    }
    this.response = response;
    const temp = path.join(this.directory, 'learn-' + crypto.randomBytes(12).toString('hex') + '.tmp');
    const digest = crypto.createHash('sha256');
    let size = 0, header = Buffer.alloc(0);
    const check = new Transform({ transform(chunk, _, done) {
      size += chunk.length;
      if (size > bytes) return done(new Error('overflow'));
      if (header.length < 13) header = Buffer.concat([header, chunk.slice(0, 13 - header.length)]);
      digest.update(chunk);
      done(null, chunk);
    } });
    try {
      await promisify(pipeline)(response, check, fs.createWriteStream(temp, { flags: 'wx' }));
      if (generation !== this.generation || this.used + bytes > this.limit) return;
      if (size !== bytes || header.toString('hex',0,4) !== '464c5601' || !(header[4] & 1) ||
          header.readUInt32BE(5) !== 9 || header.readUInt32BE(9) !== 0) throw new Error('invalid FLV');
      const sha256 = digest.digest('hex');
      const file = [key.split('/')[1], path.basename(key), sha256].join('!') + '.flv';
      const destination = path.join(this.directory, file);
      fs.renameSync(temp, destination);
      this.register({file, source, bytes, sha256}, destination);
      this.used += bytes;
      if (!this.base) await this.start();
      this.log('自动缓存：已保存 ' + path.basename(key));
    } finally {
      this.response = null;
      await fs.promises.unlink(temp).catch(() => {});
    }
  }
  library(group) {
    if (group === 'auto') return this.scan();
    if (group !== 'import') throw new Error('未知缓存分类');
    this.imported.safeDirectory();
    const result = [];
    for (const item of this.imported.manifest) {
      const file = path.join(this.imported.directory, item.file);
      if (!fs.existsSync(file)) continue;
      const stat = fs.lstatSync(file);
      if (stat.isFile() && !stat.isSymbolicLink()) result.push({...item, path:file, bytes:stat.size, modified:stat.mtimeMs});
    }
    return result;
  }
  async manage(action, group, id) {
    const items = this.library(group);
    if (action === 'list') return items.map(item => ({
      id:item.file, name:path.basename(item.source), build:videoKey(item.source).split('/')[1],
      bytes:item.bytes, modified:item.modified
    })).sort((a,b) => b.modified - a.modified);
    const selected = items.find(item => item.file === id);
    if (!selected && action !== 'clear') throw new Error('视频已不存在，请刷新');
    if (action === 'preview') {
      if (this.previewing) throw new Error('正在生成预览');
      this.previewing = true;
      try {
        const exe = path.join(process.resourcesPath, 'ffmpeg.exe');
        const {stdout} = await promisify(execFile)(exe,
          ['-v','error','-nostdin','-protocol_whitelist','file','-f','flv','-threads','2','-i',selected.path,
           '-an','-vf','fps=4,scale=240:-2,tile=2x2','-frames:v','1','-f','image2pipe','-vcodec','mjpeg','-'],
          {windowsHide:true, timeout:8000, maxBuffer:1024*1024, encoding:'buffer'});
        if (!stdout.length) throw new Error();
        return 'data:image/jpeg;base64,' + stdout.toString('base64');
      } catch (_) { throw new Error('无法生成画面，请检查视频和 FFmpeg。'); }
      finally { this.previewing = false; }
    }
    if (!['delete','clear'].includes(action)) throw new Error('未知操作');
    const cache = group === 'auto' ? this : this.imported;
    if (cache.importing || cache.starting) throw new Error('正在准备视频，请稍后再试');
    if (cache === this) this.cancel();
    for (const item of action === 'clear' ? items : [selected]) {
      fs.unlinkSync(item.path);
      const key = videoKey(item.source);
      const entry = cache.entries.get(key);
      if (entry) cache.tokens.delete(entry.token);
      cache.entries.delete(key);
      cache.verified.delete(item.path);
      if (cache === this) this.used = Math.max(0, this.used - item.bytes);
    }
  }
}
module.exports = { LearnedVideos };
