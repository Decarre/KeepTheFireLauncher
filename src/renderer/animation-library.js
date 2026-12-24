'use strict';
(() => {
  const el = (id) => document.getElementById(id);
  const note = el('animNote');
  const tabs = [...el('cacheNav').querySelectorAll('button')];
  for (const tab of tabs)
    tab.onclick = () => {
      for (const other of tabs) {
        other.setAttribute('aria-pressed', String(other === tab));
        el(other.getAttribute('aria-controls')).hidden = other !== tab;
      }
      if (!el('battleLibrary').hidden) reload();
      if (!el('videoLibrary').hidden) el('refreshMovies').click();
    };
  const size = cacheSizeLabel;
  const fail = (e) => {
    note.textContent = e.message || String(e);
  };
  function action(label, run) {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = async () => {
      button.disabled = true;
      try {
        await run();
      } catch (e) {
        fail(e);
      } finally {
        button.disabled = false;
      }
    };
    return button;
  }
  let current = 0,
    previousRows = '';
  async function refresh(op = 'list', id, token) {
    const version = ++current;
    const info = await api.invoke('animation-library', op, id, token);
    if (version !== current) return;
    el('animSummary').textContent =
      size(info.used) + ' / ' + size(info.cap) + '　预读 ' + info.hot + ' 项 · ' + size(info.memory);
    el('animUsage').value = (100 * info.used) / info.cap;
    if (document.activeElement !== el('animMB')) el('animMB').value = info.cap / 1048576;
    el('animUnused').disabled = !info.ready;
    const mode = el('animationMode').value;
    const enabled = mode === 'full',
      focus = mode === 'assist';
    el('animFullOptions').hidden = el('animOrder').hidden = !enabled;
    el('animAssistOptions').hidden = !focus;
    el('animStorage').hidden = mode === 'off';
    el('animTuning').hidden = mode === 'off';
    el('animUnused').title = info.ready ? '' : '等待所有已登录账号完成阵容识别';
    const k = info.assist;
    if (focus)
      el('animSummary').textContent = '磁盘 ' + size(info.used) + ' / ' + size(info.cap) +
        ' · 本地命中 ' + info.hits + ' 次 · 浏览器命中 ' + k.hits + ' 次';
    el('animUsage').hidden = false;
    note.textContent = focus
      ? [
          info.status || '等待游戏阵容',
          '已准备 ' + k.ready + ' / ' + k.count + ' 项，本次写入 ' + info.saves + ' 项',
          info.errors ? '保存失败 ' + info.errors + ' 项' : '',
          info.used >= info.cap ? '已达磁盘上限' : '',
          k.flashReady || k.pending ? 'Flash 就绪 ' + k.flashReady + ' 项，等待 ' + k.pending + ' 项' : '',
          k.retries ? '已补请求 ' + k.retries + ' 次' : '',
          k.failed ? '失败 ' + k.failed + ' 项' : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : [
          !enabled ? '自动收集和预读已关闭' : info.status || '等待登录游戏并读取普通阵容',
          enabled && info.ready ? '新增或更新 ' + info.saves + ' 项，命中 ' + info.hits + ' 次' : '',
          info.pending ? '准备中 ' + info.pending + ' 项' : '',
          info.errors ? '本次失败 ' + info.errors + ' 项，使用游戏原资源' : '',
          info.used >= info.cap ? '已达容量上限，暂停新增' : '',
        ]
          .filter(Boolean)
          .join(' · ');
    const rows = el('animRows');
    const key = JSON.stringify(info.groups);
    if (key === previousRows) return;
    previousRows = key;
    const opened = new Set([...rows.querySelectorAll('details[open]')].map((d) => d.dataset.owner));
    rows.replaceChildren();
    for (const g of info.groups) {
      const line = document.createElement('div'),
        details = document.createElement('details');
      details.dataset.owner = g.id;
      details.open = opened.has(g.id);
      const title = document.createElement('summary');
      title.textContent =
        (g.active && g.id !== 'shared' ? '上阵 · ' : '') +
        g.name +
        '　' +
        g.files.length +
        ' 项 · ' +
        size(g.size);
      details.append(title);
      for (const file of g.files) {
        const entry = document.createElement('small');
        entry.textContent =
          file.key.replace('assets/battle/', '') + ' · ' + size(file.size) + ' · ' + file.build;
        details.append(entry);
      }
      const pin = action(g.locked ? '解锁' : '锁定', () => refresh('pin', g.id));
      const remove = action('删除', () => confirmRemoval('delete', g));
      remove.disabled = g.locked || !g.files.length;
      line.append(details, pin, remove);
      rows.append(line);
    }
  }
  async function confirmRemoval(op, g) {
    const title = g
      ? '删除「' + g.name + '」的缓存？'
      : op === 'unused'
        ? '清理未上阵忍者？'
        : '清空未锁定的战斗动画？';
    const plan = await api.invoke('animation-library', 'preview', { action: op, id: g?.id });
    if (!plan.entries) {
      note.textContent = '没有可清理的缓存';
      return;
    }
    if (
      await window.EasyHelp.show({
        confirm: true,
        title,
        accept: '确认清理',
        message:
          '涉及 ' +
          plan.entries +
          ' 条记录，预计删除 ' +
          plan.count +
          ' 个文件，释放 ' +
          size(plan.bytes) +
          '。锁定项和仍在共享的文件会保留。不会清理奥义视频或浏览器缓存。',
      })
    )
      await refresh(op, g?.id, plan.token);
  }
  const reload = () => refresh().catch(fail);
  let timer;
  function watch() {
    clearInterval(timer);
    if (!el('cachePanel').open || document.hidden) return;
    reload();
    timer = setInterval(() => {
      if (!el('battleLibrary').hidden) reload();
    }, 3000);
  }
  el('cachePanel').addEventListener('toggle', watch);
  el('effectsPanel').addEventListener('toggle',()=>{if(el('effectsPanel').open)reload();});
  document.addEventListener('visibilitychange', watch);
  el('animRefresh').onclick = () => refresh('rescan').catch(fail);
  document.addEventListener('animation-settings-updated', reload);
  el('animUnused').onclick = () => confirmRemoval('unused').catch(fail);
  el('animClear').onclick = () => confirmRemoval('clear').catch(fail);
  el('animCap').onsubmit = async (event) => {
    event.preventDefault();
    try {
      window.SettingsLayout.update(await api.invoke('set-setting', 'animationLimitMB', el('animMB').valueAsNumber));
      await refresh();
    } catch (e) {
      fail(e);
    }
  };
})();
