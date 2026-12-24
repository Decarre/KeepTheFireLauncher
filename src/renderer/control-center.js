'use strict';
(()=>{
 const el=id=>document.getElementById(id),sync=el('syncPanel'),health=el('runtimePanel');
 const role=el('syncRole'),copies=el('planCopies'),buttons=[...sync.querySelectorAll('[data-sync]')];
 let state,pending=false,serial=0,accountKey;
 function showAccount(){
  const account=state.account;
  if(!account)return;
  const key=JSON.stringify(account);
  if(accountKey===key)return;
  accountKey=key;
  el('davURL').value=account.url;
  el('davUser').value=account.user;
  const updateHint=()=>{
   const same=el('davUser').value.trim()===account.user&&el('davURL').value.trim().replace(/\/?$/,'/')===account.url;
   el('davPass').placeholder=same?'留空使用已保存的密码':'请输入应用密码';
  };
  el('davUser').oninput=el('davURL').oninput=updateHint;
  updateHint();
 }
 function options(select,items,empty){
  const before=select.value;
  if(select.dataset.items===JSON.stringify(items))return;
  select.dataset.items=JSON.stringify(items);
  select.textContent='';
  for(const [id,label] of items)select.add(new Option(label,id));
  if(!items.length)select.add(new Option(empty,''));
  if(items.some(([id])=>id===before))select.value=before;
 }
 function render(){
  if(!state)return;
  showAccount();
  options(role,state.roles.map(r=>[r.id,r.label]),'请先登录游戏角色');
  options(el('snapshotList'),state.snapshots.map(id=>[id,new Date(Number(id.slice(0,13))).toLocaleString('zh-CN')]),'暂无本机备份');
  const r=state.roles.find(r=>r.id===role.value);
  el('syncState').textContent=state.warning?state.warning:state.busy?'正在同步…':state.enabled&&state.failure?'同步失败 · 将自动重试':state.enabled?'已启用自动同步':state.configured?'自动同步已暂停':'尚未连接 · 可先使用本机备份';
  el('syncStatus').textContent=r?.status||'';
  options(copies,(r?.backups||[]).map(id=>[id,new Date(Number(id.slice(0,13))).toLocaleString('zh-CN')]),'暂无备份');
  el('resolveSync').hidden=!r?.conflict||!state.enabled;
  for(const id of ['davURL','davUser','davPass','pairCode'])el(id).disabled=pending;
  for(const b of buttons){
   const k=b.dataset.sync;
   if(k==='toggle')b.textContent=state.enabled?'暂停同步':'恢复同步';
   b.disabled=pending||state.busy||(k==='rollback'&&!state.snapshots.length)||(['export','toggle'].includes(k)&&!state.configured)||(k==='now'&&!state.enabled)||
    (k==='backup'&&!r)||(k==='restore'&&!copies.value);
  }
 }
 async function command(action){
  if(pending)return;
  const ticket=++serial;
  if(action!=='state'){pending=true;render();el('syncError').textContent='';el('connectError').textContent='';el('pairResult').hidden=true;el('pairResult').textContent='';}
  const input={id:role.value,file:copies.value};
  if(action==='rollback')Object.assign(input,{snapshot:el('snapshotList').value,groups:[...sync.querySelectorAll('.copy-groups input:checked')].map(i=>i.value)});
  if(action==='connect')Object.assign(input,{url:el('davURL').value,user:el('davUser').value,password:el('davPass').value});
  if(action==='pair')input.code=el('pairCode').value;
  try{
   const next=await window.easyIPC.invoke('profile-sync',action,input);
   if(ticket!==serial)return;
   state=next;
   if(next.code){el('pairResult').textContent='配对口令（关闭面板后隐藏）\n'+next.code;el('pairResult').hidden=false;delete next.code;}
   if(action==='now'&&!next.failure&&next.enabled)el('connectError').textContent='';
   if(action==='connect'&&next.connected===false)el('connectError').textContent=next.failure||'连接未完成';
   if(next.connected){
    el('davPass').value='';el('pairCode').value='';
    el('firstDevice').open=false;
   }
  }catch(e){el(action==='connect'?'connectError':'syncError').textContent=e.message;}
  finally{
   if(ticket===serial){pending=false;render();}
  }
 }
 for(const b of buttons)b.onclick=()=>command(b.dataset.sync);
 role.onchange=render;
 async function refresh(){
  if(sync.open)command('state');
  if(!health.open)return;
  try{
   const h=await window.easyIPC.invoke('runtime-health');
   el('lagToggle').textContent=h.diagnostics?'暂停诊断':'恢复诊断';
   el('lagMark').disabled=!h.diagnostics;
   const rows=['待调度 '+h.jobs+' 项 · 战斗资源内存缓存 '+h.memory+' MB · 资源排队 '+h.pending+' 项'];
   rows.push('独立会话 '+h.sessions+' 个 · 已释放 '+h.closed+' 个 · 已重置 '+h.resets+' 次');
   rows.push('内存压力 '+({normal:'正常',low:'偏高',critical:'很高'}[h.pressure])+' · 预读上限 '+h.capMB+' MB · 已回收 '+h.evictions+' 项');
   rows.push('磁盘战斗资源 '+h.diskFiles+' 项 · 本次写入 '+h.cacheSaves+' 项 · 本地命中 '+h.localHits+' 次 · 阵容就绪前命中 '+h.earlyHits+' 次');
   for(const t of h.frameTiming||[])rows.push('标签 '+t.id+' · 最近 '+t.frames+' 帧 · P95 '+t.p95+' ms · 最长 '+t.max+' ms · 超过 100 ms 共 '+t.over100+' 帧');
   for(const m of h.flash||[])rows.push('Flash 进程 '+m.pid+' · 工作集 '+m.memory+' MB');
   if(!h.tabs.length)rows.push('打开游戏后可查看各标签的资源适配情况。');
   if(h.core)rows.push('共享核心 '+h.core.version+' · 配置 v'+h.core.profileVersion+' · 已登记 '+h.core.count+' 项功能');
   for(const t of h.tabs){
    rows.push('标签 '+t.id+' · '+(t.visible?'可见':'后台')+' · '+(t.ready?'已就绪':'等待登录')+' · '+(t.memory??'—')+' MB',
     '目标帧率 '+(t.rate||'原版')+' · 日常 '+t.task,...t.features.map(([k,v])=>k+'　'+v));
   }
   el('healthRows').textContent=rows.join('\n');
  }catch(e){el('healthRows').textContent=e.message;}
 }
 for(const [id,op] of [['lagMark','mark'],['lagOpen','open'],['lagToggle','toggle']]){
  const button=el(id);
  button.onclick=async()=>{
   button.disabled=true;
   try{el('lagResult').textContent=await window.easyIPC.invoke('stutter-log',op);}
   catch(e){el('lagResult').textContent=e.message;}
   finally{button.disabled=false;refresh();if(op==='toggle')window.moduleCenter.refresh();}
  };
 }
 let timer;
 for(const panel of [sync,health])panel.ontoggle=()=>{
  if(!sync.open){el('pairResult').textContent='';el('pairResult').hidden=true;}
  clearInterval(timer);if(sync.open||health.open){refresh();timer=setInterval(refresh,5000);}
 };
})();
