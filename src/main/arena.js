'use strict';

const { randomBytes } = require('crypto');
const FIRST_WIN_COMPLETED = '竞技场忍者首胜已完成';
const CUSTOM_COMPLETED = '已完成指定场数的竞技场战斗';
const { NinjaQuiz } = require('./ninja-quiz');

function flashCall(action, mode, token, formation, requireKillBoxes, allowHalfRewards, attemptCount, firstWinLeader, teamMode) {
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyArena !== 'function') continue;
    try {
      if (action === 'start' && mode === 'double') {
        return JSON.parse(movie.easyArena(action, mode, token, formation, requireKillBoxes, false, 0, false, teamMode));
      }
      if (action === 'start' && firstWinLeader) return JSON.parse(movie.easyArena(action, mode, token, 0, false, false, 0, true));
      if (action === 'start' && attemptCount) return JSON.parse(movie.easyArena(action, mode, token, 0, false, false, attemptCount));
      if (action === 'start' && allowHalfRewards) return JSON.parse(movie.easyArena(action, mode, token, 0, false, true));
      return JSON.parse(movie.easyArena(action, mode, token));
    } catch (_) {}
  }
  return { status: 'unsupported' };
}

const summaries = {
  opening: '正在打开竞技场',
  loading: '正在读取竞技场日常任务',
  firstWinRoster: '正在核对待首胜忍者',
  firstWinTasks: '正在检查可领取的竞技场任务奖励',
  firstWinReward: '正在领取竞技场日常奖励',
  firstWinFormation: '正在随机调整首胜阵容',
  reward: '正在领取竞技场日常奖励',
  lower: '正在无损降低任务难度',
  lowerHalf: '正在降低任务难度（奖励减半）',
  matching: '正在匹配对手',
  battle: '正在进行竞技场战斗',
  returning: '正在确认竞技场结算',
  closing: '正在关闭竞技场',
};
const doubleSummaries = {
  opening: '正在打开羁绊对决',
  formation: '正在切换羁绊对决出战编队',
  matching: '正在匹配对手',
  waitingCaptain: '已匹配为队员，正在等待队长开始战斗',
  requeue: '正在等待重新匹配',
  battle: '正在进行羁绊对决',
  returning: '正在确认结算并读取宝箱',
  reward: '正在领取宝箱',
  closing: '正在关闭羁绊对决',
};
const modes = new Map([
  ['arena-ranked', { id: 'ranked', label: '竞技场（段位）', done: '竞技场战令已用完', summaries }],
  ['arena-casual', { id: 'casual', label: '竞技场（休闲）', done: '竞技场日常已结束', summaries }],
  ['arena-first-win', { id: 'first-win', label: '竞技场（忍者首胜）', done: FIRST_WIN_COMPLETED, summaries }],
  ['double-arena', { id: 'double', label: '羁绊对决', done: '羁绊对决已完成', summaries: doubleSummaries }],
]);

class Arena extends NinjaQuiz {
  complete(code,message){this.outcome=code;return this.stop(message);}
  constructor(...args) {
    super(...args);
    this.label = '竞技场';
  }

  async call(action) {
    const expression = '(' + flashCall.toString() + ')(' + [action, this.mode, this.token, this.formation, this.requireKillBoxes, this.allowHalfRewards, this.attemptCount, this.firstWinLeader, this.teamMode].map(JSON.stringify).join(',') + ')';
    for (const contextId of this.contexts()) {
      if (this.contextId !== undefined && this.contextId !== contextId) continue;
      const response = await this.api.sendCommand('Runtime.evaluate', { contextId, returnByValue: true, expression });
      const result = response.result?.value;
      if (result && result.status !== 'unsupported') {
        this.contextId = contextId;
        return result;
      }
    }
    return { status: 'unsupported' };
  }

