'use strict';
const {calendar}=require('./checkin-calendar');
const shop='https://daoju.qq.com/mall/judou.shtml?sBizCode=hyol';
const ledger='https://daoju.qq.com/mall/coin.shtml';
const tasks='https://daoju.qq.com/mall/task.shtml';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function bounded(promise,ms){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),ms);})])
    .finally(()=>clearTimeout(timer));
}
function profile(){
  const name=document.querySelector('#login_qq_judou')?.innerText.trim();
  if(!document.querySelector('#logined_index')?.getClientRects().length || !name || name==='xx')return null;
  const value=document.querySelector('#judou_num')?.textContent.replace(/[\s,，]/g,'').match(/^([0-9]+)(?:个?聚豆)?$/)?.[1];
  return {name:name.slice(0,48),balance:/^\d+$/.test(value)?Number(value):null};
}
function chest(orderRequest){
  const cards=[...document.querySelectorAll('li .bou_nam')].filter(n=>n.innerText.trim()==='限定忍者宝箱' && n.getClientRects().length)
    .map(n=>n.closest('li')).filter(n=>n.querySelector('input[name=sBizCode]')?.value==='hyol' &&
      n.querySelector('input[name=iType]')?.value==='27' && n.querySelector('input[name=iGoodsId]')?.value==='1000');
  if(cards.length!==1)return null;
  const card=cards[0], cost=card.querySelector('.judo-num')?.innerText.replace(/\s/g,'').match(/^(\d+)聚豆$/);
  if(!cost || Number(cost[1])!==10)return null;
  if(orderRequest){
    const {role,account,balance,today}=orderRequest;
    const field=name=>card.querySelector('input[name='+name+']')?.value;
    if(field('iActionId')!=='3164'||window.sBizCode!=='hyol'||!role.zone||!role.roleId||!role.name)return null;
    const button=card.querySelector('a.ex-btn#buy_btn');
    if(button?.innerText.trim()!=='抽奖')return null;
    // Use the shop's order widget with the zone returned by its own role picker.
    // One invocation orders one chest. A timeout must never trigger a retry.
    return new Promise(resolve=>{
      let finished=false;
      const end=result=>{finished=true;resolve(result);};
      const deadline=Date.now()+12000;
      setTimeout(()=>end({error:'uncertain'}),12000);
      window.need('daoju.hx.order',order=>{
        if(finished||Date.now()>=deadline)return;
        const owner=document.querySelector('#login_qq_judou')?.innerText.trim();
        const coins=document.querySelector('#judou_num')?.textContent.replace(/[\s,，]/g,'').match(/^(\d+)(?:个?聚豆)?$/)?.[1];
        if(!card.isConnected||owner!==account||Number(coins)!==balance||balance<10||
           new Date(Date.now()+28800000).toISOString().slice(0,10)!==today||
           card.querySelector('.judo-num')?.innerText.replace(/\s/g,'')!=='10聚豆')return end({error:'changed'});
        order.init({appid:'1003',biz:'hyol',plug_id:9800,iActionId:field('iActionId'),_v:'v3',
          hasCenter:0,areaType:2,iActionType:'27',iGameType:1,onBuyError:()=>end({error:'rejected'})});
        order.buy({iSeqId:'1000',_ver:'v3',iZone:role.zone,lRoleId:role.roleId,
          roleName:encodeURIComponent(role.name),channel:1,p_tk:window.D.judou.getACSRFToken(),
          judoucallback(json,error){
            if(error||String(json?.ret)!=='0')return end({error:'rejected'});
            end({submitted:true});
          }},{sBizCode:'hyol'});
      });
    });
  }
  return {cost:Number(cost[1])};
}
function readLedger(first){
  if(first===true){
    const tab=document.querySelector('#tab_coin a[title="兑换记录"]');
    if(!tab)return false;
    // Wait for the page's default tab initialization before switching.
    if(!document.querySelector('#tab_coin a.current'))return false;
    if(!tab.classList.contains('current'))tab.click();
    return tab.classList.contains('current');
  }
  if(!document.querySelector('#tab_coin a.current[title="兑换记录"]'))return null;
  const rows=[...document.querySelectorAll('.vat-td')].filter(row=>row.getClientRects().length);
  if(!rows.length)return null;
  const records=rows.map(row=>{
    const value=s=>row.querySelector(s)?.innerText.trim();
    const detail=row.nextElementSibling;
    const lines=detail?.matches('.vat-open')?[...detail.querySelectorAll('p')].map(p=>p.textContent.trim()):[];
    const text=label=>lines.find(x=>x.startsWith(label))?.slice(label.length).trim().slice(0,60)||'';
    const area=text('兑换大区：');
    const prize=text('抽中奖品：')||value('.ot5')?.split('[展开详情]')[0].split('[收起详情]')[0].trim().slice(0,64)||'';
    return {name:value('.dao-nam'),time:value('.ot4'),cost:value('.ot3'),prize,
      area:area==='无'||area.includes('undefined')?'':area};
  });
  const today=new Date(Date.now()+28800000).toISOString().slice(0,10);
  // Do not infer remaining quota from a truncated day.
  if(first==='quota' && records.every(r=>r.time?.startsWith(today)) &&
    (records.length>=20||document.querySelector('#page_wrapper [page="2"]')?.offsetWidth))return 'incomplete';
  return records.filter(r=>r.name==='限定忍者宝箱' && /^\d+$/.test(r.cost) && /^\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d$/.test(r.time));
}
function readTasks(key){
  const list=[...document.querySelectorAll('#blk_task_list li[ruleid]')];
  if(!list.length && !document.querySelector('#blk_task_list .default_con'))return null;
  const result=[];
  for(const item of list){
    const name=item.querySelector('.dec')?.innerText.trim().slice(0,80);
    const id=['actid','flowid','ruleid'].map(k=>item.getAttribute(k)).join('-');
    const button=item.querySelector('.btn_get');
    if(!name || !button)continue;
    const claimable=button.getClientRects().length>0 && button.matches('.btn_blk_task_list_get') && button.innerText.trim()==='领取奖励';
    if(key && id===key && claimable && /^\d+-\d+-\d+$/.test(id)){button.click();return true;}
    result.push({id,name,claimable,state:button.innerText.trim().slice(0,16)});
  }
  return key?false:result;
}
function createSession(parent,slot,options={}){
  const {BrowserWindow,session}=require('electron');
  if(!/^d[a-f0-9]{16}$/.test(slot))throw Error('account');
  const ses=session.fromPartition((options.temporary?'':'persist:')+'ktf-djc-'+slot);
  if(!ses.__ktfLocked){
    ses.__ktfLocked=true;
    ses.setPermissionRequestHandler((_wc,_perm,done)=>done(false));
    ses.on('will-download',e=>e.preventDefault());
  }
  const win=new BrowserWindow({parent,modal:true,show:false,width:1000,height:710,useContentSize:true,
    title:'续火 · 道聚城',autoHideMenuBar:true,webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,
      sandbox:true,disableDialogs:true,enableRemoteModule:false,webSecurity:true,webviewTag:false,plugins:false,backgroundThrottling:false}});
  const wc=win.webContents;
  win.setMenu(null);
  win.on('page-title-updated',e=>e.preventDefault());
  wc.on('new-window',e=>e.preventDefault());
  wc.on('will-navigate',(e,url)=>{if(url!==shop && url!==tasks && url!==ledger)e.preventDefault();});
  wc.on('will-redirect',(e,url,_inPlace,main)=>{if(main && url!==shop && url!==tasks && url!==ledger)e.preventDefault();});
  wc.on('before-input-event',(e,k)=>{if(k.key==='Escape' && k.type==='keyDown'){e.preventDefault();win.close();}});
  const close=()=>{if(!win.isDestroyed())win.destroy();};
  const active=()=>!parent.isDestroyed() && !win.isDestroyed() && !wc.isDestroyed();
  async function read(fn,arg){
    if(!active())throw Error('closed');
    if(wc.getURL()!==(fn===readTasks?tasks:fn===readLedger?ledger:shop))throw Error('page');
    return bounded(wc.executeJavaScript('('+fn.toString()+')('+JSON.stringify(arg)+')'),15000);
  }
  async function until(check,ms=12000){
    const end=Date.now()+ms;
    while(active() && Date.now()<end){
      const value=await check();
      if(value)return value;
      await pause(250);
    }
    throw Error(active()?'timeout':'closed');
  }
  async function load(url=shop){
    await bounded(wc.loadURL(url),26000);
    if(url===shop)await until(()=>read(()=>!!window.milo?.ams && !!document.querySelector('#unlogin_index a')));
  }
  async function login(){
    const existing=await until(()=>read(profile),1800).catch(()=>null);
    if(existing)return existing;
    await read(()=>{document.querySelector('#unlogin_index a').click();});
    await until(()=>read(()=>[...document.querySelectorAll('iframe.loginframe')].some(f=>
      new URL(f.src).origin==='https://graph.qq.com' && f.offsetWidth>0)));
    await wc.insertCSS('body{overflow:hidden!important}body> :not(.qConnectLogin){visibility:hidden!important}.qConnectLogin{background:#fff!important;position:fixed!important;inset:0!important;width:100%!important;height:100%!important}.qConnectLoginContent{position:fixed!important;left:50%!important;top:50%!important;margin:0!important;transform:translate(-50%,-50%)!important}');
    win.setTitle('续火 · 腾讯 QQ 授权 · graph.qq.com');
    win.setContentSize(800,475);win.center();
    await until(()=>read(()=>{
      const frame=document.querySelector('iframe.loginframe');
      if(!frame || getComputedStyle(frame).visibility!=='visible')return false;
      const r=frame.getBoundingClientRect();
      return r.width>400 && r.height>260 && r.x>=-3 && r.y>=-3 && r.right<=innerWidth+3 && r.bottom<=innerHeight+3;
    }),4000);
    if(options.probe)return {authorization:true};
    // A QQ callback can replace the entire document, clearing insertCSS.
    // Hide before the next top-level document paints, even on a reload.
    const conceal=()=>{if(active() && win.isVisible())win.hide();};
    const navigating=(_e,_url,inPlace,main)=>{if(main&&!inPlace)conceal();};
    wc.on('did-start-navigation',navigating);
    wc.on('will-navigate',conceal);
    wc.on('did-navigate',conceal);
    win.show();
    const result=await until(async()=>{
      try{return await read(profile);}catch(_){return null;}
    },150000);
    conceal();
    wc.removeListener('did-start-navigation',navigating);
    wc.removeListener('will-navigate',conceal);
    wc.removeListener('did-navigate',conceal);
    ses.flushStorageData();await ses.cookies.flushStore();
    return result;
  }
  const dialogCSS='body{overflow:hidden!important;background:white!important}body>*{visibility:hidden!important}body>#roleselecterhyol,body>#tc_1000_27,body>.floaterdialog,#tc_1000_27,[role=dialog],.dialog,.pop,.mod_dialog,.pop-box,.comm_pop,.layer{visibility:visible!important}';
  async function chooseRole(){
    // Separate role lookup. No order is created by this callback.
    await read(()=>new Promise(resolve=>window.need('biz.roleselector',selector=>{
      window.__ktfRole=null;
      // Tencent removes the dialog before calling submitEvent.
      let chosen;
      document.addEventListener('click',event=>{
        if(!event.target.closest?.('#confirmButtonId_hyol'))return;
        const get=id=>document.getElementById(id+'_hyol')?.selectedOptions?.[0];
        const group=get('area1ContentId'),zone=get('areaContentId');
        chosen={first:group?.value||'',second:zone?.value||'',area:zone?.text.trim()||''};
      },true);
      selector.init({gameId:'hyol',isQueryRole:true,isShutdownSubmit:false,
        submitEvent(role){
          const data=role?.submitData;
          const name=String(data?.rolename||'').trim();
          if(!name||!data?.areaid||data.roleid==null){
            window.__ktfRole={error:'role'};return false;
          }
          window.__ktfRole={...chosen,area:chosen?.area||String(data.areaname||''),name,zone:String(data.areaid),roleId:String(data.roleid)};
          return false;
        },cancelEvent(){window.__ktfRole={cancelled:true};}});
      selector.show();resolve(true);
    })));
    await wc.insertCSS(dialogCSS);
    await until(()=>read(()=>{const el=document.querySelector('#confirmButtonId_hyol');
      return el?.offsetWidth && getComputedStyle(el).visibility==='visible';}));
    if(options.probe)return {ready:true};
    win.setTitle('续火 · 选择火影忍者 OL 角色（仅查询，不扣聚豆）');
    win.show();win.focus();
    const choice=await until(()=>read(()=>window.__ktfRole),180000);
    win.hide();
    return choice;
  }
  async function exchange(role,account,balance,today){
    if(options.probe)throw Error('disabled');
    return read(chest,{role,account,balance,today});
  }
  return {load,login,chooseRole,
    restore:store=>store.restore(ses),remember:store=>store.save(ses),
    profile:()=>until(()=>read(profile),3500).catch(()=>null),catalog:()=>until(()=>read(chest,false)),
    async calendar(action){
      if(action!=='query')await pause(1500);
      return read(calendar,action);
    },exchange,close,
    async matchesAccount(tag){
      if(!tag)return false;
      const {makeTransport,client}=require('./checkin-client');
      const transport=makeTransport(ses,require('electron').net);
      try{
        const result=await client(transport.send,slot,tag).calendar('query');
        if(result.error==='login')throw Error('login');
        return typeof result.signed==='boolean';
      }finally{transport.close();}
    },
    async ledger(quota){
      await load(ledger);
      await until(()=>read(readLedger,true));
      const rows=await until(()=>read(readLedger,quota?'quota':false),12000);
      if(rows==='incomplete')throw Error('quota');
      return rows;
    },
    async taskList(){await load(tasks);return until(()=>read(readTasks,''));},
    async claim(id){
      if(!await read(readTasks,id))return false;
      // Don't unload the page while Tencent is processing the claim.
      await until(async()=>(await read(readTasks,''))?.some(t=>t.id===id && t.state==='已领取'),4500)
        .catch(e=>{if(e.message!=='timeout')throw e;});
      return true;
    }};
}
module.exports={createSession,profile,chest,readTasks};
