'use strict';
(() => {
  const el = id => document.getElementById(id);
  const status = el('movieStatus');
  let group = 'auto', items = [], revision = 0;
  const call = (action, id) => api.invoke('video-library', action, group, id);
  const error = e => { status.textContent = e.message || String(e); };
  const choice = el('limitChoice'), form = el('limitForm'), input = el('limitInput');
  let limitMB = 3072;
  function showLimit(value) {
    limitMB = value;
    choice.value = [...choice.options].some(option => Number(option.value) === value) ? String(value) : 'custom';
    form.hidden = choice.value !== 'custom';
    input.value = value;
  }
  async function saveLimit(value) {
    choice.disabled = input.disabled = form.querySelector('button').disabled = true;
    try {
      const settings = await api.invoke('set-setting', 'videoLimitMB', value);
      showLimit(settings.videoLimitMB);
      await refresh('auto');
    } catch (e) { showLimit(limitMB); error(e); }
    finally { choice.disabled = input.disabled = form.querySelector('button').disabled = false; }
  }
  choice.onchange = () => {
    if (choice.value !== 'custom') return saveLimit(Number(choice.value));
    form.hidden = false;
    input.focus();
    input.select();
  };
  form.onsubmit = e => { e.preventDefault(); saveLimit(input.valueAsNumber); };
  api.invoke('launcher-state').then(state => showLimit(state.settings.videoLimitMB)).catch(error);
  function button(text, run) {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = () => run(b).catch(error);
    return b;
  }
  async function remove(item) {
    const current = group;
    const label = group === 'auto' ? '自动缓存' : '导入视频';
    const accepted = await window.EasyHelp.show({confirm:true,
      title: item ? '删除这部视频？' : '清空全部' + label + '？',
      message: (item ? item.name + ' · ' + item.build : '包括搜索结果之外的全部 ' + items.length + ' 部视频') +
        (current === 'auto' ? '。不影响导入视频。开启自动缓存后再次遇到时会重新下载。' : '。不影响自动缓存。恢复需要重新导入 ZIP。'),
      accept: item ? '删除' : '清空'});
    if (!accepted || current !== group) return;
    await call(item ? 'delete' : 'clear', item && item.id);
    await refresh();
  }
  function render() {
    const q = el('movieSearch').value.trim().toLowerCase();
    const rows = items.filter(item => (item.name + ' ' + item.build).toLowerCase().includes(q));
    const list = el('movies');
    list.replaceChildren();
    if (!rows.length) list.textContent = q ? '没有匹配的视频' : group === 'auto' ? '尚未收集视频' : '尚未导入视频';
    for (const item of rows) {
      const row = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = item.name;
      const info = document.createElement('small');
      info.textContent = [item.build, cacheSizeLabel(item.bytes), new Date(item.modified).toLocaleDateString()].join(' · ');
      const preview = button('预览', async b => {
        const old = row.querySelector('img');
        if (old) { old.remove(); b.textContent = '预览'; return; }
        b.disabled = true;
        b.textContent = '读取中';
        status.textContent = '';
        try {
          const image = document.createElement('img');
          image.src = await call('preview', item.id);
          image.alt = item.name + ' 画面预览';
          list.querySelectorAll('img').forEach(img => { img.parentNode.querySelector('button').textContent = '预览'; img.remove(); });
          row.append(image);
          b.textContent = '收起';
        } catch (e) { b.textContent = '预览'; throw e; }
        finally { b.disabled = false; }
      });
      row.append(name, preview, button('删除', async () => remove(item)), info);
      list.append(row);
    }
  }
  async function refresh(next = group) {
    const version = ++revision;
    if (next !== group) el('movieSearch').value = '';
    group = next;
    const auto = group === 'auto';
    el('autoTab').setAttribute('aria-pressed', String(auto));
    el('importTab').setAttribute('aria-pressed', String(!auto));
    el('clearLearned').hidden = !auto;
    el('clearVideoCache').hidden = auto;
    const clear = el(auto ? 'clearLearned' : 'clearVideoCache');
    clear.disabled = true;
    status.textContent = '';
    el('movieStats').textContent = '正在读取…';
    items = [];
    el('movies').replaceChildren();
    const result = await call('list');
    if (version !== revision) return;
    items = result;
    clear.disabled = !items.length;
    const used = items.reduce((n,i) => n+i.bytes,0);
    const cap = limitMB * 1024 ** 2;
    el('movieStats').textContent = items.length + ' 部 · ' + cacheSizeLabel(used) + (auto ? ' / ' + cacheSizeLabel(cap) : '');
    if (auto) el('limitHint').textContent = used >= cap ?
      (used === cap ? '已达上限' : '已超出 ' + cacheSizeLabel(used-cap)) + '，已暂停新增。可提高上限或手动删除。' :
      '达到上限后暂停新增，不会自动删除。';
    render();
  }
  el('movieSearch').oninput = render;
  el('autoTab').onclick = () => refresh('auto').catch(error);
  el('importTab').onclick = () => refresh('import').catch(error);
  el('refreshMovies').onclick = () => refresh().catch(error);
  el('clearLearned').onclick = el('clearVideoCache').onclick = () => remove().catch(error);
  window.addEventListener('videos-imported', el('importTab').onclick);
  el('cachePanel').addEventListener('toggle', () => {
    if (el('cachePanel').open) refresh().catch(error);
    else el('movies').replaceChildren();
  });
})();
