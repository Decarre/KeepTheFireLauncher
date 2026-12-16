(() => {
  const page = new URL(location.href);
  if (page.origin !== 'https://game.huoying.qq.com' || page.pathname !== '/main.html') return null;

  const isResourceHost = url => ['http:', 'https:'].includes(url.protocol) &&
    url.hostname === 'res.huoying.qq.com' && !url.port && !url.username && !url.password;
  const parseURL = (address, base) => {
    try { return new URL(address, base); }
    catch (_) { return null; }
  };
  const web = window.web;
  // Tencent emits a relative movie URL even when WebKit shows its Flash warning.
  const base = [document.baseURI, web?.host].map(value => parseURL(value))
    .find(url => url && isResourceHost(url)) || page;
  const parseMovie = address => {
    const url = address && parseURL(address, base);
    return url && isResourceHost(url) && /^\/NarutoBeta[0-9.]+Build[0-9]+\/entry\.swf$/.test(url.pathname) ? url : null;
  };
  const player = document.getElementById('entry');
  let address = player?.getAttribute('src') || player?.getAttribute('data');
  let vars = player?.getAttribute('flashvars');
  for (const param of player?.querySelectorAll('param') || []) {
    if (param.name.toLowerCase() === 'movie' && !address) address = param.value;
    if (param.name.toLowerCase() === 'flashvars' && !vars) vars = param.value;
  }
  let asset = parseMovie(address);
  try { asset ||= parseMovie(web?.getEntrySwfUrl?.()); }
  catch (_) { /* The page can still be initializing its game data. */ }
  if (!asset) return { problem: 'movie' };

  const parameters = Object.fromEntries([...asset.searchParams, ...new URLSearchParams(vars)]);
  const zone = parameters.zone_id;
  const selectedZones = ['sServerID', 'zone_id'].map(key => page.searchParams.get(key)).filter(Boolean);
  if (!/^\d{1,8}$/.test(zone) || parameters.ip !== 'zone.huoying.qq.com' ||
      selectedZones.some(selected => selected !== zone)) return { problem: 'zone' };
  let qq;
  try { qq = String(web?.getUin?.() || '').trim().replace(/^o?0*/i, ''); }
  catch (_) { return { problem: 'login' }; }
  if (!/^\d{5,12}$/.test(qq)) return { problem: 'login' };

  asset.protocol = 'https:';
  asset.search = asset.hash = '';
  return { qq, zone, asset: asset.href, parameters,
    page: Object.fromEntries(page.searchParams), userAgent: navigator.userAgent };
})()
