'use strict';
const fs = require('fs');
const { atomicWrite } = require('./settings');
const { gameLocation } = require('./credentials');
const binding = 'keepTheFireNinjaPinChanged';

function validPin(formation, id) {
  return Number.isInteger(formation) && formation >= 0 && formation < 8 &&
    Number.isInteger(id) && id > 0 && id <= 0xffffffff;
}

class NinjaPins {
  constructor(file) {
    this.file = file;
  }

  read(key) {
    if (!this.profiles) {
      try {
        const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (saved.format !== 1 || !saved.profiles || Array.isArray(saved.profiles) || typeof saved.profiles !== 'object')
          throw new Error('无效的忍者置顶配置');
        this.profiles = saved.profiles;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        this.profiles = {};
      }
    }
    const result = {};
    for (const [formation, ids] of Object.entries(this.profiles[key] || {})) {
      if (Array.isArray(ids)) result[formation] = [...new Set(ids.filter(id => validPin(Number(formation), id)))];
    }
    return result;
  }

  set(key, formation, id, pinned) {
    if (!validPin(formation, id) || typeof pinned !== 'boolean') return;
    const profile = this.read(key);
    const ids = profile[formation] || [];
    if (ids.includes(id) === pinned) return;
    profile[formation] = pinned ? [...ids, id] : ids.filter(item => item !== id);
    if (!profile[formation].length) delete profile[formation];
    const profiles = { ...this.profiles, [key]: profile };
    atomicWrite(this.file, JSON.stringify({ format: 1, profiles }, null, 2) + '\n');
    this.profiles = profiles;
  }
}

// Called in the verified game frame. Flash only reads a list or changes one pin.
function installPagePins(initial, notify, validate) {
  let state = initial;
  window.easyReadNinjaPins = formation => validate(formation, 1) ? state[formation] || [] : null;
  window.easySetNinjaPin = (formation, id, pinned) => {
    if (!validate(formation, id) || typeof pinned !== 'boolean') return false;
    const ids = state[formation] || [];
    if (ids.includes(id) === pinned || typeof window[notify] !== 'function') return false;
    window[notify](JSON.stringify([formation, id, pinned]));
    state[formation] = pinned ? [...ids, id] : ids.filter(item => item !== id);
    return true;
  };
  window.easySyncNinjaPins = profile => { state = profile; };
  return true;
}

class NinjaPinsBridge {
  constructor(api, log) {
    this.api = api;
    this.log = log;
    this.contexts = new Set();
    this.profile = null;
  }

  reset() {
    this.contexts.clear();
    this.profile = null;
  }

  async bind(store, qq, zone, contexts) {
    if (this.profile?.key === qq + ':' + zone) return;
    this.contexts.clear();
    const profile = this.profile = { store, key: qq + ':' + zone };
    const pins = store.read(profile.key);
    const expression = `(${gameLocation.toString()})(location.href)?.zone === ${JSON.stringify(zone)} &&
      (${installPagePins.toString()})(${JSON.stringify(pins)}, ${JSON.stringify(binding)}, ${validPin.toString()})`;
    for (const contextId of contexts) {
      try {
        await this.api.sendCommand('Runtime.addBinding', { name: binding, executionContextId: contextId });
        if (this.profile !== profile) return;
        const result = await this.api.sendCommand('Runtime.evaluate', { contextId, expression, returnByValue: true });
        if (this.profile === profile && result.result?.value === true) this.contexts.add(contextId);
      } catch (_) { /* The frame may have navigated during binding. */ }
    }
  }

  onMessage(method, params) {
    if (method === 'Runtime.executionContextDestroyed') this.contexts.delete(params.executionContextId);
    if (method === 'Runtime.executionContextsCleared') this.reset();
    if (method !== 'Runtime.bindingCalled' || params.name !== binding ||
        !this.contexts.has(params.executionContextId) || !this.profile ||
        typeof params.payload !== 'string' || params.payload.length > 80) return;
    let change;
    try { change = JSON.parse(params.payload); } catch (_) { return; }
    if (!Array.isArray(change) || change.length !== 3) return;
    const { store, key } = this.profile;
    try { store.set(key, ...change); }
    catch (_) {
      this.log('忍者置顶：保存失败，已恢复上次保存的状态');
      const expression = `window.easySyncNinjaPins?.(${JSON.stringify(store.read(key))})`;
      this.api.sendCommand('Runtime.evaluate', { contextId: params.executionContextId, expression }).catch(() => {});
    }
  }
}

module.exports = { NinjaPins, NinjaPinsBridge };
