'use strict';
const slots=require('./resource-slots');
const { isEntryResource, patchEntry, MAX_MOVIE } = require('./visibility-swf');
const { isHuntLifeResource, patchHuntLife } = require('./huntlife-swf');
const { isDamoResource, patchDamo, patchActivityWithJigsaw, patchMissionCards } = require('./damo-swf');
const { isRankingStoreResource, patchRankingStore } = require('./ranking-store-swf');
const { isJigsawResource, patchJigsaw } = require('./jigsaw-swf');
const { isFashionResource, patchFashion } = require('./fashion-filters-swf');
const { isAssistResource, patchAssist } = require('./assist-levels-swf');
const { isMapPlayerResource, patchMapPlayers } = require('./map-player-isolation-swf');
const { isSecretRollResource, patchSecretRoll } = require('./secret-roll-effect-swf');
const { isMeowQuizResource, patchMeowQuiz } = require('./meow-quiz-swf');
const { isFilteredPracticeResource, patchFilteredPractice } = require('./filtered-practice-swf');
const { patchNinjaPins } = require('./ninja-pins-swf');
const { isMailboxResource, patchMailbox } = require('./mailbox-swf');
const { corePattern, isCoreFrameRateResource, patchCoreFrameRate } = require('./core-frame-rate-swf');
const { peinEffectPattern, isPeinEffectResource, patchPeinEffect } = require('./pein-effect-swf');
const { battleUnitPattern, isBattleUnitResource } = require('./battle-unit-details-swf');
const { madaraEffectPatterns, isMadaraEffectResource, MADARA_EFFECT_MAX, patchMadaraEffect } = require('./madara-effect-swf');
const { patchWeaponTraining } = require('./weapon-training-swf');
const { patchActivityCode } = require('./activity-code-swf');

const targetResource = url => isEntryResource(url) || isCoreFrameRateResource(url) || isHuntLifeResource(url) || isDamoResource(url) || isRankingStoreResource(url) || isJigsawResource(url) || isFashionResource(url) || isAssistResource(url) || isMapPlayerResource(url) || isSecretRollResource(url) || isFilteredPracticeResource(url) || isMeowQuizResource(url) || isMailboxResource(url) || isPeinEffectResource(url) || isBattleUnitResource(url) || isMadaraEffectResource(url);
const patchResource = (bytes, url, enabled) => {
  if (isMadaraEffectResource(url)) return patchMadaraEffect(bytes, url);
  if (isBattleUnitResource(url)) return require('./battle-patch-worker').prepare(bytes, enabled('battleStatusDisplay'));
  if (isPeinEffectResource(url)) return patchPeinEffect(bytes);
  if (isCoreFrameRateResource(url)) return patchCoreFrameRate(bytes);
  if (isMailboxResource(url)) return patchMailbox(bytes);
  if (isMeowQuizResource(url)) return patchMeowQuiz(bytes);
  if (isMapPlayerResource(url)) return patchMapPlayers(bytes, enabled('mapPlayersHidden'));
  if (isSecretRollResource(url)) return patchSecretRoll(bytes);
  if (isFilteredPracticeResource(url)) {
    const practice = enabled('assistLevels') ? patchFilteredPractice(bytes) : null;
    return enabled('ninjaPins') ? patchNinjaPins(practice || bytes) || practice : practice;
  }
  if (isAssistResource(url)) return patchAssist(bytes);
  if (isFashionResource(url)) return patchFashion(bytes);
  if (isHuntLifeResource(url)) return patchHuntLife(bytes);
  if (isDamoResource(url)) {
    const features = (enabled('autoDamo') ? 'd' : '') +
      (enabled('autoNinjaJigsaw') ? 'j' : '') +
      (enabled('missionCardsAssist') ? 'm' : '') +
      (enabled('weaponTrainingAssist') ? 'w' : '');
    if (!features) return null;
    const combined = patchActivityCode(bytes, features);
    if (combined) return combined;
    if (enabled('weaponTrainingAssist')) {
      const training = patchWeaponTraining(bytes);
      if (training) return training;
    }
    const damoEnabled = enabled('autoDamo');
    if (enabled('missionCardsAssist')) {
      const missionCards = patchMissionCards(bytes, damoEnabled);
      if (missionCards) return missionCards;
    }
    if (enabled('autoNinjaJigsaw')) {
      const jigsaw = patchActivityWithJigsaw(bytes, damoEnabled);
      if (jigsaw) return jigsaw;
    }
    return damoEnabled ? patchDamo(bytes) : null;
  }
  if (isRankingStoreResource(url)) return patchRankingStore(bytes);
  if (isJigsawResource(url)) return patchJigsaw(bytes);
  return patchEntry(bytes);
};

