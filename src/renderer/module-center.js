'use strict';
window.moduleCenter=(()=>{
  const el=id=>document.getElementById(id);
  const call=(name,value)=>window.easyIPC.invoke('module-center',name,value);
  const status=el('releaseStatus'),notes=el('releaseNotes'),install=el('installTrial'),panel=el('modulePanel');
  let stable=false,latest=null,busy=false,enabled=true;
  function open(target='releasePanel'){
    const node=el(target),box=node.closest('details');
    window.deskPage(box.id);
    box.open=true;
    node.scrollIntoView({block:'nearest'});
    if(node!==box)node.focus();
  }
  function show(item){
    if(item?.stable)stable=true;
    latest=item;
    el('updateDot').hidden=!item;
    install.hidden=!item?.ready;
    notes.textContent=item?.notes||'';
    status.textContent=!enabled?'在线更新已停用':!item?'没有发现更高版本':stable?'发现正式版 '+item.latest+'，请从发布页更新':
      '发现测试版 '+item.latest+(item.ready?' · 下载后验证签名':' · 缺少应用包或签名，无法安装');
    if(item?.announce){
      el('updateToast').textContent='续火 '+item.latest+' 可用';
      setTimeout(()=>{el('updateToast').textContent='';},8000);
    }
  }
  async function refresh(){
    try{
      const data=await call('list');
      stable=!!data.stable;
      el('releaseChannel').textContent=stable?'会话测试版仅提示正式版发布，不自动替换测试程序。':'测试渠道，仅接收续火 Windows 测试包。';
      const label=id=>data.modules.find(m=>m.id===id)?.label||id;
      for(const m of data.modules){
        const node=el(m.key?m.key+'State':'moduleBase');
        const state=m.state==='error'?'异常 · '+m.error:m.state==='on'?'运行中':'已停用';
        node.textContent=(m.key?'':'基础服务 · '+m.label+' · ')+m.version+' · '+state+
          (m.deps.length?' · 依赖 '+m.deps.map(label).join('、'):'');
        if(m.key==='moduleDiagnostics'&&data.paused&&m.state==='on')node.textContent+=' · 本次采样已暂停';
        if(m.key==='moduleEffects'&&m.state==='on')node.textContent+=' · '+({off:'动画模式已关闭',assist:'智能修复',full:'完整缓存'}[data.mode]);
        if(m.key==='moduleUpdates'){
          const before=enabled;
          enabled=m.state==='on';
          if(!enabled)show(null);
          else if(!before)status.textContent='可手动检查更新';
          el('manualCheck').disabled=busy||!enabled;
        }
      }
      el('moduleError').textContent='';
    }catch(e){el('moduleError').textContent=e.message;}
  }
  async function run(action){
    if(busy||!enabled)return;
    busy=true;install.disabled=true;el('manualCheck').disabled=true;
    el('cancelTrial').hidden=false;
    status.textContent=action==='install'?'正在下载并验证签名…':'正在检查当前渠道…';
    try{
      if(action==='install')status.textContent=await call(action,latest.latest);
      else{
        const item=action==='startup'?await window.easyIPC.invoke('check-for-update'):await call('check');
        if(enabled)show(item);
      }
    }catch(e){
      if(action!=='install')show(null);
      status.textContent=enabled?'操作未完成 · '+e.message:'在线更新已停用';
    }finally{
      busy=false;install.disabled=false;el('manualCheck').disabled=!enabled;el('cancelTrial').hidden=true;
    }
  }
  panel.ontoggle=()=>{if(panel.open)refresh();};
  el('goEffects').onclick=()=>open('animationMode');
  el('goRuntime').onclick=()=>open('runtimePanel');
  el('goUpdate').onclick=()=>open();
  el('manualCheck').onclick=()=>run('check');
  el('cancelTrial').onclick=()=>call('cancel').catch(e=>{status.textContent=e.message;});
  el('releasePage').onclick=()=>window.easyIPC.invoke('open-releases').catch(e=>{status.textContent=e.message;});
  install.onclick=()=>run('install');
  return {open,refresh,async start(){await refresh();await run('startup');}};
})();
