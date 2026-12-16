'use strict';
const crypto = require('crypto');
const {DAY,activityWindow,decide,validState}=require('../../src/shared/core').calendar;
class FairyActivity {
  constructor(api, contexts, log, clock = { now: Date.now, setTimeout, clearTimeout }) {
    this.api = api; this.contexts = contexts; this.log = log; this.clock = clock;
    this.active = false; this.epoch = 0; this.timer = null; this.completed = new Set();
  }
  start() {
    if (this.active) return;
    this.active = true; this.request = null; this.nextAction = 'query'; this.schedule(5000);
  }
  stop() {
    this.active = false; this.epoch++; this.request = null; this.nextAction = 'query';
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }
  schedule(delay) {
    if (!this.active) return;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.tick(); }, Math.max(0, delay));
  }
  async tick() {
    if (!this.active) return;
    const epoch = this.epoch, now = this.clock.now(), window = activityWindow(now);
    if (this.allowed && !this.allowed(window.kind)) {
      this.request=null;this.nextAction='query';
      this.schedule(activityWindow(window.end).start-now+1500);return;
    }
    if (!window.active || this.completed.has(window.key)) {
      this.request = null; this.nextAction = 'query';
      const next = this.completed.has(window.key) ? activityWindow(window.end) : window;
      this.schedule(next.start - now + 1500); return;
    }
    if (this.eventKey !== window.key) {
      this.eventKey = window.key; this.request = null; this.nextAction = 'query'; this.failures = 0;
      for (const key of this.completed) if (Number(key.split(':')[1]) < now - DAY) this.completed.delete(key);
    }
    // A queued sign-up must never survive the ten-minute registration deadline.
    if (this.nextAction === 'signup' && now >= window.signupEnd) this.nextAction = 'query';
    const request = this.request || (this.request = { action: this.nextAction, token: crypto.randomBytes(12).toString('hex'), polls: 0 });
    try {
      let result;
      for (const contextId of this.contexts()) {
        if (request.contextId !== undefined && request.contextId !== contextId) continue;
        const response = await this.api.fairy(window.kind,request.submitted ? 'state' : request.action,request.token);
        if (!this.active || epoch !== this.epoch) return;
        const value = response;
        if (value && value.status !== 'unsupported') { result = value; request.contextId = contextId; request.submitted = true; break; }
      }
      if (result?.status === 'pending' && ++request.polls < 30) { this.schedule(500); return; }
      this.request = null; this.nextAction = 'query';
      if (result?.status === 'entered') return this.finish(window, '已确认进入，停止本场检查');
      if (result?.status !== 'ok') return this.retry(window);
      if (request.action !== 'query') {
        if (request.action === 'signup') this.log('仙界自动参加：报名请求成功，重新确认报名状态');
        if (request.action === 'auto') this.log('仙界自动参加：已请求开启游戏自动进入，重新确认状态');
        this.schedule(request.action === 'enter' ? 10000 : 1000); return;
      }
      const state = result.state;
      if (!validState(state)) return this.retry(window);
      this.failures = 0;
      const action = decide(window, state, this.clock.now());
      if (action === 'done') return this.finish(window, state.entered ? '已确认进入，停止本场检查' : '本场已不允许参加，停止检查');
      this.nextAction = action === 'wait' ? 'query' : action;
      if (action !== 'wait') this.schedule(1000);
      else if (state.phase === 1 && state.player === 1 && state.auto) {
        // Registered: wake at opening (or recheck after one minute), not every frame.
        this.schedule(Math.min(60000, Math.max(2000, (state.open - state.now) * 1000 + 2000)));
      } else this.schedule(15000);
    } catch (_) { if (this.active && epoch === this.epoch) { this.request = null; this.nextAction = 'query'; this.retry(window); } }
  }
  retry(window) {
    if (++this.failures === 1) this.log('仙界自动参加：状态暂未就绪，活动时间内稍后重试');
    this.schedule(Math.min(this.failures < 3 ? 15000 : 60000, Math.max(1000, window.end - this.clock.now())));
  }
  finish(window, reason) {
    this.log('仙界自动参加：' + (window.kind === 'arena' ? '仙界竞技场，' : '仙界战场，') + reason);
    this.completed.add(window.key); this.request = null; this.nextAction = 'query';
    this.schedule(activityWindow(window.end).start - this.clock.now() + 1500);
  }
}

module.exports = { FairyActivity, activityWindow, decide, validState };
