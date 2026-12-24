'use strict';
const api = window.easyIPC;
const message = document.getElementById('message');
const versionLink = document.getElementById('versionLink');
const updateToast = document.getElementById('updateToast');
function showError(error) { message.textContent = error.message || String(error); }
function applyTheme(t) {
  for (const [key, value] of Object.entries({ accent:t.accent, 'accent-hover':t.accentHover, selection:t.selection, 'selection-hover':t.selectionHover, online:t.online, 'switch-off':t.switchOff, text:t.text, sub:t.sub, panel:t.panel, surface:t.surface, line:t.border })) document.documentElement.style.setProperty('--' + key, value);
  document.body.style.background = t.gradient;
  document.documentElement.dataset.theme = t.mode; document.documentElement.style.colorScheme = t.mode;
  document.getElementById('followSystem').checked = t.followSystem;
  const theme = document.getElementById('theme'); theme.disabled = t.followSystem; theme.value = t.mode;
}
api.on('theme-update', (_event, t) => applyTheme(t));
api.on('operation-error', (_event, text) => showError(text));
document.getElementById('minimize').onclick = () => api.send('launcher-minimize');
document.getElementById('close').onclick = () => api.send('launcher-close');
document.getElementById('launchGame').onclick = () => api.send('launch-game');
document.getElementById('quit').onclick = () => api.invoke('quit').catch(showError);
document.getElementById('openData').onclick = () => api.invoke('open-data').then(error => { if (error) throw new Error(error); }).catch(showError);
document.getElementById('projectHome').onclick = event => { event.preventDefault(); api.invoke('open-project-home').catch(showError); };
document.getElementById('referenceProject').onclick = event => { event.preventDefault(); api.invoke('open-reference-project').catch(showError); };
versionLink.onclick = () => {
  updateToast.textContent = '';
  window.moduleCenter.open();
};
function cacheSizeLabel(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024;
    unit++;
  }
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: unit ? 2 : 0 }).format(bytes) + ' ' + units[unit];
}
document.getElementById('clearCache').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  message.textContent = '正在清理浏览器缓存…';
  try {
    const report = await api.invoke('clear-cache');
    const total = cacheSizeLabel(report.cacheBytes + report.removedBytes);
    const details = [
      (report.unmeasured ? '已统计的清理量约 ' : '合计清理约 ') + total,
      '网页缓存（' + report.cacheSessions + ' 个浏览器会话）　' + cacheSizeLabel(report.cacheBytes),
      '旧临时标签分区（' + report.removed + ' 个，含缓存、Cookie 和网页本地数据）　' + cacheSizeLabel(report.removedBytes)
    ];
    if (report.unmeasured) details.push('有 ' + report.unmeasured + ' 项大小未能统计。');
    details.push('', '已保留账号、角色卡登录态、自动日常配置和奥义视频。');
    message.textContent = '';
    await window.EasyHelp.show({ title: '浏览器缓存清理完成', message: details.join('\n'), accept: '确定' });
  } catch (error) { showError(error); }
  finally { button.disabled = false; }
};
document.getElementById('importUltimateVideos').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const pending = api.invoke('import-ultimate-videos');
    message.textContent = '请选择奥义视频 ZIP，选择后会自动校验并导入。';
    const count = await pending;
    if (count) window.dispatchEvent(new Event('videos-imported'));
    message.textContent = count ? '已导入 ' + count + ' 部奥义视频。' : '';
  } catch (error) { showError(error); }
  finally { button.disabled = false; }
};
async function initialize() {
  const state = await api.invoke('launcher-state');
  document.getElementById('usageNoticeTitle').textContent = state.usageNoticeTitle;
  document.getElementById('usageNotice').replaceChildren(...state.usageNotice.map(text => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  }));
  document.getElementById('appVersion').textContent = 'v' + state.version;
  versionLink.setAttribute('aria-label', '当前版本 ' + state.version + '，打开更新中心');
  window.createShortcutSettings(api, state.settings.shortcuts, showError, next => { state.settings = next; });
  api.on('tab-display-mode-update', (_event, mode) => {
    state.settings.tabDisplayMode = mode;
    document.getElementById('tabDisplayMode').value = mode;
  });
  if (state.cacheTrial) {
    document.title = 'KeepTheFireLauncher · 缓存测试版';
    const badge = document.createElement('small');
    badge.textContent = '缓存测试版';
    badge.style.color = 'var(--accent)';
    document.querySelector('.brand').appendChild(badge);
  }
  if (state.development) {
    document.title = 'KeepTheFireLauncher · 开发模式';
    const badge = document.createElement('small'); badge.textContent = '开发模式'; document.querySelector('.brand').appendChild(badge);
  }
  const theme = document.getElementById('theme');
  const startupTarget = document.getElementById('startupTarget');
  const startupHint = document.getElementById('startupTargetHint');
  let startupTargets = state.startupTargets;
  function showStartupTargets() {
    const value = state.settings.startupTarget;
    const groups = [['分组', startupTargets.groups], ['账号', startupTargets.accounts]];
    const selected = [...startupTargets.groups, ...startupTargets.accounts].find(target => target.value === value);
    startupTarget.replaceChildren(new Option('不自动启动', ''));
    for (const [label, targets] of groups) {
      if (!targets.length) continue;
      const group = document.createElement('optgroup');
      group.label = label;
      for (const target of targets) group.append(new Option(target.label, target.value));
      startupTarget.append(group);
    }
    if (value && !selected) {
      const removed = new Option('原选择已删除', value);
      removed.disabled = true;
      startupTarget.add(removed);
    }
    startupTarget.value = value;
    startupTarget.title = startupTarget.selectedOptions[0]?.textContent || '';
    startupHint.textContent = value && !selected ? '原选择已删除，请重新选择。' :
      selected && !selected.available ? '该选项暂无可用登录凭证，保存登录后可自动进入。' : '下次打开启动器时生效。';
  }
  showStartupTargets();
  startupTarget.disabled = false;
  api.on('accounts-changed', () => api.invoke('launcher-state').then(next => {
    startupTargets = next.startupTargets;
    showStartupTargets();
  }).catch(showError));
  const syncRenderChoice = () => { document.getElementById('renderWidth').disabled = state.settings.easyPlusPlusMode; };
  const densityChoice = document.getElementById('gameRenderDensity');
  const densityForm = document.getElementById('customRenderDensityForm');
  const densityInput = document.getElementById('customRenderDensity');
  const densityApply = densityForm.querySelector('button');
  function syncDensityChoice() {
    const density = state.settings.gameRenderDensity;
    const custom = typeof density === 'number' && density < 1;
    densityChoice.value = custom ? 'custom' : String(density);
    densityForm.hidden = !custom;
    if (custom) densityInput.value = density;
  }
  async function saveDensity(value) {
    densityChoice.disabled = densityInput.disabled = densityApply.disabled = true;
    try {
      state.settings = await api.invoke('set-setting', 'gameRenderDensity', value);
      message.textContent = '';
      syncDensityChoice();window.SettingsLayout.update(state.settings);
    } catch (error) {
      if (densityChoice.value !== 'custom') syncDensityChoice();
      showError(error);
    } finally {
      densityChoice.disabled = densityInput.disabled = densityApply.disabled = false;
    }
  }
  syncDensityChoice();
  densityChoice.addEventListener('change', () => {
    if (densityChoice.value === 'custom') {
      densityForm.hidden = false;
      densityInput.focus();
      return;
    }
    densityForm.hidden = true;
    saveDensity(densityChoice.value === 'auto' ? 'auto' : 1);
  });
  densityInput.addEventListener('input', () => densityInput.setCustomValidity(''));
  densityForm.addEventListener('submit', event => {
    event.preventDefault();
    const value = densityInput.valueAsNumber;
    if (!Number.isFinite(value) || value < 0.4 || value >= 1) {
      densityInput.setCustomValidity('请输入大于等于 0.4 且小于 1 的值');
      densityInput.reportValidity();
      return;
    }
    saveDensity(value);
  });
  for (const [value, label] of Object.entries(state.themes)) theme.add(new Option(label, value));
  document.getElementById('dataPath').textContent = state.dataPath;
  for (const [key, value] of Object.entries(state.settings)) {
    if (key === 'gameRenderDensity') continue;
    const input = document.getElementById(key); if (!input) continue;
    if (key === 'speedToggleRate' && ![...input.options].some(option => Number(option.value) === value)) input.add(new Option(String(value), String(value)));
    if (input.type === 'checkbox') input.checked = value; else input.value = value;
    input.addEventListener('change', async () => {
      const previous = state.settings[key];
      const numeric = input.hasAttribute('data-number') || key === 'speedToggleRate' || key === 'gameFrameRate' || (key === 'renderWidth' && input.value !== 'auto');
      const next = input.type === 'checkbox' ? input.checked : numeric ? Number(input.value) : input.value;
      input.disabled = true;
      try {
        if ((key === 'forceGpu' && !next) || (key === 'softwareRender' && next)) {
          input.checked = previous;
          const accepted = await window.EasyHelp.show({ confirm: true,
            title: key === 'forceGpu' ? '关闭强制 GPU？' : '开启软件渲染？',
            message: key === 'forceGpu' ? '一般情况下推荐开启强制 GPU。只有遇到显卡或显示兼容问题时，才建议尝试关闭。\n确定关闭吗？修改在重启软件后生效。' : '软件渲染一般应保持关闭。开启后可能增加 CPU 负担，建议仅在显卡或显示兼容问题时使用。\n确定开启吗？修改在重启软件后生效。',
            accept: key === 'forceGpu' ? '仍然关闭' : '仍然开启' });
          if (!accepted) return;
          input.checked = next;
        }
        state.settings = await api.invoke('set-setting', key, next); message.textContent = '';
      }
      catch (error) { if (input.type === 'checkbox') input.checked = previous; else input.value = previous; showError(error); }
      finally {
        input.disabled = false;
        if(key==='moduleDiagnostics' && input.checked && state.settings.moduleDiagnostics){
          document.getElementById('lagToggle').textContent='暂停诊断';
          document.getElementById('lagMark').disabled=false;
        }
        if(key.startsWith("module")||key==="animationMode")window.moduleCenter.refresh();
        if (key.startsWith('animation')) document.dispatchEvent(new Event('animation-settings-updated'));
        theme.disabled = state.settings.followSystem;
        if (key === 'startupTarget') showStartupTargets();
        syncRenderChoice();window.SettingsLayout.update(state.settings);
      }
    });
  }
  applyTheme(state.appearance);
  syncRenderChoice();
  if(state.bossError)showError(state.bossError);
  window.applyCategoryDefaults=async(keys,defaults)=>{
    try{
      for(const key of keys.slice().sort((a,b)=>Number(a==='flashChoice')-Number(b==='flashChoice'))){
        state.settings=await api.invoke('set-setting',key,defaults[key]);
      }
    }finally{
      const next=await api.invoke('launcher-state');
      state.settings=next.settings;
      for(const key of keys){
        const input=document.getElementById(key);
        if(!input)continue;
        if(input.type==='checkbox')input.checked=state.settings[key];
        else input.value=state.settings[key];
      }
      applyTheme(next.appearance);syncRenderChoice();syncDensityChoice();showStartupTargets();
      if(keys.some(k=>k.startsWith('animation')))document.dispatchEvent(new Event('animation-settings-updated'));
      window.SettingsLayout.update(state.settings);
    }
  };
  window.SettingsLayout.update(state.settings,state.defaults);
  window.moduleCenter.start();
  window.deskRefresh();
}
initialize().catch(showError);
