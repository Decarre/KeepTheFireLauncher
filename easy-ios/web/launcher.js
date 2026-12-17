'use strict';

const $ = id => document.getElementById(id);
$('coreVersion').textContent = '· 共享核心 ' + KeepTheFireCore.registry.version +
  ' / 配置 v' + KeepTheFireCore.registry.profileVersion;
const initial = Object.assign(Object.create(null), globalThis.easyIOSInitialStorage);
const bridge = globalThis.webkit?.messageHandlers.easyMobile;
const storage = {
  getItem: key => initial[key] ?? null,
  setItem(key, value) {
    initial[key] = value;
    bridge?.postMessage({ key, value });
  },
};
const keychainSupported = globalThis.easyKeychainSupported === true;
const localRoleOnly = globalThis.easyIOSGameHost && !keychainSupported;
let core = EasyMobileCore.createCore(storage);
let accounts = core.accounts;
const editor = $('accountEditor');
let editing = '';
let dailyState = null;
let planRevision = 0;
let playing = false;

let runID = '', profileKey = '', sequence = 0, progressTimer;
const pending = new Map();
function sendTask(kind, args) {
  return new Promise((resolve, reject) => {
    if (!playing || !runID || !bridge) return reject(Error('游戏已退出'));
    const id = runID + '-' + (++sequence);
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(Error('游戏未响应，请检查连接'));
    }, 15000);
    pending.set(id, {resolve, reject, timeout});
    bridge.postMessage({runID,task:{id,kind,args}});
  });
}
const features = {d:'autoDamo',j:'autoNinjaJigsaw',m:'missionCardsAssist',w:'weaponTrainingAssist'};
const loadedFeatures = new Set();
function playerState(hidden) {
  $('players').setAttribute('aria-pressed',String(hidden));
  $('players').querySelector('span').textContent = hidden ? '显示玩家' : '屏蔽玩家';
}
const logEvents = new Set(('boot entry entry_busy no_entry invalid_entry before_exit after_exit before_start reattach ' +
  'tools_error close_error remove_error start_error init loaded load_error uncaught stage network connecting connected ' +
  'socket_error remote_close closing asset_error').split(' '));
