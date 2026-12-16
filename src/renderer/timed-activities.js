'use strict';
function mountTimedActivities(root,invoke,id,overview,close){
 const events={battlefield:'仙界战场',arena:'仙界竞技场',autoWar:'普通忍界大战',autoCross:'跨服忍界大战',beast:'组织通灵兽',fox:'九尾入侵'};
 const wars=['autoWar','autoCross'];
 const toggles=['battlefield','arena',...wars,'autoFox','visual'];
 const days=[1,2,3,4,5,6,0];
 function boss(k){
  const beast=k==='beast';
  const hint=beast?'请保持游戏在前台，无法确认时停止。自动检查是否开放，未开放就跳过。进场后按剩余次数开战，每次战斗 3 秒后撤退并确认奖励。':
   '默认只进场，请自行开启自动战斗。勾选撤退后，原生模式会在开战时尝试开启自动战斗，确认战斗持续 3 秒后撤退一次。';
  return '<small class="activity-hint">'+hint+'</small>'+
   (beast?'<label><span>自动抓捕组织通灵兽</span><input type="checkbox" name="beastCapture"></label>'+
    '<div data-schedule hidden><div class="activity-days">'+
    '<label><input type="radio" name="beastMode" value="auto" checked>自动识别</label>'+
    '<label><input type="radio" name="beastMode" value="manual">手动设置</label></div>'+
    '<div data-reservation hidden><div class="activity-days">'+days.map((d,i)=>
     '<label><input type="checkbox" data-day="'+d+'">周'+'一二三四五六日'[i]+'</label>').join('')+
    '</div><label><span>预约时间（北京时间）</span><input type="text" name="captureTime" maxlength="5" value="18:00"></label></div>'+
    '<small data-policy></small><small data-capture></small></div>':
    '<label>周四自动进场（仅进场，不自动撤退）<input type="checkbox" name="autoFox"></label>'+
    '<small data-fox></small><label>手动启动时开战 3 秒后撤退一次<input type="checkbox" name="retreat"></label>')+
   '<button type="button" class="activity-auto" data-kind="'+k+'" data-round="auto">'+(beast?'检查并抓捕':'进入九尾')+'</button>';
 }
 // Keep paired time rows together where the in-game calendar doesn't distinguish slots.
 const calendar=[
  ['08:00',...Array(5).fill('羁绊对决'),'羁绊对决<br>组队副本','羁绊对决<br>组队副本'],
  ['11:00<br>18:00',...Array(7).fill('押镖劫掠')],
  ['15:00<br>15:30','','','','','','喵问答<br>仙界竞技场','斗祭竞技场'],
  ['18:00<br>18:30','','','','拯救人柱力','拯救人柱力<br>喵问答','','拯救人柱力'],
  ['19:30','斗祭战场','仙界战场','忍界大战<br>跨服忍战','斗祭战场','试炼之地','忍界大战<br>跨服忍战','仙界战场'],
  ['20:10<br>20:20','','叛忍再临','','九尾入侵','','','']
 ];
 const weekTable='<details class="timed-week"><summary>每周开放时间 · 北京时间</summary>'+
  '<div><table aria-label="游戏活动周历"><thead><tr><th>时间</th>'+days.map(d=>'<th scope="col">周'+'日一二三四五六'[d]+'</th>').join('')+
  '</tr></thead><tbody>'+calendar.map(([time,...slots])=>'<tr><th scope="row">'+time+'</th>'+slots.map(slot=>'<td>'+(slot||'—')+'</td>').join('')+'</tr>').join('')+
  '</tbody></table></div><small>按游戏周历列出开放时间。同一格的两行时间不代表起止区间。仅活动列表中已开启的项目会自动执行。</small></details>';
 const keys=Object.keys(events);
 function row(k){
  const content=k==='fox'||k==='beast'?boss(k):
   wars.includes(k)?
    '<label><span>有资格时自动进场 · 实验性</span><input type="checkbox" name="'+k+'"></label>'+
    '<small class="activity-hint">周三、周六 19:30 起检查资格，最晚检查至 23:00。以游戏实际开放状态为准，可能打开组织页面。两项都开时优先跨服。请自行报名和战斗。识别人满就停止本轮，请手动鼓舞（自动鼓舞待开发）。未确认进场最多重试 3 次。</small>'+
    '<small data-gvg></small>':
   '<label><span>到点自动报名并尝试进场</span><input type="checkbox" name="'+k+'"></label>';
  return '<details class="timed-row" data-activity="'+k+'"><summary><strong>'+events[k]+
   (k==='fox'?' · 未经测试':'')+'</strong><span data-timing></span><small data-state></small></summary>'+
   '<div class="timed-options">'+content+'</div></details>';
 }
 root.innerHTML='<h4 class="task-heading">活动列表 <span>'+keys.length+' 项</span><small>北京时间 · 按角色保存</small></h4>'+
  weekTable+'<form><fieldset disabled>'+keys.map(row).join('')+
  '<div class="timed-options"><label>手动抓捕和九尾撤退使用画面识别<input type="checkbox" name="visual"></label>'+
  '<small>定时任务始终使用原生控件。手动启动默认也使用原生控件，进入战斗后尝试开启自动战斗。画面模式需要前台 16:9，模拟点击，需自行开启自动战斗。九尾自动进场仍不撤退。</small></div>'+
  '<details class="timed-history"><summary>最近执行记录 · 北京时间</summary><div></div></details>'+
  '<div class="timed-save"><p role="status">正在读取角色设置…</p><button type="submit">保存限时设置</button></div></fieldset></form>';
 const rows={};
 for(const k of keys)rows[k]=root.querySelector('[data-activity="'+k+'"]');
 for(const row of Object.values(rows))row.ontoggle=()=>{
  if(row.open)for(const other of Object.values(rows))if(row!==other)other.open=false;
 };
 const form=root.querySelector('form'),fields=form.querySelector('fieldset'),status=form.querySelector('p[role=status]');
 let data,closed=false,interval,inFlight;
 form.elements.retreat.onchange=()=>{
  form.querySelector('[data-kind=fox]').textContent=form.elements.retreat.checked?'进场并等待撤退':'进入九尾';
 };
 const reservations=[...form.querySelectorAll('[data-day]')];
 function showSchedule(){
  const manual=form.elements.beastMode.value==='manual';
  form.querySelector('[data-schedule]').hidden=!form.elements.beastCapture.checked;
  form.querySelector('[data-reservation]').hidden=!manual;
  form.querySelector('[data-policy]').textContent=(manual?'每周选 1–2 天，预约时间起至 23:00':'每天 18:00–23:00（北京时间）')+
   '，角色在前台且空闲时每分钟检查。保存后生效，自动消耗剩余次数。';
 }
 form.elements.beastCapture.onchange=showSchedule;
 for(const mode of form.querySelectorAll('[name=beastMode]'))mode.onchange=showSchedule;
 const dirty=new Set();
 form.addEventListener('input',event=>{
  const key=event.target.name==='visual'?'visual':event.target.closest('[data-activity]')?.dataset.activity;
  if(!data||!key||event.target.name==='retreat')return;
  dirty.add(key);
  status.textContent='限时设置尚未保存，请点击右下角保存';
  draw();
 });
 const offset=8*3600000,day=86400000;
 function countdown(ms){
  const seconds=Math.ceil(ms/1000);
  return (seconds>=86400?Math.floor(seconds/86400)+' 天 ':'')+new Date(seconds*1000).toISOString().slice(11,19);
 }
 function draw(){
  const now=Date.now(),value=data.value,upcoming=[];
  const midnight=Math.floor((now+offset)/day)*day-offset;
  const today=new Date(now+offset).getUTCDay()||7;
  const table=root.querySelector('.timed-week table');
  if(table.dataset.today!==String(today)){
   table.dataset.today=String(today);
   for(const tr of table.rows)for(const cell of tr.cells)cell.classList.toggle('today',cell.cellIndex===today);
  }
  function next(week,hour,minute,endHour){
   for(let i=0;i<=7;i++){
    const date=midnight+i*day;
    if(week.includes(new Date(date+offset).getUTCDay())&&now<date+endHour*3600000)
     return date+(hour*60+minute)*60000;
   }
  }
  function display(k,label,start,enabled,live,finished=false){
   const remaining=start>now?countdown(start-now):'';
   rows[k].querySelector('[data-timing]').textContent=label;
   rows[k].querySelector('[data-state]').textContent=dirty.has(k)?'待保存':k==='fox'&&!enabled?'仅手动':
    !enabled?'未开启':remaining?remaining:live;
   rows[k].classList.toggle('is-enabled',enabled);
   if(enabled)upcoming.push({k,start,remaining,live,finished});
  }
  for(const k of ['arena','battlefield']){
   const w=data.windows[k];
   const finished=w.finished||now>=w.end;
   display(k,k==='arena'?'周六 15:30':'周二、周日 19:30',w.start,value[k],
    finished?'本场检查结束':data.fairyActive?'正在检查报名与进场':'等待角色登录',finished);
  }
  for(const k of wars){
   display(k,'周三、周六 19:30',data.windows.war.start,value[k],data.gvg||'等待资格检查',now>=data.windows.war.end);
   rows[k].querySelector('[data-gvg]').textContent=value[k]?data.gvg||'':'';
  }
  const manual=value.beastMode==='manual',week=manual?value.captureDays:days;
  const time=manual?value.captureTime:'18:00';
  const [hour,minute]=time.split(':').map(Number);
  const label=manual&&week.length?week.map(d=>'周'+'日一二三四五六'[d]).join('、')+' '+time:'自动识别 · 18:00–23:00';
  const reserved=data.reserved;
  const start=next(week,hour,minute,23);
  display('beast',label,start,value.beastCapture,data.captureStatus||'等待前台检查',reserved&&start<=now);
  const fox=next([4],20,10,21);
  display('fox','周四 20:10 进场 · 20:20 开战',fox,value.autoFox,data.foxStatus||'等待前台检查',data.foxReserved&&fox<=now);
  upcoming.sort((a,b)=>a.start-b.start);
  const first=upcoming.find(item=>!item.finished);
  overview.textContent='已开启 '+upcoming.length+' 项'+(first?'　'+events[first.k]+' '+(first.remaining||first.live):'');
 }
 async function sync(save){
  if(closed || (inFlight && (!save || inFlight.save)))return;
  // A user write supersedes a pending poll. Ignore its late response and cleanup.
  const request={save};
  inFlight=request;
  const value={};
  for(const k of toggles)value[k]=form.elements[k].checked;
  if(save){
   value.beastCapture=form.elements.beastCapture.checked;
   value.beastMode=form.elements.beastMode.value;
   value.captureDays=reservations.filter(el=>el.checked).map(el=>Number(el.dataset.day));
   value.captureTime=form.elements.captureTime.value.trim();
   if(!value.beastCapture||value.beastMode==='auto'){
    value.captureTime=data.value.captureTime||'18:00';
    value.captureDays=data.value.captureDays||[];
   }
   if(value.beastCapture&&!data.value.beastCapture&&
      !window.confirm('保存后该角色会在活动开放时自动进场，用完剩余攻击次数。切换标签可停止，当天不会自动重试。确认开启？')){
    inFlight=null;return;
   }
   fields.disabled=true;
  }
  try{
   const payload=save?{value,token:data.token}:null;
   const next=await invoke('timed-activities',id,payload);
   if(closed||inFlight!==request)return;
   if(next.switches?.some(key=>!form.elements[key]))throw Error('限时任务配置与界面版本不匹配');
   if(!save&&data&&data.token!==next.token){status.textContent='角色或配置已变化，请重新打开活动页';clearInterval(interval);overview.textContent='限时设置已变化，请重新打开';data=null;return;}
   form.querySelector('[data-capture]').textContent=next.captureStatus||'';
   form.querySelector('[data-fox]').textContent=next.foxStatus||'周四 20:10–21:00，角色在前台且空闲时自动进场。';
   if(!data||save){
    dirty.clear();
    form.elements.beastCapture.checked=!!next.value.beastCapture;
    form.elements.beastMode.value=next.value.beastMode||'auto';
    form.elements.captureTime.value=next.value.captureTime||'18:00';
    for(const el of reservations)el.checked=(next.value.captureDays||[]).includes(Number(el.dataset.day));
    showSchedule();
    for(const k of toggles)form.elements[k].checked=!!next.value[k];
    status.textContent=save?'设置已保存':'仅在角色在线时生效，保存后覆盖仙界默认设置';
   }
   const history=form.querySelector('.timed-history div');
   const lines=(next.history||[]).map(r=>new Date(r.at+offset).toISOString().slice(5,19).replace('T',' ')+'  '+r.text);
   if(next.historyError)lines.unshift(next.historyError);
   const text=lines.join('\n')||'暂无记录';
   if(history.textContent!==text)history.textContent=text;
   data=next;draw();
  }catch(e){if(!closed&&inFlight===request)status.textContent=e.message;}
  finally{if(inFlight===request){inFlight=null;fields.disabled=!data;}}
 }
 for(const button of form.querySelectorAll('[data-round]')){
  button.onclick=()=>{
   if(!data||inFlight?.save)return;
   if(dirty.size){status.textContent='请先保存限时设置，再手动执行';return;}
   const {kind,round:action}=button.dataset;
   const retreat=kind==='fox'&&form.elements.retreat.checked;
   const message=kind==='beast'?'活动开放时会进场并用完剩余攻击次数（最多两次），每次战斗 3 秒后撤退并确认奖励。':
    retreat?'九尾未经实测。'+(data.value.visual?'请自行开启自动战斗。':'开战后尝试开启自动战斗。')+'检测到战斗持续 3 秒将撤退一次，可能影响奖励。':'九尾未经实测。本次仅进场，不会撤退。';
   if(!window.confirm((data.value.visual&&(kind==='beast'||retreat)?'将使用社区画面识别模拟点击。':'')+message+'切换标签可停止。确定继续？'))return;
   const token=data.token;
   close();
   invoke('activity-round',id,{action,kind,token,retreat}).catch(e=>window.alert(e.message));
  };
 }
 form.onsubmit=e=>{e.preventDefault();if(data)sync(true);};
 let ticks=0;
 interval=setInterval(()=>{if(data)draw();if(++ticks%5===0)sync(false);},1000);
 sync(false);
 return {count:keys.length,canClose:()=>!inFlight?.save&&(!dirty.size||window.confirm('限时设置尚未保存，确定放弃更改？')),dispose(){closed=true;clearInterval(interval);}};
};