  async start(options, type) {
    if (this.stopCount) throw Error('上一项任务正在停止，请稍后重试');
    if (this.active) return this.state();
    this.task = modes.get(type);
    if (!this.task) throw Error('无效的竞技场任务');
    this.mode = this.task.id;
    this.firstWinLeader = this.mode === 'first-win' && options?.lineupMode === 'leader';
    this.teamMode = this.mode === 'double' && options?.teamMode !== undefined ? options.teamMode : 'auto';
    if (this.mode === 'double' && !['auto', 'premade'].includes(this.teamMode)) throw Error('请选择有效的组队方式');
    this.formation = this.mode === 'double' ? options?.formation ?? 0 : 0;
    this.requireKillBoxes = this.mode === 'double' && options?.rewardGoal === 'wins-and-kills';
    const custom = ['casual', 'ranked'].includes(this.mode) && options?.attemptMode === 'custom';
    this.attemptCount = custom ? options.attemptCount ?? 5 : 0;
    if (custom &&
        (!Number.isSafeInteger(this.attemptCount) || this.attemptCount < 1)) throw Error('计划场数必须是正整数');
    this.allowHalfRewards = !this.attemptCount && this.mode === 'casual' && options?.allowHalfRewards === true;
    if (!Number.isInteger(this.formation) || this.formation < 0 || this.formation > 8) throw Error('请选择有效的出战编队');
    this.label = this.task.label;
    this.active = true;
    const epoch = ++this.epoch;
    this.token = randomBytes(12).toString('hex');
    this.contextId = undefined;
    this.completed = 0;
    this.progress = '';
    this.summary = this.formation ? this.task.summaries.formation : this.task.summaries.opening;
    try {
      const result = await this.call('start');
      if (!this.active || epoch !== this.epoch) return this.state();
      if (result.status !== 'ok') throw Error(result.message || this.label + '不可用，首次更新请刷新游戏');
      if (this.mode === 'double' && (result.teamMode !== this.teamMode ||
          (this.formation && result.formation !== this.formation) ||
          (this.requireKillBoxes && (result.requireKillBoxes !== true || result.batchKillBoxes !== true))))
        throw Error('请刷新游戏后重新启动羁绊对决');
      if (this.mode === 'first-win' && (result.firstWin !== true || (this.firstWinLeader && result.firstWinLeader !== true)))
        throw Error('请刷新游戏后重新启动竞技场忍者首胜');
      if (this.attemptCount && result.attemptCount !== this.attemptCount)
        throw Error('请刷新游戏后重新启动竞技场');
      if (this.allowHalfRewards && result.allowHalfRewards !== true)
        throw Error('请刷新游戏后重新启动休闲竞技场');
      this.schedule();
      return this.state();
    } catch (error) {
      if (this.active && epoch === this.epoch) await this.stop('启动失败');
      throw error;
    }
  }

  async tick() {
    if (!this.active) return;
    const epoch = this.epoch;
    try {
      const result = await this.call('state');
      if (!this.active || epoch !== this.epoch) return;
      this.completed = result.completed || 0;
      if (result.status === 'done') {
        if (!this.attemptCount) return this.complete('success',this.task.done);
        return this.completed>=this.attemptCount?this.complete('success',CUSTOM_COMPLETED):this.stop('竞技场未打满指定场数，请刷新游戏后重试');
      }
      if (result.status !== 'ok') return this.stop(result.message || this.label + '状态不可用，已停止');
      const progressPhase = ['waitingCaptain', 'requeue'].includes(result.phase) ? 'matching' : result.phase;
      const progress = progressPhase + ':' + this.completed + ':' + (result.claimed ?? '');
      if (progress !== this.progress) {
        this.progress = progress;
        const timeout = progressPhase === 'battle' ? 15 * 60000 : progressPhase === 'matching' ? (this.mode === 'double' ? 300000 : 120000) : 60000;
        this.deadline = this.clock.now() + timeout;
      }
      this.summary = this.task.summaries[result.phase] || '正在检查' + this.label + '任务';
      if (this.clock.now() > this.deadline) return this.stop(this.summary + '超时，已停止');
      this.schedule();
    } catch (error) {
      if (this.active && epoch === this.epoch) await this.stop(this.label + '执行失败，已停止');
    }
  }
}

module.exports = { Arena, CUSTOM_COMPLETED, FIRST_WIN_COMPLETED };
