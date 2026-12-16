'use strict';
const fs = require('fs');
const { atomicWrite } = require('./settings');
const { gameLocation } = require('./credentials');
const binding = 'keepTheFireNinjaPinChanged';

function validPin(formation, id) {
  return (
    Number.isInteger(formation) &&
    formation >= 0 &&
    formation < 8 &&
    Number.isInteger(id) &&
    id > 0 &&
    id <= 0xffffffff
  );
}

class NinjaPins {
  constructor(file) {
    this.file = file;
  }

  read(key) {
    if (!this.profiles) {
      try {
        const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (
          saved.format !== 1 ||
          !saved.profiles ||
          Array.isArray(saved.profiles) ||
          typeof saved.profiles !== 'object'
        )
          throw new Error('无效的忍者置顶配置');
        this.profiles = saved.profiles;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        this.profiles = {};
      }
    }
    const result = {};
    for (const [formation, ids] of Object.entries(this.profiles[key] || {})) {
      if (Array.isArray(ids))
        result[formation] = [...new Set(ids.filter((id) => validPin(Number(formation), id)))];
    }
    return result;
  }

  set(key, formation, id, pinned) {
    if (!validPin(formation, id) || typeof pinned !== 'boolean') return;
    const profile = this.read(key);
    const ids = profile[formation] || [];
    if (ids.includes(id) === pinned) return;
    profile[formation] = pinned ? [...ids, id] : ids.filter((item) => item !== id);
    if (!profile[formation].length) delete profile[formation];
    const profiles = { ...this.profiles, [key]: profile };
    atomicWrite(this.file, JSON.stringify({ format: 1, profiles }, null, 2) + '\n');
    this.profiles = profiles;
  }
}

// Called in the verified game frame. Flash only reads a list or changes one pin.
function installPagePins(initial, notify, validate, session) {
  let state = initial;
  window.easyReadNinjaPins = (formation) => (validate(formation, 1) ? state[formation] || [] : null);
  window.easySetNinjaPin = (formation, id, pinned) => {
    if (!validate(formation, id) || typeof pinned !== 'boolean') return false;
    const ids = state[formation] || [];
    if (ids.includes(id) === pinned || typeof window[notify] !== 'function') return false;
    window[notify](JSON.stringify([session, formation, id, pinned]));
    state[formation] = pinned ? [...ids, id] : ids.filter((item) => item !== id);
    return true;
  };
  window.easySyncNinjaPins = (profile, owner) => {
    if (owner === session) state = profile;
  };
  return true;
}

class NinjaPinsBridge {
  constructor(api, log) {
    this.api = api;
    this.log = log;
    this.contexts = new Set();

    this.reset();
  }

  reset() {
    this.contexts.clear();
    this.pending = new Map();
    this.profile = null;
  }

  async bind(store, qq, zone, contexts) {
    const key = qq + ':' + zone;
    if (this.profile?.key !== key) {
      this.reset();
      this.profile = { store, key, zone, session:require('crypto').randomBytes(12).toString('hex') };
    }
    const profile = this.profile;
    for (const contextId of contexts) {
      if (this.profile !== profile) return;
      await this.ensure(contextId);
    }
  }

  async ensure(contextId) {
    const profile = this.profile;
    if (!profile || this.contexts.has(contextId) || this.pending.has(contextId)) return;
    const { store, key, zone } = profile;
    const attempt = {};
    this.pending.set(contextId, attempt);
    try {
      const pins = store.read(key);
      const expression = `(${gameLocation.toString()})(location.href)?.zone === ${JSON.stringify(zone)} &&
      (${installPagePins.toString()})(${JSON.stringify(pins)}, ${JSON.stringify(binding)}, ${validPin.toString()}, ${JSON.stringify(profile.session)})`;

      await this.api.sendCommand('Runtime.addBinding', { name: binding, executionContextId: contextId });
      if (this.pending.get(contextId) !== attempt) return;
      const result = await this.api.sendCommand('Runtime.evaluate', {
        contextId,
        expression,
        returnByValue: true,
      });
      if (this.pending.get(contextId) === attempt && result.result?.value === true) {
        this.contexts.add(contextId);
      }
    } catch (_) {
      if (this.pending.get(contextId) === attempt) this.log('忍者置顶：页面绑定暂未完成');
    } finally {
      if (this.pending.get(contextId) === attempt) this.pending.delete(contextId);
    }
  }

  onMessage(method, params) {
    if (method === 'Runtime.executionContextDestroyed') {
      this.contexts.delete(params.executionContextId);
      this.pending.delete(params.executionContextId);
    }
    if (method === 'Runtime.executionContextsCleared') this.reset();
    if (
      method !== 'Runtime.bindingCalled' ||
      params.name !== binding ||
      !this.contexts.has(params.executionContextId) ||
      !this.profile ||
      typeof params.payload !== 'string' ||
      params.payload.length > 80
    )
      return;
    let change;
    try {
      change = JSON.parse(params.payload);
    } catch (_) {
      return;
    }
    if (!Array.isArray(change) || change.length !== 4 || change[0] !== this.profile.session) return;
    change.shift();
    if (!validPin(change[0],change[1]) || typeof change[2] !== 'boolean') return;
    const { store, key } = this.profile;
    try {
      store.set(key, ...change);
      for (const contextId of this.contexts) {
        if (contextId !== params.executionContextId) this.syncFrame(contextId);
      }
    } catch (_) {
      this.log('忍者置顶：保存失败，已恢复上次保存的状态');
      this.syncFrame(params.executionContextId);
    }
  }
  syncFrame(contextId) {
    const {store,key,session} = this.profile;
    const expression = `window.easySyncNinjaPins?.(${JSON.stringify(store.read(key))},${JSON.stringify(session)})`;
    this.api.sendCommand('Runtime.evaluate', { contextId, expression }).catch(() => {
      if (this.profile?.session === session) this.contexts.delete(contextId);
    });
  }
}

module.exports = { NinjaPins, NinjaPinsBridge };