window.EasyTimed=(()=>{
 let dismiss,toast,timer;
 const invoke=(...args)=>window.easyIPC.invoke(...args);
 function open(id,restore){
  dismiss?.();
  if(!id){window.alert('请先进入游戏角色');return;}
  const layer=document.createElement('div');
  layer.className='daily-overlay ktf-timed';
  layer.innerHTML=`<section class="daily-page" role="dialog" aria-modal="true" aria-label="限时任务">
   <header class="daily-header"><div><h2>限时任务</h2><p>正在读取活动时间…</p></div>
   <button class="daily-close" aria-label="关闭限时任务">×</button></header><div class="timed-body"></div></section>`;
  document.body.appendChild(layer);
  const button=layer.querySelector('button');
  const panel=mountTimedActivities(layer.querySelector('.timed-body'),invoke,id,layer.querySelector('p'),close);
  function close(){panel.dispose();layer.remove();dismiss=null;restore?.focus();}
  dismiss=close;
  button.onclick=()=>{if(panel.canClose())close();};
  layer.onclick=e=>{if(e.target===layer)button.click();};
  layer.onkeydown=e=>{
   if(e.key==='Escape'){e.stopPropagation();button.click();}
   if(e.key==='Tab'){
    const nodes=[...layer.querySelectorAll('summary,button,input')].filter(el=>el.offsetWidth&&!el.matches(':disabled'));
    const last=nodes[nodes.length-1];
    if(e.shiftKey&&e.target===button){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&e.target===last){e.preventDefault();button.focus();}
   }
  };
  button.focus();
 }
 function notice(_event,id,message,running=false){
  if(!message)return;
  clearTimeout(timer);toast?.remove();
  toast=document.createElement('div');toast.className='timed-notice';toast.setAttribute('role','status');
  const text=document.createElement('span');
  text.textContent=message;text.title=message;toast.appendChild(text);
  const button=document.createElement('button');
  button.textContent=running?'停止活动':'关闭';
  button.onclick=()=>running?invoke('activity-round',id,{action:'stop'}).catch(e=>notice(null,id,e.message)):toast.remove();
  toast.appendChild(button);
  document.getElementById('windowTitle').before(toast);
  if(!running)timer=setTimeout(()=>toast.remove(),9000);
 }
 window.easyIPC.on('activity-round-status',notice);
 window.easyIPC.on('gvg-status',notice);
 return {open,close:()=>dismiss?.()};
})();
