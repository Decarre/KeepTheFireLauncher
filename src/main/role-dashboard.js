'use strict';
// Keep login material and guest references in the main process. Snapshot on demand.
function totals(metrics){
  // Per-process working sets, not private bytes. Count a shared PID only once.
  const seen=new Set();let kb=0,known=false;
  for(const m of metrics){
    if(!m.pid||seen.has(m.pid)||!Number.isFinite(m.memory?.workingSetSize))continue;
    known=true;seen.add(m.pid);kb+=m.memory.workingSetSize;
  }
  return known?Math.round(kb/1024):null;
}
function createDashboard(){
  const windows=new Map(),links=new Map(),identities=new Map();
  let serial=0;
  function revision(c){
    const key=JSON.stringify([c.qq,c.zoneId,c.groupId,c.windowName]);
    if(identities.get(c.id)?.key!==key)identities.set(c.id,{key,value:++serial});
    return identities.get(c.id).value;
  }
  function track(win,ids){
    windows.set(win,new Set(ids));
    win.once('closed',()=>{
      windows.delete(win);
      for(const [guest,link] of links)if(link.win===win)links.delete(guest);
    });
  }
  function attach(win,guest,c){
    const link={win,c,card:null};
    links.set(guest,link);
    guest.once('destroyed',()=>links.delete(guest));
    guest.on('did-start-navigation',(_,url,same,main)=>{
      if(main&&!same)link.confirmed=false;
    });
  }
  function identify(guest,card){
    const link=links.get(guest);
    if(!link)return;
    link.confirmed=!!card;
    link.card=card?{id:card.id,qq:card.qq,zoneId:card.zoneId}:null;
    if(card)windows.get(link.win)?.delete(card.id);
  }
  function game(card){
    for(const [guest,link] of links){
      const {win,c,card:ref}=link;
      if(!ref||ref.id!==card.id||ref.qq!==card.qq||ref.zoneId!==card.zoneId||
         guest.isDestroyed()||win.isDestroyed()||c.stopped)continue;
      const online=!!(link.confirmed&&c.loginConfirmed&&c.hasAuthenticatedPlayer());
      return {win,guest,online,task:online?(c.dailyQueue?.summary||'待命'):'待确认'};
    }
    for(const [win,ids] of windows)if(ids.has(card.id)&&!win.isDestroyed())return {win,online:false,task:'等待登录确认'};
  }
  function run(action,value,accounts,createGame,activities){
    const cards=accounts.all();
    if(action==='list'){
      for(const id of identities.keys())if(!cards.some(c=>c.id===id))identities.delete(id);
      const rows=cards.map((card,i)=>{
        const g=game(card);
        return {id:card.id,revision:revision(card),group:card.groupId,name:card.windowName?.trim()||'角色 '+(i+1),
          zone:card.zoneName||(card.zoneId?card.zoneId+' 区':'未绑定区服'),
          state:g?(g.online?'在线':'待确认'):(card.loginSaved?'未启动':'待登录'),
          task:g?.task||'—',guest:g?.guest?.id||null,window:g?.win.id||null,available:!!card.loginSaved};
      });
      return {rows,windows:windows.size,groups:accounts.groups.map(({id,name})=>({id,name}))};
    }
    if(['focus','daily','timed','records'].includes(action)){
      const selected=cards.find(c=>c.id===value?.id);
      const g=selected&&game(selected);
      if(!g||revision(selected)!==value.revision||g.win.id!==value.window||(g.guest?.id||null)!==value.guest)throw Error('窗口已变化，请刷新角色列表');
      if(action!=='focus'){
        const c=g.guest&&links.get(g.guest)?.c;
        const key=selected.qq+':'+selected.zoneId;
        if(!g.online||!c||c.readyContexts?.size!==1||c.dailyQueue?.profile?.key!==key||
           activities?.bindings.get(c)?.key!==key)throw Error('角色或任务信息尚未确认，请刷新列表');
        if(action==='records'){
          const daily=c.dailyQueue.activity.map(r=>({at:r.time,text:'日常 · '+r.message}));
          const timed=activities.history.list(key);
          return {warning:activities.history.error,rows:[...daily,...timed].sort((a,b)=>b.at-a.at).slice(0,60)};
        }
      }
      if(g.win.isMinimized())g.win.restore();
      g.win.show();g.win.focus();
      if(g.online){
        if(action==='focus')g.win.webContents.send('dashboard-select',g.guest.id);
        else g.win.webContents.send('dashboard-select',g.guest.id,action);
      }
      return;
    }
    if(action!=='launch'||!Array.isArray(value)||!value.length||new Set(value).size!==value.length)
      throw Error('请选择有效角色');
    const ids=value.map(item=>{
      const c=cards.find(card=>card.id===item.id);
      if(!c?.loginSaved||revision(c)!==item.revision||game(c)||item.zone!==(c.zoneName||(c.zoneId?c.zoneId+' 区':'未绑定区服'))||c.groupId!==item.group)
        throw Error('角色状态已变化，请刷新后重试');
      return c.id;
    });
    if(new Set(ids).size!==ids.length)throw Error('角色重复');
    createGame(ids);
  }
  return {track,attach,identify,run};
}
module.exports={createDashboard,totals};
