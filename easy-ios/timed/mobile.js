'use strict';
const {FairyActivity,activityWindow}=require('fairy-activity');
const {Gvg}=require('gvg');
const {watch,schedule,due}=require('beast-schedule');
const {enterBoss,foxDelay}=require('boss-entry');
const {autoBattle}=require('activity-battle');
const {mountTimedActivities}=require('timed-activities');
// WebKit requires the Window receiver for timers.
const clock={now:()=>Date.now(),setTimeout:(fn,ms)=>globalThis.setTimeout(fn,ms),clearTimeout:id=>globalThis.clearTimeout(id)};
const today=()=>require('../../src/shared/core').calendar.beijingDate(Date.now());
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function settings(raw={}) {
  return {...schedule(raw),...Object.fromEntries(['arena','battlefield','autoWar','autoCross'].map(k=>[k,raw[k]===true]))};
}

function createActivities({send,post,busy,button,stop,notice,panel,records={}}) {
  let role,foreground=true,display,job,version=0,modified=0;
  const history=new Map();
  function inform(message) {
    if(role)role.message=message;
    notice.textContent=message;
    button.title=message;
    button.classList.toggle('has-notice',!display);

  }
  function cancel() {
    if (!job) return;
    job=null;
    stop.hidden=true;
    inform('已停止活动，请在游戏中核对当前状态');
  }
  function shutdown() {
    version++;
    if(!role)return;
    role.fairy?.stop();
    role.gvg?.stop();
    role.gvg=null;
    clearTimeout(role.captureTimer);
    cancel();
  }
  function save(r,value) {
    post({runID:r.id,timed:value});
    records[r.key]=value;
  }
  function valid(r,epoch) {
    return foreground && role===r && version===epoch;
  }
  function occupied(r) {
    const w=activityWindow(Date.now());
    return w.active && r.value[w.kind] && !r.history.done.has(w.key);
  }
  function configure() {
    shutdown();
    if (!role || !foreground) return;
    const r=role,epoch=version,v=r.value;
    const current=()=>valid(r,epoch);
    const blocked=()=>!!job || busy();
    const contexts=new Set([r.id]);
    const api={
      async fairy(...args) {
        if(!current()||blocked())throw Error('角色忙碌');
        return send('Fairy',args);
      },
      async gvg(...args) {
        if(!current()||blocked()||occupied(r))throw Error('角色忙碌');
        const result=await send('Gvg',args);
        return result.value;
      }
    };
    const fairy=r.fairy=new FairyActivity(api,()=>contexts,inform,clock);
    fairy.allowed=k=>v[k];
    fairy.completed=r.history.done;
    if(v.battlefield||v.arena)fairy.start();
    if(v.autoWar||v.autoCross) {
      const controller={api,readyContexts:contexts,hasAuthenticatedPlayer:current};
      r.gvg=new Gvg(controller,v.autoWar?(v.autoCross?'both':'war'):'cross',clock,
        r.history.war,x=>inform(x.message),()=>blocked()||occupied(r));
    }
    r.capture=async()=>{
      if (!current()||blocked()||occupied(r)||r.gvg?.attempt||records[r.key]?.captureDate===today())return;
      await round('beast',false,true);
    };
    watch(r,current);
  }
  async function round(kind,retreat,scheduled=false) {
    const r=role,epoch=version;
    if(!r || !valid(r,epoch) || busy() || job || occupied(r) || r.gvg?.attempt)
      throw Error('请等待角色空闲后再开始活动');
    if(kind!=='fox'&&kind!=='beast')throw Error('未知活动');
    if(kind==='fox' && foxDelay(Date.now())===null)throw Error('九尾仅限周四 20:10–20:59');
    const now=()=>performance.now();
    const end=now()+(kind==='fox'?720000:180000);
    const task=job={};
    const check=()=>{
      if(job!==task || !valid(r,epoch) || busy() || now()>=end || (kind==='fox' && foxDelay(Date.now())===null))
        throw Error('活动已停止或超时');
    };
    const call=async(action,...args)=>{
      check();
      const reply=await send('Boss',[kind,action,...args]);
      check();
      if(reply.status!=='ok')throw Error(reply.message||'游戏未就绪');
      return reply.value;
    };
    stop.hidden=false;
    inform('正在检查活动状态');
    try {
      const entry=await enterBoss({kind,call,now,sleep,notify:inform,reserve(){
        check();
        if(kind==='beast'){
          if(scheduled && (!due(r.value,Date.now())||records[r.key]?.captureDate===today()))throw Error('已过预约时间或今日已启动');
          save(r,{...r.value,captureDate:today()});
        }
      }});
      check();
      if(entry.message)return inform(entry.message);
      if(kind==='fox'){
        if(!retreat)return inform('已进入九尾，请开启游戏自动战斗。本次不会自动撤退');
        inform('已进场，请开启游戏自动战斗，20:20 等待开战');
        while(foxDelay(Date.now())>0){
          await sleep(1000);
          if(await call('state')!=='inside:'+entry.scene)throw Error('已离开九尾地图');
        }
      }
      const result=await autoBattle({kind,check,now,sleep,notify:inform,
        read:async()=>{
          const state=await call('read',entry.scene);
          if(state?.scene!==entry.scene)throw Error('活动地图或战斗状态已变化');
          return {...state,contextId:r.id};
        },
        frame:()=>call('frame',entry.scene),
        click:async(button,view,type)=>{
          if(await call('press',entry.scene,view,type??0)!=='pressed')throw Error('控件已变化，未执行操作');
        }
      });
      check();
      inform(result);
    } catch(e) {
      if(job===task)inform(e.message);
    } finally {
      if(job===task){job=null;stop.hidden=true;}
    }
  }
  function close() {
    if(!display)return;
    display.dispose();
    display=null;
    panel.hidden=true;
    panel.querySelector('.timed-body').replaceChildren();
  }
  function open(onClose) {
    if(!role)throw Error('请先进入角色');
    close();
    const r=role;
    const done=()=>{close();onClose();};
    const invoke=async(channel,id,payload)=>{
      if(role!==r || id!==r.id || (payload && payload.token!==r.token))throw Error('角色或设置已改变，请重新打开');
      if(channel==='activity-round')return round(payload.kind,payload.retreat);
      if(payload){
        if(job)throw Error('请先停止正在进行的活动');
        const value=settings(payload.value);
        save(r,{...value,captureDate:records[r.key]?.captureDate||''});
        r.value=value;r.token=++modified;
        configure();
      }
      const windows={};
      for(const key of ['battlefield','arena']){
        const w=activityWindow(Date.now(),key);
        windows[key]={...w,finished:r.history.done.has(w.key)};
      }
      return {windows,value:r.value,token:r.token,gvg:r.gvg?.message,
        captureStatus:records[r.key]?.captureDate===today()?'今日已启动，不再自动重试':r.message};
    };
    button.classList.remove('has-notice');
    panel.hidden=false;
    panel.querySelector('.timed-close').onclick=done;
    display=mountTimedActivities(panel.querySelector('.timed-body'),invoke,r.id,panel.querySelector('header p'),done);
  }
  stop.onclick=cancel;
  return {open,close,cancel,running:()=>!!job,
    focus(value){if(foreground!==value){foreground=value;configure();}},
    bind(id,key){
      if(role?.id===id && role.key===key)return;
      shutdown();close();role=null;button.classList.remove('has-notice');notice.textContent='';button.title='限时活动';
      if(!id||!/^\d{5,12}:\d{1,8}$/.test(key))return;
      if(!history.has(key))history.set(key,{done:new Set(),war:new Map()});
      let value;
      try{value=settings(records[key]);}catch{value=settings();}
      role={id,key,value,token:++modified,history:history.get(key),message:''};
      configure();
    }
  };
}
module.exports={createActivities};
