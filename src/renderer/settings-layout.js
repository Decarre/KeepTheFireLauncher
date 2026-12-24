'use strict';
window.SettingsLayout=(()=>{
 const el=id=>document.getElementById(id),ipc=window.easyIPC;
 const groups=[
  ['home','启动首页','home','常用'],['roles','角色管理','user'],['modulePanel','模块中心','mod'],
  ['picturePanel','画面与性能','speed','游戏',['picturePanel','performancePanel','effectsPanel','compatPanel']],
  ['assistantPanel','游戏辅助','task',null,['assistantPanel','ninjaPanel','fightPanel','growthPanel','miscPanel']],
  ['dailyPanel','自动化任务','play',null,['dailyPanel','timedPanel','giftPanel','shopPanel','recordsPanel']],
  ['cachePanel','资源与缓存','box','工具'],['addonPanel','附加功能','mod'],['syncPanel','同步与备份','cloud'],
  ['preferencesPanel','启动器设置','set','系统',['preferencesPanel','bootPanel','layoutPanel','shortcutSettings','localPanel']],
  ['runtimePanel','运行与诊断','speed'],['releasePanel','更新与关于','up',null,['releasePanel','aboutPanel','noticePanel']]
 ];
 const section=id=>groups.find(g=>g[0]===id||g[4]?.includes(id));
 const title=id=>el(id)?.querySelector('summary')?.textContent||section(id)?.[1]||'';
 const names={releasePanel:'更新中心',shortcutSettings:'快捷键',localPanel:'本地数据',aboutPanel:'关于续火',noticePanel:'使用声明'};
 const hints={
 picturePanel:'调整游戏清晰度与流畅度。修改后会自动保存。',
 performancePanel:'控制非活动标签的资源占用，执行中的任务保留原帧率。',
 effectsPanel:'选择技能预读策略。清理文件和导入视频请前往资源与缓存。',
 compatPanel:'显卡或内核兼容性排查，常规使用建议保留默认值。',
 assistantPanel:'在游戏中使用变速、玩家显示和常用工具。',
 growthPanel:'开启辅助入口后，实际操作仍可能消耗游戏资源，请先阅读说明。',
 dailyPanel:'日常开关对全部角色生效。队列与方案按选中的角色单独设置。',
 timedPanel:'仙界开关仅提供默认值。已保存的角色计划优先。',
 giftPanel:'全局开关影响所有登录角色，请核对领取条件。',
 shopPanel:'全局开关控制功能入口。购买清单和商人偏好在角色的游戏内设置。',
 recordsPanel:'只读查看当前日常队列和已保存的限时记录，时间为北京时间。',
 preferencesPanel:'设置启动器和游戏窗口的外观。',
 bootPanel:'下次打开启动器时使用此选择。不会改变正在运行的角色。',
 layoutPanel:'调整游戏标签的排列方式。'
 };
 const notes={
 gameFrameRate:['60 FPS 提升移动与战斗流畅度，托管时自动回到原帧率。','首次开启需刷新'],
 flashQuality:['低画质可减轻多开负担。','游戏加载时'],
 renderWidth:['限制游戏画面的逻辑宽度，默认跟随窗口。','即时'],
 gameRenderDensity:['控制每个逻辑像素对应的渲染倍率，倍率越高开销越大。','即时'],
 performanceMode:['减少后台标签帧率，保留前台响应。','即时'],
 animationMode:['智能修复缓存当前阵容的特效，完整模式还会保存动作文件。','即时'],
 flashChoice:['选择用于加载游戏的内置 Flash 版本。','重启生效'],
 flashRenderMode:['优先使用游戏网页提供的渲染参数。','按接口应用'],
 forceGpu:['请求使用显卡加速，实际效果取决于驱动。','重启生效'],
 softwareRender:['兼容显示异常的设备，可能增加 CPU 负担。','重启生效'],
 dailyTasks:['控制游戏工具栏的日常入口。关闭会停止全部角色的日常队列。','全局 · 即时'],
 autoFairyActivity:['新角色默认参与仙界报名，已有计划不受影响。','全局默认'],
 autoMerchantPotions:['开启后还需在角色的黑市面板选择购买偏好，可能消耗点券。','全局 · 刷新'],
 shopAutoPurchase:['在杂货屋按角色保存方案，由“一键购买”执行。','全局入口'],
 autoOnlineGifts:['达到游戏要求的在线时长后领取。','全局'],
 autoFestivalGifts:['登录后检查节日使者和可领取礼包。','全局'],
 operationRecording:['在工具栏显示录制入口，回放绑定启动它的标签。','即时'],
 ninjaPins:['在忍者列表优先显示当前角色置顶的忍者。','刷新生效'],
 speedMode:['选择单独调整每个标签的速度，或统一控制。','即时'],
 tabDisplayMode:['切换标签栏位置，不会重新加载游戏。','即时'],
 gameEntry:['新建标签和角色卡片都使用此入口。','新建标签'],
 followSystem:['沿用 Windows 的浅色或深色外观。','即时'],
 theme:['关闭跟随系统后可手动选择。','即时'],
 moduleEffects:['控制战斗资源预读与缓存，关闭后仍保留已有文件。','本机'],
 moduleDiagnostics:['只在本机记录性能变化，不上传游戏数据。','本机'],
 moduleUpdates:['启动时检查当前渠道，不在退出后运行。','本机']
 };
 const aliases={gameFrameRate:'卡顿 掉帧 流畅 fps 60帧',flashQuality:'模糊 清晰度 卡顿',gameRenderDensity:'模糊 缩放 倍率 dpi',performanceMode:'卡顿 降帧 多开 内存 后台',animationMode:'技能丢失 预读 卡顿 特效缺失 麒麟',moduleDiagnostics:'卡顿 日志 延迟',autoFairyActivity:'仙界 忍战 九尾 通灵兽 限时',dailyTasks:'任务 扫荡 押镖 日常',autoMerchantPotions:'体力 黑市 行脚',speedMode:'加速 倍速',followSystem:'深色 浅色 暗色',flashChoice:'黑屏 兼容',ninjaPins:'收藏 置顶'};
 const list=id=>Array.from(el(id)?.querySelectorAll('input[id],select[id]')||[]);
 let current,selected='',roles=[],ticket=0,defaults={},state={};
 function action(text,fn){
   const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;return b;
 }
 function controls(){
   const enabled=el('moduleEffects').checked,mode=el('animationMode').value;
   el('effectGate').textContent=enabled?'战斗资源修复模块已启用':'模块已停用，原有配置保留。请先启用战斗资源修复。';
   el('effectSettings').classList.toggle('blocked',!enabled);
   for(const input of el('effectSettings').querySelectorAll('input,select,button:not(.info-button)')){
     if(!enabled){if(!input.disabled){input.disabled=true;input.dataset.byModule='1';}}
     else if(input.dataset.byModule){input.disabled=false;delete input.dataset.byModule;}
   }
   el('animFullOptions').hidden=el('animOrder').hidden=mode!=='full';
   el('animAssistOptions').hidden=mode!=='assist';
   el('animStorage').hidden=mode==='off';
   el('animTuning').hidden=mode==='off';
   el('lagToggle').hidden=!el('moduleDiagnostics').checked;
   if(!el('moduleDiagnostics').checked)el('lagMark').disabled=true;
   if(el('openRolePlan'))el('openRolePlan').disabled=!activeRole()||(current==='dailyPanel'&&!el('dailyTasks').checked);
 }
 function update(values,base){
   state=values;if(base)defaults=base;
   controls();resetVisibility();
 }
 function resetKeys(){
   if(!current||!section(current)?.[4]||['releasePanel','aboutPanel','noticePanel','shortcutSettings','recordsPanel','localPanel'].includes(current))return [];
   const keys=list(current).map(n=>n.id).filter(k=>Object.hasOwnProperty.call(defaults,k));
   if(current==='effectsPanel')keys.push('animationLimitMB');
   return keys;
 }
 function resetVisibility(){
   const keys=resetKeys(),btn=el('resetCategory');
   btn.hidden=!keys.length;
   btn.disabled=!keys.some(k=>state[k]!==defaults[k])||(current==='effectsPanel'&&!el('moduleEffects').checked);
 }
 function page(id){
   current=id;const group=section(id),tabs=el('subNav');
   tabs.replaceChildren();tabs.hidden=!group?.[4];
   for(const key of group?.[4]||[]){
     const b=action(names[key]||title(key),()=>window.deskPage(key));
     b.setAttribute('aria-pressed',String(id===key));tabs.append(b);
   }
   el('categoryHead').hidden=!group?.[4]||['releasePanel','aboutPanel','noticePanel','shortcutSettings','localPanel'].includes(id);
   el('categoryHint').textContent=hints[id]||'本机全局设置，适用于所有游戏窗口。';
   const task=['dailyPanel','timedPanel','recordsPanel'].includes(id);
   el('taskContext').hidden=!task;
   ++ticket;
   if(task)loadRoles();
   if(id==='cachePanel')overview();
   if(id==='effectsPanel')document.dispatchEvent(new Event('animation-settings-updated'));
   controls();resetVisibility();
 }
 async function overview(){
   const box=el('cacheTotals');
   box.textContent='正在读取缓存容量…';
   try{
     const [a,auto,local]=await Promise.all([ipc.invoke('animation-library','list'),...['auto','import'].map(k=>ipc.invoke('video-library','list',k))]);
     box.replaceChildren();
     for(const [name,count,id] of [['战斗资源',a.used,'battleLibrary'],['自动缓存视频',auto.reduce((n,x)=>n+x.bytes,0),'videoLibrary'],['导入视频',local.reduce((n,x)=>n+x.bytes,0),'videoLibrary']]){
       const b=action(name,()=>{openCache(id);if(id==='videoLibrary')el(name==='导入视频'?'importTab':'autoTab').click();});
       const value=document.createElement('strong');value.textContent=cacheSizeLabel(count);b.append(value);box.append(b);
     }
   }catch(e){box.textContent=e.message;}
 }
 function openCache(id){
   if(current!=='cachePanel')window.deskPage('cachePanel');
   el('cacheNav').querySelector('[aria-controls="'+id+'"]').click();
 }
 document.addEventListener('click',e=>{
   const t=e.target.closest('[data-cache]');if(t)openCache(t.dataset.cache);
   if(e.target.closest('[aria-controls="cacheOverview"]'))overview();
 });

 function activeRole(){return roles.find(r=>r.id===selected);}
 async function loadRoles(){
   const n=++ticket,select=el('taskRole');select.disabled=true;
   roles=[];controls();
   try{
     const data=await ipc.invoke('role-dashboard','list');
     if(n!==ticket)return;
     roles=data.rows.filter(r=>r.state==='在线');
     const previous=selected;
     select.replaceChildren(new Option(roles.length?'请选择角色':'暂无已登录角色',''));
     for(const r of roles)select.add(new Option(r.name+' · '+r.zone,r.id));
     selected=roles.some(r=>r.id===previous)?previous:'';
     select.value=selected;select.disabled=!roles.length;
     renderRole();
   }catch(e){if(n===ticket)el('message').textContent=e.message;}
 }
 async function renderRole(){
   const row=activeRole(),n=++ticket;
   const host=el(current==='dailyPanel'?'dailyGuide':current==='timedPanel'?'timedGuide':'taskRecords');
   for(const id of ['dailyGuide','timedGuide','taskRecords'])el(id).replaceChildren();
   const tip=document.createElement('p');tip.className='noteLine';host.append(tip);
   if(!row){
     tip.textContent=roles.length?'请选择要查看的角色和区服。':'请先在游戏中登录角色，再返回此页刷新。';
     host.append(action('前往角色管理　›',()=>window.deskPage('roles')));return;
   }
   const target={id:row.id,window:row.window,revision:row.revision,guest:row.guest};
   if(current!=='recordsPanel'){
     const daily=current==='dailyPanel';
     tip.textContent=daily?'在对应游戏标签内编辑队列与方案。打开面板不会启动任务。':'在对应游戏标签内设置九尾、忍战、仙界和通灵兽的预约与进场。';
     const b=action(daily?'打开角色日常方案　›':'打开角色限时计划　›',async()=>{
       b.disabled=true;
       try{await ipc.invoke('role-dashboard',daily?'daily':'timed',target);}
       catch(e){tip.textContent=e.message;}
       finally{b.disabled=false;controls();}
     });
     b.id='openRolePlan';host.append(b);controls();return;
   }
   tip.textContent='正在读取执行记录…';
   try{
     const out=await ipc.invoke('role-dashboard','records',target);
     if(n!==ticket)return;
     tip.textContent=out.warning||(!out.rows.length?'此角色暂无可显示的执行记录。':'按时间倒序显示，最多 60 条。');
     for(const item of out.rows){
       const line=document.createElement('div');line.className='recordLine';
       const stamp=document.createElement('time');
       stamp.textContent=new Date(item.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
       const text=document.createElement('span');text.textContent=item.text;
       line.append(stamp,text);host.append(line);
     }
   }catch(e){if(n===ticket)tip.textContent=e.message;}
 }
 el('taskRole').onchange=()=>{selected=el('taskRole').value;renderRole();};
 el('taskReload').onclick=loadRoles;
 window.addEventListener('focus',()=>{if(!el('taskContext').hidden)loadRoles();});
 function search(q,page){
   const out=el('deskResults');out.replaceChildren();
   const match=s=>String(s).toLowerCase().includes(q);
   function result(text,fn){out.append(action(text,fn));}
   for(const [key,label,,,subs] of groups){
     if(match(label))result(label,()=>page(key));
     for(const id of subs||[key]){
       const parent=el(id);if(!parent)continue;
       const path=label+(subs?'　/　'+(names[id]||title(id)):'');
       if(subs&&match(title(id)))result(path,()=>page(id));
       for(const row of parent.querySelectorAll('label.setting-row')){
         const input=row.querySelector('input,select'),k=input.id;
         const text=row.querySelector('.setting-caption')?.firstChild?.textContent?.trim()||'';
         if(!match([text,aliases[k],notes[k]?.[0]].join(' ')))continue;
         result(path+'　/　'+text,()=>{
           page(id);
           const lib=row.closest('#videoLibrary,#battleLibrary');if(lib)openCache(lib.id);
           for(let a=row.parentElement;a&&a!==parent;a=a.parentElement)if(a.tagName==='DETAILS')a.open=true;
           if(!row.getClientRects().length){
             const dep=row.closest('#animFullOptions')?'完整缓存':row.closest('#animAssistOptions')?'智能修复':row.closest('#customRenderDensityForm,#limitForm')?'自定义':'适用';
             el('message').textContent='此选项只在「'+dep+'」模式下可用，当前配置未改变。';
             return;
           }
           row.scrollIntoView({block:'center'});row.querySelector('.info-button')?.focus({preventScroll:true});
         });
       }
     }
   }
   for(const [word,id] of [['缓存概览','cacheOverview'],['战斗资源','battleLibrary'],['奥义视频','videoLibrary'],['浏览器缓存','browserLibrary']])
     if(match(word))result('资源与缓存　/　'+word,()=>openCache(id));
   if(!out.children.length)out.textContent='没有匹配项，试试「帧率」「卡顿」或「忍者」。';
 }
 document.addEventListener('DOMContentLoaded',()=>{
   for(const row of document.querySelectorAll('label.setting-row')){
     const k=row.querySelector('input,select').id,caption=row.querySelector('.setting-caption');
     const full=window.EasyHelp.description(k);
     if(!caption||!full||row.closest('#syncPanel,form'))continue;
     const hint=document.createElement('small');hint.className='settingNote';
     const first=full.split('。').filter(t=>t.length>7)[0]||'';
     hint.textContent=notes[k]?.[0]||(first.length>52?first.slice(0,49)+'…':first+'。');
     const tag=notes[k]?.[1]||(/刷新/.test(full)?'需刷新':/重启/.test(full)?'需重启':null);
     if(tag){const badge=document.createElement('span');badge.textContent=tag;badge.className='applyTag';caption.append(badge);}
     if(hint.textContent.length>1)caption.append(hint);
   }
 });
 el('resetCategory').onclick=async()=>{
   const id=current,keys=resetKeys().filter(k=>state[k]!==defaults[k]);
   if(!keys.length)return;
   const names=keys.map(k=>{
     const input=el(k==='animationLimitMB'?'animMB':k);
     const label=input?.closest('label')?.querySelector('.setting-caption')?.firstChild?.textContent||input?.getAttribute('aria-label')||k;
     const value=defaults[k],result=typeof value==='boolean'?(value?'开启':'关闭'):input?.querySelector('option[value="'+value+'"]')?.textContent||String(value);
     return label+' → '+result;
   });
   if(!await window.EasyHelp.show({confirm:true,title:'恢复「'+title(id)+'」默认值？',message:(keys.some(k=>/^auto|shop/i.test(k))?'请核对自动执行和消耗相关选项，开启后可能影响游戏内操作。\n\n':'')+names.join('\n')+'\n\n只更改所列全局设置。不会删除角色方案、登录信息或缓存文件。',accept:'恢复默认'}))return;
   if(current!==id)return;
   const box=el(id);box.classList.add('isSaving');
   el('resetCategory').disabled=true;
   try{
     await window.applyCategoryDefaults(keys,defaults);
     el('message').textContent='本页设置已恢复默认值。';
   }catch(e){el('message').textContent='恢复未完成，已保存的修改会保留。'+e.message;}
   finally{box.classList.remove('isSaving');resetVisibility();}
 };
 return {groups,section,page,search,update,openCache};
})();