class VisibilityResource {
  constructor(contents, log, { animations, target = targetResource, patch = patchResource,
    enabled = key => key !== 'autoMerchantPotions' && key !== 'autoNinjaJigsaw' && key !== 'mapPlayersHidden' && key !== 'gameFrameRate',
    patterns = [
      '*://res.huoying.qq.com/*/entry.swf*',
      corePattern,
      peinEffectPattern,
      ...madaraEffectPatterns,
      battleUnitPattern,
      '*://res.huoying.qq.com/*/flash/huntLife/HuntLifePlugin.swf*',
      '*://res.huoying.qq.com/*/flash/operatingActivity/OperatingActivityPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/rankingStore/RankingStorePlugin.swf*',
      '*://res.huoying.qq.com/*/assets/miniGame/800034.swf*',
      '*://res.huoying.qq.com/*/flash/tabard/TabardPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/ninjaAid/NinjaAidPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/player/PlayerPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/secretRoll/SecretRollPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/knowledgeTest/KnowledgeTestPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/ninja/NinjaPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/mail/MailPlugin.swf*'
    ] } = {}) {
    this.contents = contents; this.log = log; this.target = target; this.patch = patch; this.pending = new Set(); this.epoch = 0;
    this.api = contents.debugger; this.stopped = false;
    this.health=new Map();
    this.enabled = enabled;
    this.message = (_event, method, params) => { if (method === 'Fetch.requestPaused') this.respond(params); };
    this.api.on('message', this.message);
    this.animations = animations;
    this.responsePatterns = patterns.map(urlPattern => ({ urlPattern, requestStage: 'Response' }));
    this.setAnimationEnabled(animations?.serving ?? !!animations?.enabled);
    contents.once('destroyed', () => this.stop());
  }
  setAnimationEnabled(enable) {
    if (this.stopped || this.animationEnabled === enable) return;
    this.animationEnabled = enable;
    const patterns = this.responsePatterns.slice();
    if (enable) for (const urlPattern of require('./animation-cache').patterns)
      if (enable !== 'effects' || urlPattern.includes('/effect/')) patterns.push({urlPattern, requestStage:'Request'});
    this.ready = this.api.sendCommand('Fetch.enable', {patterns})
      .catch(() => { if (!this.stopped) this.log('玩家显示：资源适配初始化失败，保留原游戏资源'); });
  }
  invalidate() {
    this.epoch++;
    this.health.clear();
    slots.large.cancel(this);
    slots.movies.cancel(this);
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    // WebContents.debugger is a native getter and throws after WebContents destruction.
    this.api.removeListener('message', this.message);
    slots.large.cancel(this);slots.movies.cancel(this);
    this.pending.clear();
  }
  async respond(request) {
    if (this.stopped || this.contents.isDestroyed()) return;
    const api = this.api, id = request.requestId;
    if (this.pending.has(id)) return;
    this.pending.add(id);
    const epoch=this.epoch;
    const stale=()=>epoch!==this.epoch || this.stopped || this.contents.isDestroyed();
    let fulfilled = false,release;
    let feature = '玩家显示', setting = null;
    const madara = isMadaraEffectResource(request.request.url);
    const sizeLimit = madara ? MADARA_EFFECT_MAX : MAX_MOVIE;
    if (madara) feature = '终焉斑特效';
    if (isBattleUnitResource(request.request.url)) feature = this.enabled('battleStatusDisplay') ? '不良状态显示' : '战斗特效清理';
    if (isPeinEffectResource(request.request.url)) feature = '神罚六天舞特效';
    if (isCoreFrameRateResource(request.request.url)) { feature = '游戏帧率'; setting = 'gameFrameRate'; }
    if (isMailboxResource(request.request.url)) { feature = '邮箱辅助'; setting = 'mailAssist'; }
    if (isMapPlayerResource(request.request.url)) { feature = '屏蔽其他玩家'; setting = 'isolateMapPlayers'; }
    if (isSecretRollResource(request.request.url)) { feature = '密卷辅助'; setting = 'assistLevels'; }
    if (isMeowQuizResource(request.request.url)) { feature = '喵问答辅助'; setting = 'meowQuizAssist'; }
    if (isFilteredPracticeResource(request.request.url)) {
      feature = [['ninjaPins', '忍者置顶'], ['assistLevels', '按收集属性修行']]
        .filter(([key]) => this.enabled(key)).map(([, label]) => label).join('、');
    }
    if (isAssistResource(request.request.url)) { feature = '忍者协助'; setting = 'assistLevels'; }
    if (isFashionResource(request.request.url)) { feature = '时装筛选'; setting = 'fashionFilters'; }
    if (isHuntLifeResource(request.request.url)) { feature = '八门修炼'; setting = 'autoEightGates'; }
    const activity = isDamoResource(request.request.url);
    if (activity) {
      const features = [['autoDamo', '一键达摩'], ['autoNinjaJigsaw', '忍者拼图'], ['missionCardsAssist', '任务总动员辅助'], ['weaponTrainingAssist', '忍具特训辅助']];
      feature = features.filter(([key]) => this.enabled(key)).map(([, label]) => label).join('、');
    }
    if (isRankingStoreResource(request.request.url)) { feature = '商人体力药水'; setting = 'autoMerchantPotions'; }
    if (isJigsawResource(request.request.url)) { feature = '忍者拼图'; setting = 'autoNinjaJigsaw'; }
    try {
      if (this.animations && !request.responseStatusCode && !request.responseErrorReason) {
        const r = request.request;
        if (r.method !== 'GET' || Object.keys(r.headers || {}).some(name => name.toLowerCase() === 'range')) return;
        const data = await this.animations.lookup(this.contents.id, r.url);
        if (!data || stale() || !(this.animations.serving ?? this.animations.enabled)) return;
        await api.sendCommand('Fetch.fulfillRequest', {requestId:id, responseCode:200,
          responseHeaders:[{name:'Content-Type',value:'application/x-shockwave-flash'},
            {name:'Cache-Control',value:'no-store'}], body:data});
        fulfilled = true;
        this.animations.hits++;
        return;
      }
      if (!feature) return;
      if (setting && !this.enabled(setting)) return;
      if (!this.target(request.request.url) || request.responseStatusCode !== 200 || request.responseErrorReason) return;
      const declared = (request.responseHeaders || []).find(h => h.name.toLowerCase() === 'content-length');
      if (declared && Number(declared.value) > sizeLimit) return;
      const pool=madara||Number(declared?.value)>8*1024*1024?slots.large:
        (activity||isBattleUnitResource(request.request.url)||isPeinEffectResource(request.request.url))?slots.movies:null;
      if(pool){
        release=await pool.acquire(this);
        if(stale())return;
        if(!release){this.health.set(feature,'等待超时');this.log(feature+'：多开资源繁忙，保留原资源');return;}
      }
      const body = await api.sendCommand('Fetch.getResponseBody', { requestId: id });
      if (stale()) return;
      if (body.body.length > sizeLimit * (body.base64Encoded ? 1.34 : 1)) return;
      const bytes = Buffer.from(body.body, body.base64Encoded ? 'base64' : 'utf8');
      if(bytes.length>sizeLimit)return;
      const patched = await this.patch(bytes, request.request.url, this.enabled);
      if (stale()) return;
      if (!patched) {
        this.health.set(feature,'未适配，使用原资源');
        const resourcePath = new URL(request.request.url).pathname;
        this.log(feature + '：游戏资源版本未适配，保留原资源 ' + resourcePath);
        return;
      }
      const headers = (request.responseHeaders || []).filter(h => !['content-length', 'content-encoding', 'transfer-encoding', 'etag', 'content-md5'].includes(h.name.toLowerCase()));
      headers.push({ name: 'Content-Length', value: String(patched.length) }, { name: 'Cache-Control', value: 'no-store' });
      await api.sendCommand('Fetch.fulfillRequest', { requestId: id, responseCode: 200, responseHeaders: headers, body: patched.toString('base64') });
      this.health.set(feature,'已加载');
      fulfilled = true; if (!this.stopped) this.log(feature + '：Flash 资源已加载');
    } catch (_) { if(stale())return; this.health.set(feature,'加载失败');if (!this.stopped) this.log(feature + '：资源适配失败，保留原游戏资源'); }
    finally {
      release?.();
      if (!fulfilled && !this.stopped && !this.contents.isDestroyed()) { try { await api.sendCommand('Fetch.continueRequest', { requestId: id }); } catch (_) {} }
      this.pending.delete(id);
    }
  }
}
module.exports = { VisibilityResource };
