// One definition per control. Runtime effects remain in the platform adapter.
globalThis.mountPreferences = function (doc) {
  const rows = [
    {"id":"quality","label":"游戏画质","page":0,"help":"调整 Flash 抗锯齿。高画质更细腻，卡顿时可调低。","kind":[["low","低"],["medium","中"],["high","高"]],"key":"flashQuality","initial":"low","air":true},
    {"id":"renderWidth","label":"渲染分辨率","page":0,"help":"自动模式跟随游戏区域。固定分辨率按 16 比 9 完整显示，可能留黑边。","kind":[["0","自动"],["1600","1600×900"],["1920","1920×1080"]],"key":"renderWidth","initial":0},
    {"id":"frameRate","label":"游戏帧率","page":0,"help":"设置渲染上限，实际帧率受设备和场景影响。高帧率会增加耗电。","kind":[["0","跟随游戏"],["24","24 FPS"],["30","30 FPS"],["45","45 FPS"],["60","60 FPS"]],"key":"gameFrameRate","initial":0,"air":true},
    {"id":"showFPS","label":"显示帧率","page":0,"help":"在游戏工具栏显示当前帧率。","kind":"switch","key":"showFPS","initial":false,"air":true},
    {"id":"volume","label":"游戏音量","page":0,"help":"拖动后松手生效，不调整系统音量。静音时保留音量。","kind":"range","key":"audioVolume","initial":100,"air":true},
    {"id":"soundOff","label":"游戏静音","page":0,"help":"只关闭游戏声音，与工具栏静音按钮同步。","kind":"switch","key":"muted","initial":false,"air":true},
    {"id":"theme","label":"外观模式","page":0,"help":"调整启动器和游戏设置面板的外观。","kind":[["system","跟随系统"],["light","浅色"],["dark","深色"]],"key":"theme","initial":"system"},
    {"id":"mapPlayersHidden","label":"进场时屏蔽其他玩家","page":1,"help":"下次进入地图后尝试隐藏其他玩家。当前地图可用工具栏的屏蔽玩家按钮。","kind":"switch","reload":true,"key":"mapPlayersHidden","initial":false},
    {"id":"isolateMapPlayers","label":"增强屏蔽","page":1,"help":"重新进入游戏后过滤世界地图上的普通玩家，保留自己和队友。","kind":"switch","reload":true,"key":"isolateMapPlayers","initial":true},
    {"id":"ninjaPins","label":"忍者置顶","page":1,"help":"在忍者列表中置顶常用忍者。记录按角色与编队保存在本机。","kind":"switch","reload":true,"key":"ninjaPins","initial":true},
    {"id":"missionCardsAssist","label":"任务总动员","page":1,"help":"在兼容的任务总动员界面加载辅助组件。","kind":"switch","reload":true,"key":"missionCardsAssist","initial":true},
    {"id":"weaponTrainingAssist","label":"忍具特训","page":1,"help":"在兼容的忍具特训界面加载辅助组件。","kind":"switch","reload":true,"key":"weaponTrainingAssist","initial":true},
    {"id":"autoDamo","label":"一键达摩","page":1,"help":"为兼容版本的达摩活动加载一键操作组件。请留意活动次数。","kind":"switch","reload":true,"key":"autoDamo","initial":false},
    {"id":"autoNinjaJigsaw","label":"忍者拼图一键完成","page":1,"help":"在兼容的拼图活动页面加载一键完成组件。请先核对活动次数。","kind":"switch","reload":true,"key":"autoNinjaJigsaw","initial":false},
    {"id":"keepAwake","label":"前台保持常亮","page":2,"help":"仅游戏在前台时阻止系统自动锁屏，长时间开启会增加耗电。","kind":"switch","key":"keepAwake","initial":false},
    {"id":"autoPiP","label":"自动画中画","page":2,"help":"切换到其他应用时尝试开启预览。需开启系统自动画中画，预览可能中断其他音频。","kind":"switch","key":"autoPiP","initial":false},
    {"id":"pipLayout","label":"小窗画面","page":2,"help":"完整画面保留边缘信息。铺满或特写会裁切边缘。小窗仅供观看。","kind":[["fit","完整画面"],["fill","居中铺满"],["focus","战斗特写"]],"key":"pipLayout","initial":"fill"}
  ];
  const get = id => doc.getElementById(id);
  const make = (type,text,cls) => {
    const el=doc.createElement(type);
    if (text) el.textContent=text;
    if (cls) el.className=cls;
    return el;
  };
  const titles=['画面与声音','游戏辅助','布局与小窗','更多工具'];
  const nav=get('prefNav'), list=get('prefRows'), search=get('findSetting');
  let selected=0, live=false;
  const pages=titles.map((name,i)=>{
    const b=make('button',name); b.type='button';
    b.onclick=()=>{
      search.value=''; selected=i; render();
      if(live) doc.documentElement.scrollTop=0;
    };
    nav.append(b);
    return b;
  });
  const names=new Set();
  for (const field of rows) {
    if (names.has(field.key) || get(field.id) || !field.help || !titles[field.page]) throw Error('设置项冲突：'+field.id);
    names.add(field.key);
    const {id,label,help,kind}=field;
    const row=make('div',null,'setting-row'), caption=make('label',label,'setting-caption');
    caption.htmlFor=id;
    const controls=make('div',null,'setting-controls');
    const info=make('button','说明','pref-info'), desc=make('small',help);
    info.type='button';desc.id='help-'+id;desc.hidden=true;
    info.setAttribute('aria-label',label+'说明');info.setAttribute('aria-controls',desc.id);
    info.setAttribute('aria-expanded','false');
    info.onclick=()=>{desc.hidden=!desc.hidden;info.setAttribute('aria-expanded',String(!desc.hidden));};
    controls.append(info);
    const input=make(Array.isArray(kind)?'select':'input');input.id=id;
    input.setAttribute('aria-describedby',desc.id);
    if (Array.isArray(kind)) {
      for(const [value,name] of kind){const opt=make('option',name);opt.value=value;input.append(opt);}
    } else if(kind==='switch') {input.type='checkbox';input.setAttribute('role','switch');}
    else {
      input.type='range';input.min='0';input.max='100';
      const out=make('output'); out.id='volumeValue';out.setAttribute('for',id);controls.append(out);
    }
    controls.append(input);row.append(caption,controls,desc);list.append(row);
    field.row=row;
  }
  function render(){
    const term=search.value.trim().toLowerCase();
    const tools=live && (term ? ['商人买药药水杂货屋购买商店采购','诊断日志网络重连刷新点击连接'].some(k=>k.includes(term)) : selected===3);
    if(!live && selected===3)selected=0;
    pages.forEach((b,i)=>{b.hidden=i===3&&!live;b.setAttribute('aria-pressed',String(!term&&i===selected));});
    let count=0;
    for(const field of rows){
      const show=term?(field.label+field.help).toLowerCase().includes(term):field.page===selected;
      field.row.hidden=!show;
      if(show)count++;
      field.row.classList.toggle('next-entry',!!field.reload && !!term);
    }
    get('noSettings').hidden=!!count||!term||tools;
    list.hidden=count===0;
    get('clearSearch').hidden=!term;
    get('resetAV').hidden=!!term||selected!==0;
    get('toolsPage').hidden=!tools;

    get('featureState').hidden=!live||selected!==1||!!term;
    for(const k of ['exitControls','pipControls'])get(k).hidden=!live||selected!==2||!!term;
    get('saveHint').textContent=term?(tools?'相关工具':'找到 '+count+' 项设置'):['调整后自动保存','下次进入游戏生效，未匹配的组件不会加载','仅影响本机布局与电源选项','购买需单独确认，查看诊断不会操作游戏'][selected];
  }
  search.oninput=render;
  get('clearSearch').onclick=()=>{search.value='';render();search.focus();};
  // Only the settings rows send preference changes. Shopping has separate authorization.
  for(const k of ['featureState','pipControls','exitControls','toolsPage']) get('displaySettings').append(get(k));
  render();
  return {
    rows,open(active){live=active;search.value='';selected=0;render();},
    label(id){return rows.find(f=>f.id===id)?.label||id;},
    defaults:Object.fromEntries(rows.map(f=>[f.key,f.initial])),
    show(values, page) {
      for(const field of rows){
        if(page!==undefined && field.page!==page)continue;
        const el=get(field.id),value=values[field.key]??field.initial;
        if(field.kind==='switch')el.checked=value===true;
        else {
          el.value=String(value);
          if(el.value==='')el.value=String(field.initial);
        }
      }
    },
    read(previous){
      const next={...previous};
      for(const field of rows){
        const el=get(field.id);
        next[field.key]=field.kind==='switch'?el.checked:
          typeof field.initial==='number'?Number(el.value):el.value;
      }
      return next;
    }
  };
};
