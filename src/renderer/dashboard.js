'use strict';
(()=>{
const paths={home:'M3 10L12 3L21 10V21H15V14H9V21H3Z',user:'M16 8a4 4 0 1 1-8 0a4 4 0 1 1 8 0 M4 21v-2q0-5 8-5t8 5v2',mod:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',speed:'M3 18a10 10 0 1 1 18 0 M12 14l5-6 M11 15h2',set:'M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8zM13 14h4v6h-4z',up:'M4 14a8 8 0 1 0 2-8L3 9m0-6v6h6',find:'M16 10a6 6 0 1 1-12 0a6 6 0 1 1 12 0M15 15l6 6',play:'M6 3l14 9-14 9Z',next:'M9 5l7 7-7 7',task:'M5 4h14v17H5zM9 2h6v4H9zM8 13l3 3 5-6',box:'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',cloud:'M6 18a4 4 0 0 1 0-8 6 6 0 0 1 12 0 4 4 0 0 1 0 8Z',close:'M5 5l14 14M19 5L5 19'};
const I=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>';
const art=(night=false)=>'<svg class="art" viewBox="0 0 560 200" preserveAspectRatio="none"><circle cx="440" cy="70" r="44" fill="'+(night?'#ffcb82':'#ffffff')+'"/><g fill="'+(night?'#421f25':'#4675ac')+'"><path opacity=".22" d="M100 200L290 95L333 122L388 81L420 103L510 46L560 80V200Z"/><path opacity=".45" d="M145 200L320 138L349 147L416 115L454 133L560 75V200Z"/><path opacity=".78" d="M220 200L405 156L455 164L560 118V200Z"/><path d="M310 200L470 175L560 146V200Z"/></g><g fill="'+(night?'#311e21':'#2b5684')+'"><path d="M460 168v-50h-10v-9h63v9h-10v40h-6v-40h-31v49zM445 94q36 9 73 0l-4 9h-66zM477 103h9v10h-9zM459 101h7v13h-7zM497 101h7v13h-7z"/><path d="M356 59l8 3 9-5-9 8zM376 46l7 3 7-4-7 7z"/></g></svg>';
const el=id=>document.getElementById(id),ipc=window.easyIPC,main=el('deskMain');
const nav=window.SettingsLayout.groups;
const aside=document.createElement('aside');
aside.id='rail';
aside.innerHTML='<div class="railBrand"><img src="app-icon.svg" alt="">续火 · 二阶段</div><div id="deskSearch">'+I('find')+'<input id="searchAll" type="search" placeholder="搜索设置" aria-label="搜索设置"></div><nav></nav>';
document.body.insertBefore(aside,document.querySelector('header'));
for(const [id,title,icon,groupName] of nav){
 if(groupName){
   const tag=document.createElement('div');tag.className='railGroup';tag.textContent=groupName;
   aside.querySelector('nav').append(tag);
 }
 const btn=document.createElement('button');btn.dataset.page=id;
 btn.setAttribute('aria-label',title);btn.innerHTML=I(icon)+'<span>'+title+'</span>';btn.title=title;
 (id==='releasePanel'?aside:aside.querySelector('nav')).append(btn);
}
document.querySelector('.brand').innerHTML='<span id="deskHeading">启动首页</span>';
el('launchGame').insertAdjacentHTML('afterbegin',I('play'));
document.querySelector('.deskHero').insertAdjacentHTML('afterbegin',art(false));
for(const [id,title,icon,caption] of [['modulePanel','模块中心','mod','管理功能开关'],['runtimePanel','运行与诊断','speed','性能与日志'],['syncPanel','同步与备份','cloud','管理配置方案']]){
 const b=document.createElement('button');b.dataset.page=id;
 b.innerHTML=I(icon)+'<span>'+title+'<small>'+caption+'</small></span>';
 document.querySelector('.deskTiles').append(b);
}
const details=[...main.querySelectorAll(':scope > details')];
let current='home',seq=0,snapshot={rows:[],groups:[],windows:0},busy=false;
const dashboard=(op,value)=>ipc.invoke('role-dashboard',op,value);
const msg=e=>{el('message').textContent=e.message||String(e);};
function page(id){
 current=id;
 el('message').textContent='';
 el('deskHeading').textContent=window.SettingsLayout.section(id)?.[1]||'搜索结果';
 for(const node of details){
   const show=node.id===id;
   node.hidden=!show;
   if(node.open!==show)node.open=show;
 }
 el('deskHome').hidden=id!=='home';
 el('roleArea').hidden=!['home','roles'].includes(id);
 el('roleControls').hidden=id!=='roles';
 el('roleStats').hidden=id!=='roles';
 el('roleMore').hidden=id==='roles';
 el('deskResults').hidden=id!=='search';
 if(id!=='search')el('searchAll').value='';
 for(const b of aside.querySelectorAll('button'))b.setAttribute('aria-current',b.dataset.page===window.SettingsLayout.section(id)?.[0]?'page':'false');
 main.scrollTop=0;window.SettingsLayout.page(id);
 if(id==='home'||id==='roles')refresh();
}
window.deskPage=page;
document.addEventListener('click',e=>{
 const button=e.target.closest('button[data-page]');
 if(button)page(button.dataset.page);
});
function paint(){
 const all=snapshot.rows,group=current==='roles'?el('roleGroup').value:'';
 const rows=group?all.filter(x=>x.group===group):all;
 const online=rows.filter(x=>x.state==='在线').length;
 el('roleCount').textContent='我的角色　·　'+online+' / '+rows.length+' 在线';
 el('launchGroup').disabled=!group||busy||!rows.some(r=>r.available&&!r.window);
 const stats=el('roleStats');stats.replaceChildren();
 if(current==='roles'){
   for(const [label,value] of [['游戏窗口',snapshot.windows],['待确认角色',rows.filter(r=>r.state==='待确认').length],['进程工作集合计',snapshot.workingMB==null?'—':snapshot.workingMB+' MB']]){
     const item=document.createElement('div'),b=document.createElement('b');
     b.textContent=value;item.append(label,b);stats.append(item);
   }
 }
 const box=el('roleRows');box.replaceChildren();
 for(const [i,r] of (current==='home'?rows.slice(0,3):rows).entries()){
   const b=document.createElement('button');b.className='roleRow';b.disabled=busy||(!r.available&&!r.window);
   const action=r.window?'切换窗口':r.available?'启动游戏':'请登录';
   for(const [cls,value] of [['initial',Array.from(r.name)[0]],['roleName',r.name],['zone',r.zone],['state',r.state],['job',r.task],['roleAction',action]]){
     const s=document.createElement('span');s.className=cls;s.textContent=value;s.title=value;b.append(s);
   }
   b.classList.toggle('online',r.state==='在线');b.onclick=()=>act([r],false);box.append(b);
 }
 if(!rows.length){
   const empty=document.createElement('div');empty.className='empty';
   empty.textContent=group?'此分组暂无角色':'还没有角色记录。启动游戏并登录后，角色会显示在这里。';
   box.append(empty);
 }
 el('roleTip').textContent=current==='roles'?'切回此页或点击刷新时更新。内存按续火进程统计，同一进程只计一次。':'';
}
async function refresh(){
 const n=++seq;
 try{
   const [data,info]=await Promise.all([dashboard('list',current),ipc.invoke('module-center','list')]);
   if(n!==seq)return;
   snapshot=data;
   const select=el('roleGroup'),old=select.value;
   select.replaceChildren(new Option('全部角色',''));
   for(const g of data.groups)select.add(new Option(g.name,g.id));
   if(data.groups.some(g=>g.id===old))select.value=old;
   const captions=document.querySelectorAll('.deskTiles small');
   captions[0].textContent=info.modules.filter(m=>m.key&&m.state==='on').length+' 项已启用';
   captions[1].textContent=info.paused?'卡顿诊断未运行':'卡顿诊断已开启';
   paint();
 }catch(e){msg(e);}
}
window.deskRefresh=refresh;
async function act(rows,group){
 if(busy||!rows.length)return;
 busy=true;paint();
 try{
  const r=rows[0];
  if(group&&!await window.EasyHelp.show({confirm:true,title:'启动分组',message:'使用已保存的登录状态打开 '+rows.length+' 个角色。已打开和未登录的角色会跳过。'}))return;
  if(!group&&r.window)await dashboard('focus',{id:r.id,revision:r.revision,guest:r.guest,window:r.window});
  else await dashboard('launch',rows.map(({id,revision,group,zone})=>({id,revision,group,zone})));
 }catch(e){msg(e);}finally{busy=false;await refresh();paint();}
}
el('launchGroup').onclick=()=>act(snapshot.rows.filter(r=>r.group===el('roleGroup').value&&r.available&&!r.window),true);
el('reloadRoles').onclick=refresh;
el('roleGroup').onchange=paint;
window.addEventListener('focus',()=>{if(current==='home'||current==='roles')refresh();});
const input=el('searchAll');
input.oninput=()=>{
 const q=input.value.trim().toLowerCase();
 if(!q)return page('home');
 page('search');
 window.SettingsLayout.search(q,page);
};
input.onkeydown=e=>{if(e.key==='Escape')page('home');if(e.key==='Enter')el('deskResults').querySelector('button')?.click();};
document.addEventListener('keydown',e=>{if(e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();input.focus();input.select();}});
el('versionLink').title='打开更新中心';
page('home');
document.body.classList.add('deskReady');
})();
