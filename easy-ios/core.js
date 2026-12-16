'use strict';

function createCore(storage, hasLogin = () => false) {
  // Adapt only the Node services these Easy modules need. Keep credentials out
  // of the mobile vault until the iOS session backend can manage them.
  const files = new Map();
  const {registry,config,calendar,daily} = globalThis.KeepTheFireCore;
  const adapters = {
    'shared/daily-tasks': daily,
    'shared/core/config': config,
    'shared/core/features': registry,
    'main/task-ledger': {day: calendar.day},
    crypto: {
      randomBytes(length) {
        const bytes = crypto.getRandomValues(new Uint8Array(length));
        return { toString: () => [...bytes].map(value => value.toString(16).padStart(2, '0')).join('') };
      },
    },
    path: { dirname: () => '.' },
    fs: {
      existsSync: file => storage.getItem(file) !== null,
      readFileSync: file => storage.getItem(file),
      mkdirSync() {},
      writeFileSync: (file, data) => files.set(file, data),
      renameSync(from, to) {
        storage.setItem(to, files.get(from));
        files.delete(from);
      },
    },
  };
  const loaded = new Map();
  function requireModule(id) {
    if (Object.hasOwnProperty.call(adapters, id)) return adapters[id];
    if (loaded.has(id)) return loaded.get(id).exports;
    if (!Object.hasOwnProperty.call(factories, id)) throw new Error('Missing Easy module: ' + id);
    const module = { exports: {} };
    loaded.set(id, module);
    factories[id](module, module.exports, request => {
      if (!request.startsWith('.')) return requireModule(request);
      const relative = id.split('/').slice(0, -1);
      for (const part of request.split('/')) {
        if (part === '..') relative.pop();
        else if (part !== '.') relative.push(part);
      }
      return requireModule(relative.join('/'));
    });
    return module.exports;
  }

  const { Accounts } = requireModule('main/accounts');
  const { DailyPlans } = requireModule('main/daily-plans');
  const { DailyQueue } = requireModule('main/daily-queue');
  const catalog = requireModule('shared/daily-tasks');
  const vault = {
    read() { return JSON.parse(storage.getItem('easy.accounts') ?? '[]'); },
    write(value) {
      const accounts = value.accounts.map(({ id, qq, zoneId, lastZoneId, zoneName, windowName, groupId, autoSaved }) =>
        ({ id, qq, zoneId, lastZoneId, zoneName, windowName, groupId, autoSaved }));
      storage.setItem('easy.accounts', JSON.stringify({ format: 4, groups: value.groups, accounts, passwords: {}, qqLogins: {} }));
    },
  };
  const accounts = new Accounts(vault, hasLogin);
  const plans = new DailyPlans('easy.daily-plans');
  // Editing another profile must never rebind the running queue.
  // WebKit rejects calling unbound Window timers with a clock object as receiver.
  const clock = {
    now: Date.now,
    setTimeout: (fn, delay) => globalThis.setTimeout(fn, delay),
    clearTimeout: id => globalThis.clearTimeout(id),
  };
  const queue = new DailyQueue({}, clock);

  function defaultTarget() {
    const value = storage.getItem('easy.startup-target') || '';
    const choices = accounts.startupTargets();
    return [...choices.groups, ...choices.accounts].some(target => target.value === value) ? value : '';
  }

  return {
    accounts,
    execution(send) {
      const services = createServices(requireModule, send, message => running.add(message), clock);
      const running = new DailyQueue(services, clock);
      async function bind(key) {
        if (!/^\d{5,12}:\d{1,8}$/.test(key)) throw Error('请先进入游戏');
        if (running.profile && running.profile.key !== key) throw Error('游戏角色已切换，请重新打开日常');
        await running.bindProfile(plans, key);
      }
      return {
        async command(key, action, payload = {}) {
          await bind(key);
          switch (action) {
            case 'state': return running.state();
            case 'save': return running.save(payload.items,payload.trustAfter,payload.expectedId);
            case 'create': case 'select': case 'rename': case 'delete':
              return running.configure(action,payload);
            case 'start': return running.start(payload.expectedId);
            case 'stop': return running.stop();
            case 'clearActivity': return running.clearActivity();
            default: throw Error('不支持的日常操作');
          }
        },
        async start(key, expectedId) {
          await bind(key);
          return running.start(expectedId);
        },
        stop: () => running.stop(),
        state: () => running.state(),
      };
    },
    readProfile: key => plans.readProfile(key),
    catalog,
    defaultTarget,
    setDefaultTarget(value) {
      const choices = accounts.startupTargets();
      if (value && ![...choices.groups, ...choices.accounts].some(target => target.value === value)) {
        throw new Error('请选择有效的默认启动目标');
      }
      storage.setItem('easy.startup-target', value);
    },
    startupAccountIds: () => accounts.startupAccountIds(defaultTarget()),
    async editPlan(cardId) {
      const account = accounts.find(cardId);
      if (!account) throw new Error('账号不存在');
      await queue.bindProfile(plans, plans.key(account.qq, account.zoneId));
      return queue.state();
    },
    savePlan(items, trustAfter, expectedId) { return queue.save(items, trustAfter, expectedId); },
    configurePlan(action, options) { return queue.configure(action, options); },
  };
}

globalThis.EasyMobileCore = { createCore, prepareTransfer, mobileProfile };
