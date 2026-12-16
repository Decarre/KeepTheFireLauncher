// Full IDs only. Local opt-in and simulated bridge tests do not certify imported automation.
const verifiedImports = Object.freeze([]);
function mobileProfile(version, data) {
  return globalThis.KeepTheFireCore.config.executionView(version, data, verifiedImports);
}
// Only project fields the mobile app can consume. Never serialize the desktop vault.
function prepareTransfer(input) {
  const invalid = () => { throw Error('导入文件格式错误或包含不支持的设置'); };
  if (input?.format !== 'easy-ios-1' || input.daily?.format !== 2 ||
      !input.daily.plans || typeof input.daily.plans !== 'object' || Array.isArray(input.daily.plans)) invalid();
  const { groups, accounts, settings } = input;
  if (!Array.isArray(accounts) || !Array.isArray(groups) || !settings) invalid();
  const text = (s, max = 120) => {
    if (typeof s !== 'string' || s.length > max) invalid();
    return s;
  };
  const groupList = groups.map(({id,name}) => ({id:text(id), name:text(name)}));
  const cards = accounts.map(a => {
    if (!/^\d{5,12}$/.test(text(a.qq)) || !/^\d{1,8}$/.test(text(a.zoneId)) ||
        !groupList.some(g => g.id === a.groupId)) invalid();
    return {id:text(a.id), qq:a.qq, zoneId:a.zoneId, lastZoneId:a.zoneId,
      zoneName:text(a.zoneName ?? ''), windowName:text(a.windowName ?? ''), groupId:a.groupId, autoSaved:a.autoSaved === true};
  });
  if (new Set(cards.map(a => a.id)).size !== cards.length ||
      new Set(cards.map(a => a.qq + ':' + a.zoneId)).size !== cards.length) invalid();
  const { flashQuality, audioVolume, muted, gameFrameRate } = settings;
  if (!['low','medium','high'].includes(flashQuality) || ![0,60].includes(gameFrameRate) ||
      !Number.isInteger(audioVolume) || audioVolume < 0 || audioVolume > 100 || typeof muted !== 'boolean') invalid();
  const display = {flashQuality, audioVolume, muted, gameFrameRate};
  for (const k of ['mapPlayersHidden','isolateMapPlayers','ninjaPins','missionCardsAssist','weaponTrainingAssist','autoDamo','autoNinjaJigsaw']) {
    if (settings[k] !== undefined && typeof settings[k] !== 'boolean') invalid();
    if (settings[k] !== undefined) display[k] = settings[k];
  }
  const values = {
    'easy.accounts': JSON.stringify({format:4,groups:groupList,accounts:cards,passwords:{},qqLogins:{}}),
    'easy.daily-plans': JSON.stringify(input.daily),
    'easy.display': JSON.stringify(display),
  };
  const core = createCore({getItem:key => values[key] ?? null, setItem:(k,v) => { values[k] = v; }});
  core.setDefaultTarget(text(settings.startupTarget));
  let count = 0, tasks = 0;
  const plans = {}, localPlans = {}, blocked = new Set();
  for (const key of Object.keys(input.daily.plans)) {
    if (!/^\d{5,12}:\d{1,8}$/.test(key)) invalid();
    const profile = core.readProfile(key);
    const configurations = profile.configurations.map(c => {
      count++;
      const seen = new Set();
      const items = c.items.map(({type,enabled,options}) => {
        if (typeof type !== 'string' || !core.catalog.tasks.some(t => t.type === type) ||
            typeof enabled !== 'boolean' || seen.has(type)) invalid();
        seen.add(type);
        tasks++;
        return {type,enabled,options:core.catalog.normalize(type,options)};
      });
      return {id:text(c.id),name:text(c.name),items,options:{trustAfter:c.options?.trustAfter === true}};
    });
    const dailyProfile = {activeId:profile.activeId,configurations};
    plans[key] = globalThis.KeepTheFireCore.config.decodeProfile(1,{daily:dailyProfile}).daily;
    const execution = mobileProfile(1,{daily:plans[key]});
    localPlans[key] = execution.view.daily;
    for (const id of execution.blocked) blocked.add(id);
  }
  const daily = {format:2,plans};
  values['easy.daily-plans'] = JSON.stringify({format:2,plans:localPlans});
  const file = {format:input.format,groups:groupList,accounts:cards,daily,settings:{...display,startupTarget:settings.startupTarget}};
  const summary = cards.length + ' 个角色，' + count + ' 套日常配置，' + tasks + ' 项任务';
  return {file, values, summary, blocked:[...blocked]};
}