let runtimeRows = [], uiRows = [];
function renderLog() {
  const lines = runtimeRows.concat(uiRows).sort((a,b)=>a[0]-b[0]).slice(-120);
  const field = $('logText');
  if (document.activeElement === field && field.selectionEnd > field.selectionStart) return;
  field.value = ['续火 iOS 0.3.17 · UTC', ...lines.map(([time,epoch,name,...values]) =>
    new Date(time).toISOString()+' #'+epoch+' '+name+' '+values.join(' '))].join('\n');
  field.scrollTop = field.scrollHeight;
}
function logUI(name) {
  uiRows.push([Date.now(),0,name]);
  uiRows = uiRows.slice(-24);
  renderLog();
}
$('reconnectPanel').ontoggle = renderLog;
$('copyLog').onclick = async () => {
  const field = $('logText');
  field.blur();
  renderLog();
  try {
    await navigator.clipboard.writeText(field.value);
    $('logNotice').textContent = '已复制';
  } catch {
    field.focus();
    field.select();
    field.setSelectionRange(0,field.value.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    $('logNotice').textContent = ok ? '已复制' : '请长按文本，选择全选并复制';
  }
};
$('clearLog').onclick = attempt(async () => {
  const result = await sendTask('ClearReconnectLog',[]);
  if (result.status !== 'ok') throw Error('未能清空日志');
  $('logText').blur();
  uiRows = [];
  renderLog();
  $('logNotice').textContent = '已清空';
});
window.easyTaskReply = ({id,result,fps,feature,mapHidden,advanced,reconnect,saved}) => {
  if (Array.isArray(reconnect)) {
    runtimeRows = reconnect.slice(-120).filter(row => Array.isArray(row) && row.length === 7 &&
      Number.isSafeInteger(row[0]) && row[0] > 0 && row[0] < 8640000000000000 && logEvents.has(row[2]) &&
      [row[1],...row.slice(3)].every(n=>Number.isSafeInteger(n) && Math.abs(n)<=2147483647));
    $('logState').textContent = (saved ? '游戏记录已保存在本机' : '仅本次运行可用') + ' · 最近 120 条 · 不自动上传';
    renderLog();
    return;
  }
  if (typeof mapHidden === 'boolean') {
    playerState(mapHidden);
    if (!advanced) $('featureState').textContent = '玩家屏蔽 · 游戏内显示开关';
    return;
  }
  if (feature) {
    if (feature === 'pins') loadedFeatures.add('忍者置顶');
    else if (/^[djmw]+$/.test(feature)) {
      for (const code of feature) loadedFeatures.add(preferenceUI.label(features[code]));
    } else loadedFeatures.add(feature);
    $('featureState').textContent = '组件状态 · ' + [...loadedFeatures].join('、');
    return;
  }
  if (Number.isFinite(fps)) { $('fps').textContent = fps + ' FPS'; return; }
  const call = pending.get(id);
  if (!call) return;
  clearTimeout(call.timeout);
  pending.delete(id);
  call.resolve(result);
};
let execution = core.execution(sendTask);
function resetExecution() {
  clearTimeout(progressTimer);
  for (const call of pending.values()) {
    clearTimeout(call.timeout);
    call.reject(Error('游戏会话已结束'));
  }
  pending.clear();
  execution.stop().catch(() => {});
  execution = core.execution(sendTask);
  $('dailyProgress').textContent = '';
  $('stopDaily').hidden = true;
  window.EasyDailyPanel?.close();
}
function progress() {
  clearTimeout(progressTimer);
  const state = execution.state();
  const busy = state.active || state.stopping;
  $('stopDaily').hidden = !busy;
  $('stopDaily').disabled = state.stopping;
  $('dailyProgress').textContent = [state.summary,...state.activity.slice(-3).map(a => a.message)].join('\n');
  if (busy) progressTimer = setTimeout(progress, 700);
}
installEasyDailyPanel(core.catalog);
const shopping = createShopping({
  send:sendTask, role:()=>profileKey,
  blocked:()=>!appActive || document.hidden || execution.state().active || execution.state().stopping || timed.running() || !!switchTarget
});
const timed = createActivities({
  send:sendTask, post:message=>bridge.postMessage(message),
  busy:()=>{const state=execution.state();return state.active||state.stopping||shopping.busy()||!!switchTarget;},
  records:globalThis.easyTimedSettings,button:$('timedOpen'),stop:$('timedStop'),
  panel:$('timedPanel'),notice:$('timedNotice')
});
let appActive=true;
window.activityFocus = active=>{appActive=active;if (!active) shopping.stop();timed.focus(active && !document.hidden);};
document.addEventListener('visibilitychange',()=>{if (document.hidden) shopping.stop();});
document.addEventListener('visibilitychange',()=>timed.focus(appActive && !document.hidden));
$('timedOpen').onclick = attempt(()=>{
  timed.open(()=>setSurface(''));
  setSurface('timed');
});
function openGameDaily() {
  if (!playing || !runID || !profileKey) throw Error('尚未读取当前角色，请进入游戏后重试');
  const queue = execution, key = profileKey, session = runID;
  const [qq,zone] = key.split(':');
  const role = accounts.all().find(a => a.qq === qq && a.zoneId === zone);
  setSurface('daily');
  window.EasyDailyPanel.open({
    onClose: () => setSurface(''),
    touchSelect, guestId:session, restoreFocus:$('gameDaily'),
    mobileRole:(role?.windowName || 'QQ 尾号 ' + qq.slice(-4)) + ' · ' + zone + ' 区',
    async invoke(channel,action,guest,payload) {
      const current = () => playing && channel === 'daily-queue' && session === runID &&
        guest === session && key === profileKey && queue === execution;
      if (!current()) throw Error('当前游戏已退出，请重新进入角色');
      if (action === 'start') {
        if(timed.running()) throw Error('请先停止限时活动');
        const label = document.querySelector('.daily-mobile .daily-run-status');
        if (label) label.textContent = '正在检查游戏连接…';
        const check = await sendTask('Ready',[]);
        if (!current()) throw Error('角色已切换，请重新打开自动日常');
        if (shopping.busy()) throw Error('请先停止杂货屋采购');
        if (timed.running()) throw Error('请先停止限时活动');
        if (check.status !== 'ok') throw Error(check.message || '请进入主城后再试');
      }
      const result = await queue.command(key,action,payload);
      if (current() && (action === 'start' || action === 'stop')) progress();
      return result;
    }
  });
}
$('gameDaily').onclick = attempt(openGameDaily);
$('stopDaily').onclick = attempt(async () => {
  await execution.stop();
  progress();
});
$('transfer').hidden = !globalThis.easyIOSGameHost;
$('pcFile').onchange = attempt(async () => {
  const file = $('pcFile').files[0];
  $('pcFile').value = '';
  if (!file || playing) return;
  if (file.size > 2097152) throw Error('文件超过 2 MB');
  const {values,summary,blocked} = EasyMobileCore.prepareTransfer(JSON.parse(await file.text()));
  const warning = blocked.length ? '。以下项目导入后默认关闭，请在本机确认后勾选：' +
    KeepTheFireCore.registry.features.filter(f=>blocked.includes(f.id)).map(f=>f.label).join('、') : '';
  if (playing) return;
  if (confirm(summary + warning + '。替换本机账号、日常、默认启动和影音设置？可撤销上一次导入。'))
    bridge.postMessage({importSettings:values});
});
$('undoImport').onclick = () => {
  if (!playing && confirm('恢复导入前的本机设置？')) bridge.postMessage({undoImport:true});
};
window.easyImported = values => {
  if (!values) return status('没有可恢复的备份，或导入未通过检查');
  for (const key of Object.keys(initial)) delete initial[key];
  Object.assign(initial,values);
  if (localRoleOnly) readRole();
  core = EasyMobileCore.createCore(storage);
  accounts = core.accounts;
  dailyState = null;
  planRevision++;
  resetExecution();
  renderAccounts();
  showDisplay();
  setTab(false);
  status('本机配置已更新。进入主城后，从工具栏打开自动日常。');
};
let surface = '', switchTarget = null;
function setSurface(next) {
  surface = next;
  document.body.dataset.surface = next;
  $('preferences').hidden = next !== 'preferences';
  $('backToGame').hidden = next !== 'accounts';
  if (next === 'accounts') { setTab(false); renderAccounts(); }
  if (playing) bridge.postMessage({runID,panel:!!next});
  document.documentElement.scrollTop = 0;
}
const preferenceUI = mountPreferences(document);
const flags = preferenceUI.flags;
let applying = false;
function displaySettings() {
  return {muted:false,audioVolume:100,flashQuality:'low',gameFrameRate:0,showFPS:false,
    mapPlayersHidden:false,isolateMapPlayers:true,keepAwake:false,autoPiP:false,
    ninjaPins:true,missionCardsAssist:true,weaponTrainingAssist:true,
    ...JSON.parse(storage.getItem('easy.display') || '{}')};
}
function showDisplay() {
  const display = displaySettings();
  for (const id of flags) $(id).checked = !!display[id];
  $('soundOff').checked = display.muted;
  $('volume').value = $('gameVolume').value = display.audioVolume;
  $('pipLayout').value = display.pipLayout || 'fill';
  $('quality').value = display.flashQuality;
  $('frameRate').value = String(display.gameFrameRate || 0);
  $('renderWidth').value = String(display.renderWidth || 0);
  $('volumeValue').textContent = display.audioVolume+'%';
  $('showFPS').checked = !!display.showFPS;
  $('fps').hidden = !display.showFPS;
  $('mute').setAttribute('aria-pressed',String(display.muted));
  $('mute').querySelector('span').textContent = display.muted ? '取消静音' : '静音';
  $('theme').value = display.theme || 'system';
  document.documentElement.dataset.theme = $('theme').value;
}
async function applyPreferences(event) {
  if(applying || switchTarget) { showDisplay(); return; }
  const session=runID, key=profileKey, live=playing, before=displaySettings();
  const next = {...before,pipLayout:$('pipLayout').value,muted:$('soundOff').checked,audioVolume:Number($('volume').value),
    flashQuality:$('quality').value,gameFrameRate:Number($('frameRate').value),
    renderWidth:Number($('renderWidth').value),showFPS:$('showFPS').checked,theme:$('theme').value};
  for (const id of flags) next[id] = $(id).checked;
  const current=()=>session===runID && key===profileKey && live===playing && !switchTarget;
  const changed=preferenceUI.rows.find(row=>row.id===event?.target?.id);
  const controls=[...$('prefRows').querySelectorAll('input,select'),$('mute'),$('gameVolume'),$('resetAV'),$('players')];
  applying=true;
  controls.forEach(el=>el.disabled=true);
  try {
    if(live && ['audioVolume','muted','flashQuality','gameFrameRate','showFPS'].some(id=>before[id]!==next[id])){
      const reply=await sendTask('Display',[next]);
      if (!current()) return;
      const actual=reply?.actual;
      if (reply?.status!=='ok' || !actual || actual.quality!==next.flashQuality ||
          actual.volume!==(next.muted?0:next.audioVolume) ||
          (next.gameFrameRate && Math.abs(actual.fps-next.gameFrameRate)>1))
        throw Error(reply?.message||'游戏未确认画面或声音设置，请重新检查');
    }
    if (!current()) return;
    if (localRoleOnly && lastRole) next.lastRole=lastRole;
    storage.setItem('easy.display',JSON.stringify(next));
    $('saveHint').textContent=changed?.reload?'已保存，下次进入游戏生效':'已保存到本机';
  } catch (error) {
    if(current()) { $('saveHint').textContent=error.message; throw error; }
  } finally {
    applying=false;
    controls.forEach(el=>el.disabled=false);
    showDisplay();
  }
}
$('displaySettings').onchange = attempt(applyPreferences);
$('volume').oninput=()=>{$('volumeValue').textContent=$('volume').value+'%';};
$('resetAV').onclick=attempt(async()=>{
  if(!confirm('恢复默认画质、分辨率、帧率、声音和外观？不会更改辅助、账号或任务。'))return;
  $('quality').value='low';$('frameRate').value='0';$('renderWidth').value='0';
  $('volume').value='100';$('soundOff').checked=false;$('showFPS').checked=false;$('theme').value='system';
  await applyPreferences();
});
$('mute').onclick = attempt(async () => {
  $('soundOff').checked = !$('soundOff').checked;
  await applyPreferences();
});
$('gameVolume').oninput = () => { $('volume').value = $('gameVolume').value; $('volume').oninput(); };
$('gameVolume').onchange = attempt(applyPreferences);
$('players').onclick = attempt(async () => {
  const hidden = $('players').getAttribute('aria-pressed') !== 'true';
  const reply = await sendTask('Players',[hidden]);
  if (reply.status !== 'ok' || reply.hidden !== hidden) throw Error(reply.message || '玩家显示状态未改变');
  playerState(reply.hidden);
  $('mapPlayersHidden').checked = reply.hidden;
  const display = displaySettings();
  display.mapPlayersHidden = reply.hidden;
  storage.setItem('easy.display', JSON.stringify(display));
});
$('refreshGame').onclick = attempt(() => {
  if (!playing || switchTarget || applying) return;
  if (shopping.busy() || timed.running() || execution.state().active || execution.state().stopping)
    throw Error('请先停止正在运行的任务或采购，再刷新游戏');
  const [qq,zoneId] = profileKey.split(':');
  if (!qq || !zoneId) throw Error('无法识别当前角色，请从账号页重新选区');
  // Wait for AIR to finish teardown before requesting a fresh entry ticket.
  logUI('refresh_tap');
  switchTarget = {qq,zoneId};
  const target = switchTarget;
  timed.focus(false);
  const refresh = $('refreshGame');
  refresh.disabled = true;
  refresh.querySelector('span').textContent = '重连中';
  const recover = () => {
    if (switchTarget !== target) return;
    switchTarget = null;
    logUI('exit_timeout');
    timed.focus(appActive && !document.hidden);
    refresh.disabled = false;
    refresh.querySelector('span').textContent = '重试';
    $('roleTab').textContent = '退出超时，请重试';
  };
  try { bridge.postMessage({exitGame:true,runID}); }
  catch (error) { recover(); throw error; }
  setTimeout(recover, 12000);
});
$('toggleBar').onclick = () => {
  setSurface('');
  bridge.postMessage({runID,toggleBar:true});
};
window.easyPiPStatus = ([message]) => {
  $('pipStatus').textContent = message;
  $('startPiP').textContent = message === '画中画预览中' ? '结束画中画' : '开启画中画预览';
};
$('startPiP').onclick = () => {
  if (playing) bridge?.postMessage({runID,startPiP:true});
};
$('moreTools').onclick = attempt(() => {
  preferenceUI.open(true);
  setSurface('preferences');
  shopping.refresh();
});
$('openShop').onclick=()=>{ $('shopping').open=true; $('shopping').scrollIntoView({block:'start'}); };
$('openDiagnostics').onclick=()=>{ $('reconnectPanel').open=true; $('readDiagnostics').click(); };
$('readDiagnostics').onclick=attempt(async()=>{
  const id=runID;
  $('connectionDetails').textContent='正在读取连接与点击状态…';
  const reply=await sendTask('Diagnostics',[]);
  if(id===runID) $('connectionDetails').textContent=reply.message||'未能读取游戏状态';
});
$('manageRoles').onclick = $('roleTab').onclick = () => setSurface('accounts');
$('closeTools').onclick = $('backToGame').onclick = () => setSurface('');
showDisplay();

window.easyIOSWorkspace = (active, message, floating, key = '', session = '', topBar = true) => {
  if (session !== runID || key !== profileKey || (playing && !active)) {
    $('refreshGame').disabled = false;
    $('refreshGame').querySelector('span').textContent = '刷新';
    playing = false;
    setSurface('');
    setTab(false);
    shopping.reset();
    resetExecution();
    logUI(session ? 'workspace_ready' : 'workspace_exit');
    runID = session;
    profileKey = key;
    playerState(false);
    window.easyPiPStatus(['']);
    $('gameError').textContent = '';
    $('fps').textContent = '— FPS';
    loadedFeatures.clear();
    $('featureState').textContent = '打开忍者或活动界面后，已匹配的辅助组件会显示在这里。';
  }
  playing = active === true;
  timed.bind(playing ? runID : '',profileKey);
  timed.focus(playing && appActive && !document.hidden && !switchTarget);
  const role = accounts.all().find(a => a.qq + ':' + a.zoneId === profileKey);
  const [qq,zone] = profileKey.split(':');
  if (localRoleOnly && $('remember').checked && playing && /^\d{5,12}:\d{1,8}$/.test(profileKey) && lastRole !== profileKey) {
    rememberRole(profileKey);
  }
  $('roleTab').textContent = (role?.windowName || '尾号 ' + qq.slice(-4)) + ' · ' + zone + ' 区';
  if (playing && topBar && /失败|超时|中断|不兼容|阻止/.test(message)) {
    $('roleTab').textContent = message;
    $('roleTab').title = message;
  } else {
    $('roleTab').title = '当前角色';
    if (playing && topBar && /^正在|^已载入/.test(message)) $('roleTab').textContent = message;
  }
  $('dailyTab').hidden = playing;
  $('transfer').hidden = playing || !globalThis.easyIOSGameHost;
  document.body.classList.toggle('in-game', playing);
  document.body.classList.toggle('top-bar', playing && topBar);
  $('gameWorkspace').hidden = !playing;
  $('gameConnection').textContent = message;
  $('toggleSidebarMode').hidden = topBar;
  $('toggleSidebarMode').textContent = floating ? '并排' : '悬浮';
  $('toggleBar').textContent = topBar ? '改用侧栏' : '改用顶栏';
  $('collapseSidebar').textContent = topBar ? '全屏' : '收起';
  $('prefRole').textContent=playing && zone ? '当前角色 · '+zone+' 区' : '';
  const holder = playing ? $('liveDisplay') : $('preferencesPanel');
  if ($('displaySettings').parentElement !== holder) {
    if(playing) holder.append($('displaySettings'));
    else holder.querySelector('summary').after($('displaySettings'));
    preferenceUI.open(playing);
  }
  if (!playing && message) status(message);
  if (!playing && switchTarget) {
    const target = switchTarget;
    switchTarget = null;
    logUI('select_again');
    openSelection(target);
  }
};

function status(text) {
  $('status').textContent = text;
  $('gameError').textContent = playing ? text : '';
  if (text && playing && !surface && document.body.classList.contains('top-bar')) {
    setSurface('preferences');
  }
}

function attempt(fn) {
  return async event => {
    event?.preventDefault();
    try { status(''); await fn(event); }
    catch (error) { status(error.message); }
  };
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function button(title, fn) {
  const node = element('button', title);
  node.type = 'button';
  node.onclick = attempt(fn);
  return node;
}

function cardTitle(card) {
  return card.windowName || card.zoneName || card.zoneId + ' 区';
}

function openEditor(card = {}) {
  editing = card.id || '';
  const fields = $('accountForm').elements;
  for (const key of ['qq', 'zoneId', 'zoneName', 'windowName']) fields[key].value = card[key] ?? '';
  fields.groupId.replaceChildren(...accounts.groups.map(group => new Option(group.name, group.id)));
  fields.groupId.value = card.groupId || accounts.groups[0].id;
  editor.showModal();
}

let recentRole = '', lastRole = '';
function readRole() {
  const key = displaySettings().lastRole || '';
  lastRole = /^\d{5,12}:\d{1,8}$/.test(key) ? key : '';
  const [qq, zone] = lastRole.split(':');
  recentRole = lastRole ? '尾号 ' + qq.slice(-4) + ' · ' + zone + ' 区' : '';
  $('remember').checked = Boolean(lastRole);
}
function rememberRole(key) {
  const settings = displaySettings();
  if (key) settings.lastRole = key;
  else delete settings.lastRole;
  storage.setItem('easy.display',JSON.stringify(settings));
  readRole();
  updateLaunch();
}
if (localRoleOnly) {
  $('remember').parentElement.lastChild.textContent = '在此设备记住上次角色';
  $('recentNote').textContent = '仅保存角色和区服，登录是否有效由腾讯页面确认。';
  $('forget').textContent = '清除记录';
  readRole();
}
let savedRoles = [], automatic = '', checkedStartup = false;
function defaultCard() {
  const target = core.defaultTarget();
  return target.startsWith('account:') ? accounts.find(target.slice(8)) : null;
}
function hasLogin(qq) {
  return savedRoles.some(item => item.qq === qq);
}
function launchKey() {
  const card = defaultCard();
  if (card) return hasLogin(card.qq) ? card.qq + ':' + card.zoneId : '';
  const last = savedRoles[0];
  return last && !core.defaultTarget() ? last.qq + ':' + last.zone : '';
}
function setAutomatic(key) {
  automatic = key;
  bridge?.postMessage({autoRole:key});
}
function updateLaunch() {
  const target = core.defaultTarget();
  const card = defaultCard();
  const resume = $('remember').checked && (!target || localRoleOnly) ? recentRole : '';
  const direct = card && hasLogin(card.qq) && $('remember').checked;
  $('recentTitle').textContent = resume || (card ? cardTitle(card) : target.startsWith('group:') ? '选择分组角色' : '登录并选择区服');
  $('recentLabel').textContent = resume ? '上次登录' : card ? '默认角色 · 尾号 ' + card.qq.slice(-4) + ' · ' + card.zoneId + ' 区' : '火影忍者 Online';
  $('launch').textContent = resume ? (localRoleOnly ? '进入选区' : '继续游戏') : direct ? '直接进入' : card ? '进入默认角色' : target.startsWith('group:') ? '查看分组' : '腾讯登录与选区';
  $('login').hidden = !(resume || target);
  $('forget').hidden = !recentRole;
  if (keychainSupported) $('forget').textContent = '清除全部登录';
  const key = launchKey();
  $('savedLogins').hidden = !savedRoles.length || !$('remember').checked;
  $('autoLabel').hidden = !keychainSupported || !key || !$('remember').checked;
  $('autoEnter').checked = !!key && key === automatic;
}
window.easyRecent = (hint, note, roles = [], auto = '') => {
  if (hint !== recentRole) $('remember').checked = Boolean(hint);
  recentRole = hint;
  automatic = auto;
  savedRoles = roles;
  $('recentNote').textContent = note || '每个 QQ 独立保存在本机钥匙串，授权失效后需重新登录。';
  $('savedCount').textContent = '已保存登录 · ' + roles.length + ' 个 QQ';
  $('savedList').replaceChildren(...roles.map(({qq,zone}) => {
    const row = element('div', null, 'card');
    const label = '尾号 ' + qq.slice(-4) + ' · ' + zone + ' 区';
    row.append(element('strong', label), button('直接进入', () => openSelection({qq,zoneId:zone})),
      button('清除此 QQ', () => {
        if (!playing && confirm('清除 ' + label + ' 对应 QQ 在所有区服的登录？'))
          bridge?.postMessage({forgetSession:true,qq});
      }));
    return row;
  }));
  renderAccounts();
};
window.easyAutoStart = () => {
  if (checkedStartup) return;
  checkedStartup = true;
  if (!playing && automatic && automatic === launchKey() && $('remember').checked)
    $('launch').click();
};
$('autoEnter').onchange = () => setAutomatic($('autoEnter').checked ? launchKey() : '');
$('remember').onchange = () => {
  if (!$('remember').checked && automatic) setAutomatic('');
  renderAccounts();
};
$('forget').onclick = () => {
  if (localRoleOnly) { if (!playing) rememberRole(''); return; }
  if (!playing && confirm('清除这台设备上的全部腾讯登录状态？常用角色和日常计划会保留。'))
    bridge?.postMessage({forgetSession:true});
};
function openSelection(card) {
  if (playing) {
    if (!card || !confirm('退出当前角色并切换至 ' + cardTitle(card) + '？当前队列将停止。')) return;
    switchTarget = card;
    bridge.postMessage({exitGame:true,runID});
    return;
  }
  bridge?.postMessage({ openSelection: true, remember:$('remember').checked, target: card ? { qq: card.qq, zone: card.zoneId } : null });
}

function renderAccounts() {
  const cards = accounts.all();
  const targets = accounts.startupTargets();
  $('startupTarget').replaceChildren(new Option('手动选择账号', ''), ...[
    ['分组', targets.groups], ['账号', targets.accounts],
  ].map(([label, options]) => {
    const group = element('optgroup');
    group.label = label;
    group.append(...options.map(target => new Option(target.label, target.value)));
    return group;
  }));
  $('startupTarget').value = core.defaultTarget();
  updateLaunch();
  $('accountList').replaceChildren(...accounts.groups.map(group => {
    const section = element('section', null, 'group');
    section.id = 'group-' + group.id;
    const heading = element('div', null, 'heading');
    heading.append(element('h3', group.name));
    heading.append(button('重命名', () => {
      const name = prompt('分组名称', group.name);
      if (name === null) return;
      accounts.updateGroup('rename', { groupId: group.id, name });
      renderAccounts();
    }));
    const members = cards.filter(card => card.groupId === group.id);
    if (!members.length && accounts.groups.length > 1) heading.append(button('删除空分组', () => {
      if (confirm('删除分组「' + group.name + '」？')) {
        accounts.updateGroup('delete', { groupId: group.id });
        renderAccounts();
      }
    }));
    section.append(heading);
    for (const card of members) {
      const row = element('div', null, 'card');
      const identity = element('div');
      identity.append(element('strong', cardTitle(card)), element('br'), element('small', 'QQ ' + card.qq + ' · ' + card.zoneId + ' 区'));
      const actions = element('div', null, 'row');
      if (globalThis.easyIOSGameHost) {
        const direct = hasLogin(card.qq) && $('remember').checked;
        const launch = button(playing ? '切换角色' : direct ? '直接进入' : '选区', () => openSelection(card));
        if (direct && !playing) {
          const enter = () => openSelection(card);
          identity.append(element('small', ' · 已保存登录'));
          row.onclick = event => { if (!actions.contains(event.target)) enter(); };
        }
        launch.disabled = playing && card.qq + ':' + card.zoneId === profileKey;
        launch.className = 'card-selection';
        actions.append(launch);
      }
      actions.append(button('计划', () => showDaily(card.id)), button('编辑', () => openEditor(card)));
      actions.append(button('移除', () => {
        if (confirm('移除此账号档案？')) {
          accounts.remove(card.id);
          renderAccounts();
        }
      }));
      row.append(identity, actions);
      section.append(row);
    }
    if (!members.length) section.append(element('p', '这里还没有账号。'));
    return section;
  }));
}

function setTab(daily) {
  $('accounts').hidden = daily;
  $('daily').hidden = !daily;
  $('accountsTab').setAttribute('aria-pressed', String(!daily));
  $('dailyTab').setAttribute('aria-pressed', String(daily));
}

async function showDaily(cardId) {
  if (playing) { setSurface(''); return openGameDaily(); }
  setTab(true);
  const cards = accounts.all().filter(card => /^\d{5,12}$/.test(card.qq) && card.zoneId);
  $('planAccount').replaceChildren(...cards.map(card => new Option(cardTitle(card) + ' · ' + card.zoneId + ' 区', card.id)));
  const id = cards.some(card => card.id === cardId) ? cardId : cards[0]?.id;
  const revision = ++planRevision;
  dailyState = null;
  $('dailyEmpty').hidden = !!id;
  $('planTools').hidden = !id;
  if (!id) { renderPlan(); return; }
  $('planAccount').value = id;
  const state = await core.editPlan(id);
  if (revision === planRevision) { dailyState = state; renderPlan(); }
}

function saveItems(items, trust = dailyState.trustAfter) {
  dailyState = core.savePlan(items, trust, dailyState.configurationId);
  renderPlan();
}

// Keep the original select as the typed value source for the PC queue.
function touchSelect(control) {
  const host = control.parentElement;
  const title = control.getAttribute('aria-label') || host.firstChild.textContent;
  const picker = element('div', null, 'touch-picker');
  const trigger = element('button');
  trigger.type = 'button';
  trigger.disabled = control.disabled;
  trigger.setAttribute('aria-expanded','false');
  if (control.dataset.focus) {
    trigger.dataset.focus = control.dataset.focus;
    delete control.dataset.focus;
  }
  const choices = element('div',null,'touch-choices');
  choices.setAttribute('role','group');
  choices.setAttribute('aria-label',title);
  choices.dataset.caption = title + (control.multiple ? ' · 可多选' : ' · 请选择');
  choices.hidden = true;
  function update() {
    const text = Array.from(control.selectedOptions, o => o.textContent).join('、') || '请选择';
    trigger.textContent = text;
    for (const [i,item] of Array.from(choices.children).entries())
      item.setAttribute('aria-pressed',String(control.options[i].selected));
    trigger.setAttribute('aria-label',title + ' ' + text);
    trigger.setAttribute('aria-expanded',String(!choices.hidden));
  }
  trigger.onclick = () => {
    for(const other of document.querySelectorAll('.touch-picker > button[aria-expanded="true"]')){
      if(other!==trigger){other.setAttribute('aria-expanded','false');other.nextElementSibling.hidden=true;}
    }
    choices.hidden = !choices.hidden;
    update();
    if (!choices.hidden) {
      picker.scrollIntoView({block:'nearest'});
      const selected=choices.querySelector('[aria-pressed="true"]');
      if(selected)choices.scrollTop=Math.max(0,selected.offsetTop-choices.clientHeight/2);
    }
  };
  for (const option of control.options) {
    const item = element('button',option.textContent);
    item.type = 'button';
    item.disabled = option.disabled;
    item.setAttribute('aria-pressed',String(option.selected));
    item.onclick = () => {
      if (!control.isConnected || control.disabled) return;
      choices.hidden = true;
      option.selected = control.multiple ? !option.selected : true;
      update();
      control.dispatchEvent(new Event('change',{bubbles:true}));
    };
    choices.append(item);
  }
  control.hidden = true;
  picker.append(trigger,choices);
  host.append(picker);
  update();
}
function renderOption(item, index, field) {
  const label = element(field.integer ? 'label' : 'div', field.label, 'line');
  let input, read;
  if (field.integer) {
    input = element('input');
    input.type = 'number';
    input.min = '1';
    input.max = '100';
    input.value = item.options[field.key];
    read = () => Number(input.value);
  } else {
    input = element('select');
    input.multiple = !!field.multiple;
    input.size = field.multiple ? 3 : 1;
    for (const [i, choice] of field.choices.entries()) {
      const option = new Option(choice.label, i);
      option.selected = field.multiple ? item.options[field.key].includes(choice.value) : item.options[field.key] === choice.value;
      input.add(option);
    }
    read = () => input.multiple ? [...input.selectedOptions].map(option => field.choices[option.value].value) : field.choices[input.value].value;
  }
  input.onchange = attempt(() => {
    const items = dailyState.items.slice();
    items[index] = { ...item, options: { ...item.options, [field.key]: read() } };
    saveItems(items);
    document.getElementById('task-' + item.type).open = true;
  });
  label.append(input);
  if (!field.integer) touchSelect(input);
  return label;
}

function renderPlan() {
  const enabled = !!dailyState;
  $('taskForm').hidden = !enabled;
  $('addConfig').disabled = !enabled;
  $('config').disabled = !enabled;
  $('trustSetting').hidden = !enabled;
  $('config').replaceChildren(...(dailyState?.configurations || []).map(config => new Option(config.name, config.id)));
  $('config').value = dailyState?.configurationId || '';
  $('trust').checked = dailyState?.trustAfter || false;
  const items = dailyState?.items || [];
  $('taskType').replaceChildren(...core.catalog.tasks.filter(task => !items.some(item => item.type === task.type))
    .map(task => new Option(task.label, task.type)));
  $('taskForm').querySelector('button').disabled = !$('taskType').options.length;
  $('taskList').replaceChildren(...items.map((item, index) => {
    const task = core.catalog.get(item.type);
    const node = element('details', null, 'task');
    node.id = 'task-' + item.type;
    node.append(element('summary', task.label + (item.enabled ? '' : ' · 已停用')));
    node.append(element('p', task.description));
    const toggle = element('input');
    toggle.type = 'checkbox';
    toggle.checked = item.enabled;
    toggle.onchange = attempt(() => saveItems(items.map((entry, i) => i === index ? { ...entry, enabled: toggle.checked } : entry)));
    const setup = element('label', '启用', 'line');
    setup.append(toggle);
    node.append(setup, ...core.catalog.visibleFields(task, item.options).map(field => renderOption(item, index, field)));
    const actions = element('div', null, 'row');
    for (const [label, delta] of [['上移', -1], ['下移', 1]]) {
      const destination = index + delta;
      const control = button(label, () => {
        const next = items.slice();
        [next[index], next[destination]] = [next[destination], next[index]];
        saveItems(next);
        document.getElementById(node.id).open = true;
      });
      control.disabled = destination < 0 || destination >= items.length;
      actions.append(control);
    }
    actions.append(button('移除任务', () => saveItems(items.filter((_, i) => i !== index))));
    node.append(actions);
    return node;
  }));
}

$('toggleSidebarMode').onclick = () => { if (playing) bridge?.postMessage({ toggleFloating: true,runID }); };
$('collapseSidebar').onclick = () => { if (playing) bridge?.postMessage({ collapseSidebar: true }); };
$('exitGame').onclick = () => {
  if (playing && confirm('退出当前游戏？当前任务队列将停止。')) bridge?.postMessage({ exitGame: true,runID });
};
$('startupTarget').onchange = attempt(() => { core.setDefaultTarget($('startupTarget').value); if (automatic) setAutomatic(''); updateLaunch(); });
$('dailyLogin').onclick = () => openSelection();
$('login').onclick = () => openSelection();
$('launch').onclick = attempt(() => {
  if (recentRole && (!core.defaultTarget() || localRoleOnly) && $('remember').checked && !playing) {
    if (localRoleOnly) {
      const [qq, zoneId] = lastRole.split(':');
      openSelection({qq, zoneId});
      return;
    }
    bridge?.postMessage({openSelection:true, remember:true, target:{recent:true}});
    return;
  }
  const target = core.defaultTarget();
  if (target.startsWith('group:')) {
    document.getElementById('group-' + target.slice(6))?.scrollIntoView({ block: 'start' });
    if (globalThis.easyIOSGameHost) return;
  }
  if (globalThis.easyIOSGameHost) {
    openSelection(target.startsWith('account:') ? accounts.find(target.slice(8)) : null);
    return;
  }
  status(target ? '已读取默认启动目标，OL 运行层尚未接入。' : '可先在账号列表中添加常用角色。OL 运行层尚未接入。');
});
$('groupForm').onsubmit = attempt(() => {
  accounts.updateGroup('create', { name: $('groupName').value });
  $('groupForm').reset();
  renderAccounts();
});
$('addAccount').onclick = () => openEditor();
$('cancelAccount').onclick = () => editor.close();
$('accountForm').onsubmit = attempt(() => {
  const { groupId, ...fields } = Object.fromEntries(new FormData($('accountForm')));
  const saved = accounts.save({ ...fields, ...(editing ? { id: editing } : {}) });
  accounts.updateGroup('move', { groupId, accountId: saved.id });
  editor.close();
  renderAccounts();
});
$('accountsTab').onclick = () => setTab(false);
$('dailyTab').onclick = attempt(() => showDaily($('planAccount').value));
$('planAccount').onchange = attempt(() => showDaily($('planAccount').value));
$('config').onchange = attempt(() => {
  dailyState = core.configurePlan('select', { id: $('config').value, expectedId: dailyState.configurationId });
  renderPlan();
});
$('addConfig').onclick = attempt(() => {
  dailyState = core.configurePlan('create', { expectedId: dailyState.configurationId });
  renderPlan();
});
$('trust').onchange = attempt(() => saveItems(dailyState.items, $('trust').checked));
$('taskForm').onsubmit = attempt(() => {
  const type = $('taskType').value;
  saveItems([...dailyState.items, { type, enabled: true, options: core.catalog.get(type).defaults }]);
  document.getElementById('task-' + type).open = true;
});
renderAccounts();
bridge?.postMessage({ ready: true });


// This run uses temporary synthetic data so the simulator never saves test accounts.
if (globalThis.easyIOSSmoke === true) {
  (async () => {
    const values = new Map();
    const cards = EasyMobileCore.createCore({
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    }, () => true);
    const card = cards.accounts.save({ qq: '12345678', zoneId: '31' });
    cards.setDefaultTarget('account:' + card.id);
    const profile = await cards.editPlan(card.id);
    const updated = cards.savePlan([
      { type: 'double-arena', enabled: true, options: { teamMode: 'auto' } },
    ], false, profile.configurationId);
    if (cards.startupAccountIds()[0] !== card.id || updated.items[0].options.teamMode !== 'auto' || !$('launch')) {
      throw new Error('续火移动端自检失败');
    }
    bridge.postMessage({ smoke: true });
  })().catch(error => bridge.postMessage({ smokeError: String(error) }));
}
