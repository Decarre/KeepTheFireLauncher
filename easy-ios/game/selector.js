(() => {
  if (location.origin !== 'https://huoying.qq.com' ||
      !/^\/server\/website(?:\/|\/index\.shtml)?$/.test(location.pathname)) return;
  const login = document.querySelector('.login_info');
  if (!login || document.getElementById('easy-server-picker')) return;

  const create = (tag, text) => {
    const item = document.createElement(tag);
    if (text) item.textContent = text;
    return item;
  };
  const picker = create('details');
  picker.id = 'easy-server-picker';
  picker.style.cssText = 'padding:12px;margin:12px auto;background:#28232a;color:#fff;max-width:460px;position:relative;z-index:10';
  const title = create('summary', '查找区服');
  const search = create('input');
  search.type = 'search';
  search.placeholder = '区服数字或名称';
  search.setAttribute('aria-label', '区服数字或名称');
  search.style.cssText = 'width:100%;box-sizing:border-box;padding:8px;color:#222;background:#fff';
  const state = create('p');
  state.setAttribute('role', 'status');
  const results = create('div');
  results.style.cssText = 'max-height:230px;overflow:auto;display:grid;gap:5px';
  picker.append(title, search, state, results);
  login.insertAdjacentElement('afterend', picker);

  const ready = () => typeof window.loginNew === 'function' && Boolean(window.all_JSON_server);
  const catalog = () => window.all_JSON_server || window.JSON_server || {};
  const render = () => {
    const input = search.value.trim().toLowerCase();
    const servers = Object.entries(catalog()).filter(([id, item]) => /^\d{1,8}$/.test(id) &&
      typeof item?.sServerName === 'string' &&
      (!input || id === input || item.sServerName.toLowerCase().includes(input)));
    state.textContent = !ready() ? '正在等待腾讯选区组件。' :
      !servers.length ? '未找到区服，请换一个名称或区号。' :
      servers.length > 20 ? '可输入区服名称或区号缩小范围。' : '';
    results.replaceChildren(...servers.slice(-20).reverse().map(([id, item]) => {
      const available = String(item.sServerStatus) !== '0';
      const control = create('button', item.sServerName + (available ? '' : ' · 维护中'));
      control.type = 'button';
      control.style.cssText = 'padding:8px;color:#fff;background:#503d38;border:1px solid #b79077;border-radius:4px';
      control.disabled = !available;
      control.addEventListener('click', () => {
        if (!document.getElementById('check1')?.checked || !document.getElementById('check2')?.checked) {
          state.textContent = '请先查看并勾选腾讯页面上的两项协议。';
          return;
        }
        if (!ready()) { state.textContent = '腾讯选区组件暂未就绪，请点重载。'; return; }
        try {
          state.textContent = '正在通过腾讯页面进入所选区服…';
          window.loginNew(Number(id));
        } catch (_) { state.textContent = '腾讯选区组件启动失败，请点重载后再试。'; }
      });
      return control;
    }));
  };
  search.addEventListener('input', render);
  picker.addEventListener('toggle', () => { if (picker.open) render(); });

  const loadScript = (src, charset) => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.charset = charset;
    script.addEventListener('load', resolve, { once: true });
    script.addEventListener('error', reject, { once: true });
    script.src = src;
    document.head.append(script);
  });
  const recover = async () => {
    if (ready()) return;
    if (!window.configJs || !window.commConfigJs || !window.JSON_server || !window.milo) return;
    const dependencies = [
      ['FileLoadManager', 'fileloadmanager.js'],
      ['FloaterManager', 'floatermanager.js'],
      ['CookieManager', 'htmlmanager.js'],
    ];
    try {
      for (const [global, file] of dependencies) {
        if (!window[global]) await loadScript('https://ossweb-img.qq.com/images/js/basic/' + file, 'gb2312');
      }
      if (!ready()) await loadScript('https://huoying.qq.com/server/website/CommWebGameSelect_website.js?sGameKind=hyol', 'gb2312');
    } finally { if (picker.open) render(); }
  };
  const start = () => recover().catch(() => {
    if (picker.open) state.textContent = '腾讯选区组件暂未载入，请点重载。';
  });
  if (document.readyState === 'complete') start();
  else addEventListener('load', start, { once: true });
})()
