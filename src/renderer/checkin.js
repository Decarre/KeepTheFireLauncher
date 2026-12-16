'use strict';
window.KtfCheckin=(()=>{
  const errors={
    other:'另一份 HYOL 助手正在运行，请先退出它。',
    running:'请先退出 HYOL 助手，包括托盘中的窗口，再更新。',
    busy:'正在处理，请稍后再试。',tray:'助手已在运行，请从托盘打开。',
    missing:'请先拖入原作者的 EXE 安装包。',
    invalid:'请选择 HYOL 桌面助手的 x64 EXE 安装包。',
    package:'无法解包。请检查安装包是否完整，或是否更换了封装格式。',
    link:'检测到目录联接，请使用续火内的独立目录。',
    older:'安装包版本低于当前版本，已停止更新。',
    failed:'操作失败，请检查助手文件和目录权限。'
  };
  let active;
  function close(){
    if(!active)return false;
    active.close();
    return true;
  }
  let launching=false,notice;
  async function launch(){
    if(launching)return;
    launching=true;
    const source=active;
    if(notice)notice.remove();
    try{
      const result=await window.easyIPC.invoke('checkin','open').catch(()=>({error:'failed'}));
      if(active!==source)return;
      if(result.opened){if(source)close();return;}
      const message=errors[result.error]||errors.failed;
      if(source){source.note.textContent=message;return;}
      const status=document.createElement('div');
      status.className='hyol-status';
      status.setAttribute('role','status');
      status.textContent=message+' 可右键管理助手。';
      document.body.appendChild(status);
      notice=status;
      setTimeout(()=>status.remove(),4500);
    } finally {launching=false;}
  }
  function manage(button,error,input){
    if(notice)notice.remove();
    if(active){active.note.textContent=error||'';return;}
    const panel=document.createElement('dialog');
    panel.className='hyol';
    panel.setAttribute('aria-label','HYOL 桌面助手');
    panel.innerHTML='<div class="hy-head"><strong>HYOL 桌面助手</strong><button aria-label="关闭">×</button></div>'+
      '<p class="hy-version">正在读取版本…</p><button class="hy-start">打开签到助手 ↗</button>'+
      '<button class="hy-drop"><b>拖入新版 EXE 安装包</b><br>或点击选择文件</button>'+
      '<p role="status"></p>';
    const [exit,start,drop]=panel.querySelectorAll('button');
    const note=panel.querySelector('[role=status]'),version=panel.querySelector('.hy-version');
    const state=active={note,close(){
      panel.close();panel.remove();active=null;button.focus();
    }};
    note.textContent=error||'与本机独立版 HYOL 共用设置。更新仅替换续火内的程序副本，保留上一版。';
    exit.onclick=close;
    panel.oncancel=e=>{e.preventDefault();close();};
    start.onclick=launch;
    let updating=false;
    async function update(file){
      if(updating)return;
      updating=true;
      start.disabled=drop.disabled=true;
      note.textContent='正在检查安装包…';
      try{
        const data=await window.easyIPC.invoke('checkin','update',file);
        if(data.version)version.textContent='当前版本   v'+data.version;
        note.textContent=data.same?'已是相同版本，无需更新。':data.updated?'更新完成，可以打开助手。':
          data.cancelled?'已取消，文件未变动。':errors[data.error]||errors.failed;
      }catch(_){note.textContent=errors.failed;}
      finally {updating=false;start.disabled=drop.disabled=false;}
    }
    drop.onclick=()=>update();
    panel.ondragover=e=>{e.preventDefault();drop.classList.add('hover');};
    panel.ondragleave=()=>drop.classList.remove('hover');
    panel.ondrop=e=>{
      e.preventDefault();e.stopPropagation();drop.classList.remove('hover');
      const files=e.dataTransfer.files;
      if(files.length!==1 || !files[0].path)note.textContent=errors.invalid;
      else update(files[0].path);
    };
    document.body.appendChild(panel);
    panel.showModal();
    start.focus();
    window.easyIPC.invoke('checkin','info').then(data=>{
      version.textContent=data.version?'当前版本   v'+data.version:'未检测到可用版本';
      if(input && active===state)update(input);
    }).catch(()=>{version.textContent=errors.failed;});
  }
  const game=document.getElementById('btn-checkin'),home=document.getElementById('openHyol');
  if(home)home.onclick=()=>manage(home);
  if(game){
    game.oncontextmenu=e=>{e.preventDefault();manage(game);};
    game.ondragover=e=>e.preventDefault();
    game.ondrop=e=>{
      e.preventDefault();e.stopPropagation();
      const files=e.dataTransfer.files;
      if(files.length===1 && files[0].path)manage(game,'',files[0].path);
      else manage(game,errors.invalid);
    };
  }
  return {open:launch,close};
})();
