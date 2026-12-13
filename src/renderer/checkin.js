'use strict';
window.KtfCheckin = (() => {
  const labels={account:'账号授权',sign:'每日签到',sign_rules:'累计奖励',lottery:'旧版活动抽签',task:'任务奖励',exchange:'聚豆兑换'};
  const errors={
    quota:'今日记录超出一页，无法确认剩余次数，已停止',role:'请先选择一次角色，之后可直接抽完',restore:'无法恢复加密会话，请重新授权',login:'请点击重新授权后再试',sdk:'签到服务暂不可用',format:'未识别签到日历，已停止',
    changed:'账号或状态已变化，请重新查询',storage:'本地记录异常，已停止写入',
    rejected:'腾讯未接受请求，请核对登录状态或活动资格',busy:'已有任务运行中',
    uncertain:'未能确认结果，请先查询，避免重复操作',timeout:'服务响应超时，请先查询记录',
    account:'请先添加 QQ 账号',empty:'请至少启用一项任务',disabled:'请先开启宝箱兑换',
    balance:'聚豆不足，未提交兑换',product:'宝箱商品或价格有变化，已停止',
    network:'连接道聚城失败，请检查网络后重试',page:'授权页面已变化，请重试'
  };
  const stamp = date => new Date(new Date(date).getTime()+28800000).toISOString().slice(0,19).replace('T',' ');
  function summary(logs) {
    const latest = logs.find(row => row[2]==='sign' && /今日已签到|今日未签到|复查显示今天未签到/.test(row[4]));
    const sign = latest?.[4].includes('今日已签到');
    const lucky = logs.find(row => row[2]==='lottery' && /腾讯已返回成功|已领取，跳过/.test(row[4]));
    const exchanged = logs.filter(row => row[2]==='exchange' && row[4].startsWith('兑换成功'));
    const costs = exchanged.map(row => /消耗\s*(\d+)\s*聚豆/.exec(row[4]));
    return {sign:!!sign,lucky:!!lucky,
      count:exchanged.length, cost:costs.every(Boolean) ? costs.reduce((n,m)=>n+Number(m[1]),0) : null};
  }
  let dismiss;
  function close() {
    if (!dismiss) return false;
    const hide=dismiss;dismiss=null;hide();
    return true;
  }
  function open(button,invoke) {
    close();
    const overlay=document.createElement('div');
    overlay.className='daily-overlay ci';
    overlay.innerHTML=`<section class="daily-page" role="dialog" aria-modal="true" aria-label="签到与抽奖">
      <header><h2>签到与抽奖</h2><span class="ci-time"></span><button class="ci-refresh">刷新</button><button class="daily-close" aria-label="关闭签到">×</button></header>
      <div class="ci-body">
        <aside>
          <div class="ci-mode"><button data-service="d">道聚城</button><button data-service="x" disabled title="腾讯游戏助手 · 心悦每日礼包尚未接入">腾讯游戏助手</button></div>
          <nav><button data-page="run">▷　运行面板</button><button data-page="history">◷　历史记录</button><button data-page="stats">▥　兑换统计</button></nav>
          <h4>我的账号</h4><div class="ci-users"></div>
          <button class="ci-open">＋ 添加 QQ 账号</button>
        </aside>
        <main>
          <div class="ci-row"><h3></h3><button class="ci-login">重新授权</button><button class="ci-remove">移除</button><button class="ci-query">查签到与任务</button><button class="ci-run primary">▷　立即执行</button></div>
          <div class="ci-info"><div>聚豆余额<b></b></div><div>登录状态<b></b></div><div>今日签到<b></b></div></div>
          <div class="ci-work">
            <div class="ci-left">
              <section><h4>执行任务</h4><div class="ci-tasks"></div></section>
              <section class="ci-shop"><div class="ci-row"><h4>宝箱抽奖</h4><button class="ci-role">选择角色</button><button class="ci-exchange primary">抽宝箱</button></div><div class="ci-goods"></div><p class="ci-notice" role="status" hidden></p></section>
            </div>
            <section class="ci-right">
              <div class="ci-row"><h4>运行日志</h4><button class="ci-ledger" hidden>同步明细</button><select class="ci-filter" aria-label="筛选记录"></select><select class="ci-range" aria-label="时间范围"><option value="1">今天</option><option value="7">近 7 天</option></select></div>
              <div class="ci-totals"></div><div class="ci-log" tabindex="0"></div>
            </section>
          </div>
          <footer><strong role="status"></strong><p>签到和兑换分开执行。</p></footer>
        </main>
      </div></section>`;
    const q=s=>overlay.querySelector(s),all=s=>Array.from(overlay.querySelectorAll(s));
    const filter=q('.ci-filter'),range=q('.ci-range'),feed=q('.ci-log'),status=q('strong');

    let data={accounts:[],goods:[],logs:[]},page='run',service='d',id='',busy=false,loading=false;
    const chosen={};
    let chestNote=null;
    function notifyChest(text,error=false){
      chestNote={id,text,error};
      showNote();
    }
    function showNote(){
      const note=q('.ci-notice');
      note.hidden=!chestNote||chestNote.id!==id;
      if(!note.hidden){
        note.textContent=chestNote.text;
        note.dataset.level=chestNote.error?'3':'1';
      }
    }
    const add=(parent,tag,value)=>{const el=document.createElement(tag);el.textContent=value;parent.appendChild(el);return el;};
    function accountsReady(){return data.accounts.length>0;}
    function selectRole(){
      const rows=data.accounts.filter(a=>a[0].startsWith(service));
      id=(rows.find(a=>a[0]===chosen[service])||rows[0]||[])[0]||'';
      const users=q('.ci-users');users.textContent='';
      if(!rows.length)add(users,'p','暂无授权账号');
      rows.forEach(([key,name,zone,balance])=>{
        const b=add(users,'button','');
        add(b,'b',name||'未命名账号');add(b,'small',service==='d'?zone+' · '+(balance||'—')+' 聚豆':zone);
        b.setAttribute('aria-pressed',String(key===id));
        b.onclick=()=>{if(!busy){chosen[service]=key;selectRole();render();}};
      });
    }
    function changePage(next){
      page=next;
      const old=filter.value;
      filter.textContent='';filter.add(new Option('全部项目',''));
      for(const [key,label] of Object.entries(labels))
        if((key==='gift')===(service==='x'))filter.add(new Option(label,key));
      if([...filter.options].some(o=>o.value===old))filter.value=old;
      render();
    }
    function drawSwitch(parent,title,detail,index,value) {
      const row=add(parent,'div',''),text=add(row,'div','');
      add(text,'b',title);add(text,'small',detail);
      if(index===null)return;
      const sw=add(row,'button','');sw.className='ci-switch';sw.setAttribute('role','switch');
      sw.setAttribute('aria-label',title);sw.setAttribute('aria-checked',String(value==='1'));
      sw.title='仅保存在续火';sw.disabled=busy;
      sw.onclick=()=>request('toggle'+index+value);
    }
    function render(){
      const xy=service==='x',account=data.accounts.find(a=>a[0]===id);
      const now=Date.now(),day=stamp(now).slice(0,10),earliest=stamp(now-6*86400000).slice(0,10);
      const logs=data.logs.filter(r=>r[0]===id && Number.isFinite(Date.parse(r[1])) && stamp(r[1]).slice(0,10)<=day && stamp(r[1]).slice(0,10)>=earliest);
      const today=logs.filter(r=>stamp(r[1]).startsWith(day)),info=summary(today);
      all('[data-service]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.service===service)));
      all('[data-page]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.page===page)));
      q('[data-page=stats]').hidden=xy;
      q('h3').textContent=account?.[1]||'添加 QQ 账号以开始签到';
      for(const key of ['.ci-login','.ci-remove','.ci-query'])q(key).hidden=!account;
      q('.ci-ledger').hidden=!account;
      q('.ci-role').hidden=!account;
      q('.ci-run').hidden=xy||!account||page!=='run';
      q('.ci-left').hidden=page!=='run';
      q('.ci-work').classList.toggle('wide',q('.ci-left').hidden);
      q('.ci-shop').hidden=xy;
      q('.ci-info').hidden=!account;
      q('.ci-info>div').hidden=xy;
      const fields=all('.ci-info b');
      fields[0].textContent=account?.[3]||'—';
      fields[1].textContent=account?.[8]||'待验证';
      fields[2].textContent=account?.[8]==='需重新授权'?'待验证':info.sign?'已签到':today.some(r=>/今日未签到|复查显示今天未签到/.test(r[4]))?'未签到':'待查询';
      showNote();
      const tasks=q('.ci-tasks'),goods=q('.ci-goods');
      tasks.textContent='';goods.textContent='';
      if(!account){
        drawSwitch(tasks,'① 添加 QQ 账号','点击左侧按钮，在续火内授权，登录会话将由 Windows 加密保存。',null);
        drawSwitch(tasks,'② 选择任务','默认只勾选每日签到。累计奖励和任务领奖可单独启用。',null);
        drawSwitch(tasks,'③ 查看结果','执行后查看右侧日志，历史记录保留近 7 天。',null);
        add(goods,'p','限定忍者宝箱须单独确认，不随签到扣豆。');
        q('.ci-exchange').disabled=true;
      }else{
        ['每日签到','累计签到奖励',null,'领取任务奖励'].forEach((name,i)=>{
          if(i===2)return;
          const progress=account[9],next=progress?.next,stats=account[10];
          const hint=progress?'本月已签 '+progress.days+' 天'+(next?' · 再签 '+(next.day-progress.days)+' 天可领 '+next.amount+' 聚豆':''):'按本月签到天数领取达标奖励';
          drawSwitch(tasks,name,['先查签到状态，已签则跳过',hint,null,stats?'本次返回 '+stats.total+' 项 · 已领 '+stats.received+' 项 · 可领 '+stats.available+' 项'+(stats.video?' · 浏览视频：'+stats.video:''):'仅领取道聚城显示已完成的任务'][i],i,account[4+i]);
        });
        const item=data.goods.find(g=>g[0]===id);
        if(item){
          const count=Math.min(10,item[6]||0),balance=Number(account[3]);
          const estimate=Number.isFinite(balance)?Math.min(10-count,Math.floor(balance/10)):0;
          const button=q('.ci-exchange');
          const bound=!!item[4];
          q('.ci-role').hidden=!bound;
          q('.ci-role').textContent='换角色';
          button.textContent=!bound?'绑定角色':count===10?'今日已满':item[3]!=='1'?'请开启开关':estimate?'抽完 '+estimate+' 次':'抽宝箱';
          button.dataset.action=bound?'exchange':'role';
          button.title=!bound?'选择一次角色，不消耗聚豆':'按实时余额连续抽取，每次 10 聚豆，每天最多 10 次';
          drawSwitch(goods,item[1],'今日 '+count+'/10 · 10 聚豆/次 · '+(item[4]||'首次请先选择角色'),4,item[3]);
          if(estimate&&item[4])add(goods,'p','自动抽完 · 预计消耗 '+(estimate*10)+' 聚豆，余 '+(balance-estimate*10)+' 聚豆');
          if(item[5])add(goods,'p','上次抽到 · '+item[5]);
        }
        q('.ci-exchange').disabled=busy||!item||(!!item[4]&&(item[3]!=='1'||item[6]>=10));
      }
      for(const el of all('.ci-run,.ci-login,.ci-remove,.ci-query,.ci-open,.ci-role,.ci-ledger,.ci-refresh'))el.disabled=busy;
      q('footer p').textContent=page==='stats'?'统计仅覆盖已同步的宝箱记录。':'道聚城客户端 · 仅执行勾选项，不兑换商品';
      const stats=page==='stats',selected=range.value==='1'?today:logs;
      q('.ci-right h4').textContent=stats?'兑换统计':page==='history'?'历史记录':'运行日志';
      filter.hidden=stats;
      const totals=q('.ci-totals');totals.hidden=!stats;totals.textContent='';
      if(stats){
        const s=summary(selected);
        add(totals,'b','兑换成功 '+s.count+' 次');
        add(totals,'b',s.cost===null?'消耗待核对':'消耗 '+s.cost+' 聚豆');
        add(totals,'b','失败 '+selected.filter(r=>r[2]==='exchange'&&r[4].startsWith('兑换失败')).length+' 次');
      }
      feed.textContent='';
      const visible=selected.filter(r=>stats?r[2]==='exchange':!filter.value||filter.value===r[2]);
      if(!visible.length)add(feed,'p',account?'所选时间内暂无记录':'授权后显示执行记录');
      for(const [,time,step,level,msg] of visible){
        const line=add(feed,'div','');line.dataset.level=level;
        add(line,'time',stamp(time).slice(range.value==='1'?11:5));
        if(page==='history')add(line,'span',labels[step]);
        add(line,'div',msg);
      }
    }
    async function refresh(){
      if(loading||busy||!overlay.isConnected)return;
      loading=q('.ci-refresh').disabled=true;
      try{
        const result=await invoke('report');
        if(!overlay.isConnected || busy)return;
        if(result.error)throw new Error(result.error);
        data=result;selectRole();render();
        q('.ci-time').textContent='更新于 '+stamp(Date.now()).slice(11);
        status.textContent=accountsReady()?'已读取本机记录':'请添加 QQ 账号';
      }catch(e){status.textContent=errors[e.message]||errors.report;q('.ci-time').textContent='刷新失败';}
      finally{loading=q('.ci-refresh').disabled=false;}
    }
    async function request(action){
      if(busy)return;
      const target=id,box=['exchange','role','ledger'].includes(action);
      if(box)notifyChest(action==='role'?'正在加载腾讯角色列表，请选择区服和角色…':action==='ledger'?'正在同步宝箱明细…':'正在核对账号、今日次数和余额，请稍候…');
      else chestNote=null;
      busy=true;render();
      status.textContent=action==='exchange'?'正在核对余额并自动抽宝箱，请勿重复操作…':/^(new|login)$/.test(action)?'正在加载腾讯授权…':action.startsWith('toggle')?'正在保存…':'正在连接道聚城…';
      try{
        const res=await invoke(action,target);
        if(!overlay.isConnected)return;
        if(res.selected)chosen.d=res.selected;
        const latest=await invoke('report');
        if(latest.accounts){data=latest;selectRole();}
        status.textContent=res.error?(res.message||errors[res.error]||errors.uncertain):res.cancelled?'操作已取消':res.saved?'已保存设置':res.removed?'账号已移除':res.message||'已更新';
        if(box)notifyChest(status.textContent,!!res.error);
        q('.ci-time').textContent='更新于 '+stamp(Date.now()).slice(11);
      }catch(_){status.textContent=errors.uncertain;if(box)notifyChest(status.textContent,true);}
      finally{busy=false;if(overlay.isConnected)render();}
    }
    all('[data-service]').forEach(b=>b.onclick=()=>{
      if(busy)return;
      service=b.dataset.service;selectRole();changePage('run');
    });
    all('[data-page]').forEach(b=>b.onclick=()=>changePage(b.dataset.page));
    q('.ci-open').onclick=()=>request('new');
    q('.ci-login').onclick=()=>request('login');
    q('.ci-query').onclick=()=>request('query');
    q('.ci-remove').onclick=()=>request('remove');
    q('.ci-ledger').onclick=()=>request('ledger');
    q('.ci-run').onclick=()=>request('run');
    q('.ci-role').onclick=()=>request('role');
    q('.ci-exchange').onclick=()=>request(q('.ci-exchange').dataset.action);
    filter.onchange=range.onchange=render;
    q('.ci-refresh').onclick=()=>id?request('query'):refresh;
    dismiss=()=>{overlay.remove();button.focus();};
    q('.daily-close').onclick=close;
    overlay.onclick=e=>{if(e.target===overlay)close();};
    overlay.onkeydown=e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
      if(e.key==='Tab'){
        const items=all('button:enabled,select:enabled,[tabindex="0"]').filter(b=>b.getClientRects().length);
        const first=items[0],last=items[items.length-1];
        if(e.shiftKey && e.target===first){e.preventDefault();last.focus();}
        else if(!e.shiftKey && e.target===last){e.preventDefault();first.focus();}
      }
    };
    document.body.appendChild(overlay);q('.daily-close').focus();changePage('run');
    refresh();
  }
  return {open,close,summary};
})();
