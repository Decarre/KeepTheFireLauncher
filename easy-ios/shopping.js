'use strict';

globalThis.createShopping = function createShopping({send,role,blocked}) {
  const el = id => document.getElementById(id);
  const rows = new Map();
  const result = el('shopResult');
  const moduleSwitch = el('merchantModule');
  const items = el('shopItems');
  let generation = 0, loaded = false, token = '', timer, counter = 0, saving = false;
  function node(tag,text) {
    const n = document.createElement(tag);
    n.textContent = text;
    return n;
  }
  for (const group of globalThis.easyShopCatalog) {
    const section = node('details','');
    section.append(node('summary',group.label+' · '+group.items.length+' 种'));
    for (const [key,name] of group.items) {
      const row = node('div','');
      const amount = node('input','');
      amount.inputMode = 'numeric';
      amount.maxLength = 10;
      amount.placeholder = '数量';
      amount.setAttribute('aria-label',name+'数量');
      const all = node('input','');
      all.type = 'checkbox';
      all.onchange = () => { amount.disabled = all.checked; };
      const label = node('label','买剩余');
      label.prepend(all);
      row.append(node('span',name),amount,label);
      section.append(row);
      rows.set(key,{amount,all,name:group.label+' · '+name});
    }
    items.append(section);
  }
  function lock() {
    items.disabled = moduleSwitch.disabled = el('shopSave').disabled = el('shopBuy').disabled = !loaded || !!token || saving;
    el('shopCancel').hidden = !token;
    if (!token) el('shopResume').hidden = true;
  }
  function reset() {
    generation++;
    loaded = saving = false;
    token = '';
    clearTimeout(timer);
    el('shopping').open = false;
    el('merchantLog').replaceChildren();
    el('merchantState').textContent = result.textContent = el('shopRole').textContent = '';
    moduleSwitch.checked = false;
    fill({});
    lock();
  }
  function fill(plan) {
    for (const [key,{amount,all}] of rows) {
      all.checked = amount.disabled = plan[key] === null;
      amount.value = plan[key] ?? '';
    }
  }
  function read() {
    const plan = {};
    for (const [key,{amount,all,name}] of rows) {
      const value = amount.value.trim();
      if (all.checked) plan[key] = null;
      else if (value) {
        if (!/^[1-9]\d*$/.test(value) || Number(value)>2147483647) throw Error(name+' 数量必须为正整数');
        plan[key] = Number(value);
      }
    }
    return plan;
  }
  async function settings(action,value) {
    if (saving || token || !role()) return;
    const current = generation, key = role();
    saving = true;
    lock();
    el('shopRole').textContent = '当前角色 · 尾号 '+key.split(':')[0].slice(-4)+' · '+key.split(':')[1]+' 区';
    try {
      const state = await send('Purchases',[key,action,value]);
      if (current !== generation || key !== role()) return;
      if (state.status !== 'ok') throw Error(state.message || '无法读取配置');
      if (!loaded) fill(JSON.parse(state.plan));
      loaded = true;
      moduleSwitch.checked = state.module;
      el('merchantState').textContent = state.detail;
      el('merchantLog').replaceChildren(...state.history.map(r=>node('p',
        new Date(r.at).toLocaleString()+' · '+(r.store==='black-market'?'黑市':'行脚商人')+
        ' · 药水 '+r.id+' × '+r.count+' · 预计 '+r.price+' 点券')));
      if (!state.history.length) el('merchantLog').textContent = '暂无成功购买记录';
      if (action === 'plan') result.textContent = '已保存当前角色的计划，未下单';
    } catch (error) {
      if (generation === current) {
        if (action === 'module') moduleSwitch.checked = !value;
        el('merchantState').textContent = error.message;
      }
    } finally {
      if (current === generation) { saving = false; lock(); }
    }
  }
  function stop() {
    if (!token) return;
    const old = token, current = generation;
    token = '';
    clearTimeout(timer);
    lock();
    result.textContent = '已请求停止，请核对已提交的订单';
    send('Shop',['cancel','',old,role()]).catch(()=>{
      if (generation === current && !token) result.textContent = '未确认停止，请刷新游戏并核对库存';
    });
  }
  async function step(action,value='') {
    const batch = token;
    if (!batch) return;
    if (blocked()) { stop(); return; }
    el('shopResume').hidden = true;
    try {
      const reply = await send('Shop',[action,value,batch,role()]);
      if (batch !== token) return;
      const lines = (reply.results || []).map(r=>(rows.get(r.key)?.name || r.key)+' · '+(r.reason || '买入 '+r.quantity));
      if (reply.status==='running') {
        lines.unshift('正在采购 '+(rows.get(reply.current)?.name || ''));
        timer = setTimeout(()=>step('poll'),350);
      } else if (reply.status==='password') {
        el('shopResume').hidden = false;
        lines.unshift('返回游戏完成二级密码验证，再从更多进入这里，点继续购买。');
      } else {
        token = '';
        lock();
        lines.unshift(reply.message || '采购结束，请核对库存');
      }
      result.textContent = lines.join('\n');
    } catch (error) {
      if (batch === token) { stop(); result.textContent = error.message+'，请核对库存，勿重复下单'; }
    }
  }
  moduleSwitch.onchange = () => settings('module',moduleSwitch.checked);
  el('shopSave').onclick = () => {
    try { return settings('plan',JSON.stringify(read())); }
    catch (error) { result.textContent = error.message; }
  };
  el('shopBuy').onclick = () => {
    if (token || saving || !loaded) return;
    try {
      if (blocked()) throw Error('请在游戏前台停止日常或限时活动后再购买');
      const plan = read();
      const lines = Object.entries(plan).map(([k,n])=>rows.get(k).name+' × '+(n ?? '全部剩余'));
      if (!lines.length) throw Error('请先填写购买数量');
      if (!confirm([el('shopRole').textContent,'确认消耗对应商店代币购买以下商品？',...lines].join('\n'))) return;
      token = Date.now()+'-'+(++counter);
      lock();
      result.textContent = '正在检查杂货屋…';
      return step('start',JSON.stringify(plan));
    } catch (error) { result.textContent = error.message; }
  };
  el('shopResume').onclick = () => step('resume');
  el('shopCancel').onclick = stop;
  const refresh = ()=>settings('read',null);
  el('shopping').ontoggle = ()=>{ if (el('shopping').open) refresh(); };
  return {reset,stop,refresh,busy:()=>!!token};
};
