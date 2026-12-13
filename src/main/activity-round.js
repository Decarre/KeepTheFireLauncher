'use strict';

// Only read the current scene and battle flags exposed by the existing client.
function inspectActivity(){
 const movies=Array.from(document.querySelectorAll('object,embed')).filter(m=>
  typeof m.easySealedNinja==='function' && typeof m.easyBattleReplay==='function');
 if(movies.length!==1)return null;
 const movie=movies[0];
 const map=JSON.parse(movie.easySealedNinja('state',0,0,''));
 const fight=JSON.parse(movie.easyBattleReplay('inspect',''));
 // EasySealedNinja.moving means sceneToId targets a DIFFERENT map. Walking changes x/y only.
 if(map.status!=='ok'||map.moving!==false||map.village!==false||fight.status!=='ok'||fight.replay!==false)return null;
 return {scene:map.scene,battling:map.battling,fighting:fight.fighting,type:fight.type};
}
async function inspect(controller){
 const contexts=[...controller.readyContexts];
 if(contexts.length!==1)throw Error('无法唯一确定当前游戏页面');
 const contextId=contexts[0];
 const r=await controller.api.sendCommand('Runtime.evaluate',{
  contextId,returnByValue:true,expression:'('+inspectActivity.toString()+')()'
 });
 const value=r.result?.value;
 if(!value||!Number.isSafeInteger(value.scene)||value.scene<=0||
    typeof value.battling!=='boolean'||typeof value.fighting!=='boolean'||
    !controller.readyContexts.has(contextId))throw Error('无法确认活动场景或战斗状态');
 return {...value,contextId};
}
const {performance}=require('perf_hooks');
const now=()=>performance.now();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

class ActivityRounds {
 constructor(){this.jobs=new Map();}
 cancel(guest){
  this.jobs.get(guest)?.cancel();
 }
 checkForeground(){
  for(const job of this.jobs.values())if(!job.valid())job.cancel();
 }
 async run({guest,controller,valid,kind,notify,reserve,retreat=false}){
  if(!['fox','beast'].includes(kind)||this.jobs.has(guest))throw Error('活动无效或正在进行');
  const start=now(),limit=kind==='fox'?720000:180000;
  let abort;
  const cancelled=new Promise((_,reject)=>{abort=reject;});
  let stopped=false;
  const job={valid,cancel:()=>{stopped=true;abort(Error('操作已停止'));}};
  this.jobs.set(guest,job);
  const check=()=>{
   if(stopped||this.jobs.get(guest)!==job||!valid()||now()-start>=limit)throw Error('活动已超时或页面状态已改变');
  };
  const timer=setInterval(()=>{try{check();}catch(e){abort(e);}},200);
  const read=async()=>{
   check();
   const s=await inspect(controller);
   check();
   return s;
  };
  const task=async()=>{
    const {adapter,enterBoss,foxDelay}=require('./boss-entry');
    const {autoBattle,capture}=require('./activity-battle');
    const call=adapter(controller,kind,check);
    if(kind==='fox' && foxDelay(Date.now())===null)return '九尾仅在北京时间周四 20:10–20:59 可启动';
    notify(kind==='beast'?'正在检查组织通灵兽':'正在检查九尾入侵');
    const entry=await enterBoss({kind,call,now,sleep,notify,reserve});
    if(entry.message)return entry.message;
    const verifyMap=async()=>{
     if(await call('state')!=='inside:'+entry.scene)throw Error('活动地图已变化，已停止');
    };
    if(kind==='fox'){
     if(retreat!==true)return '已进入九尾，请开启游戏自动战斗。本轮不会自动撤退';
     notify('已进场，请开启游戏自动战斗，20:20 起等待开战');
     for(;;){
      const delay=foxDelay(Date.now());
      if(delay===null)throw Error('九尾活动时间已结束');
      if(!delay)break;
      await sleep(Math.min(2000,delay));
      await verifyMap();
     }
    }
    const viewport=await guest.executeJavaScript('({width: innerWidth, height: innerHeight})');
    const scale=guest.getZoomFactor();
    if(!Number.isFinite(scale)||scale<=0||!Number.isInteger(viewport?.width)||!Number.isInteger(viewport.height)||viewport.width<720||viewport.height<405||
       Math.abs(viewport.width/viewport.height-16/9)>.01)throw Error('请使用 16:9 游戏画面');
    const stable=()=>{
     check();
     if(guest.getZoomFactor()!==scale)throw Error('游戏缩放已改变，请重新启动活动');
    };
    const readBoss=async()=>{
     await verifyMap();
     const s=await read();
     if(s.scene!==entry.scene)throw Error('未确认活动地图，已停止');
     return s;
    };
    return autoBattle({kind,read:readBoss,check:stable,sleep,now,notify,
     frame:async()=>{
      if(kind==='beast'){
       const result=await call('count');
       if(/^count:[012]$/.test(result))return capture(guest,Number(result.slice(-1)));
      }
      return capture(guest);
     },
     click(x,y){
      stable();
      const px=Math.round(x*viewport.width*scale/1440),py=Math.round(y*viewport.height*scale/810);
      for(const type of ['mouseDown','mouseUp'])guest.sendInputEvent({type,x:px,y:py,button:'left',clickCount:1});
      guest.sendInputEvent({type:'mouseMove',x:Math.round(viewport.width*scale*.54),y:Math.round(viewport.height*scale*.55)});
     }});
  };
  const stop=()=>job.cancel();
  guest.once('destroyed',stop);
  guest.once('did-start-navigation',stop);
  try{
   return await Promise.race([task(),cancelled]);
  }finally{
   clearInterval(timer);
   guest.removeListener('destroyed',stop);
   guest.removeListener('did-start-navigation',stop);
   this.jobs.delete(guest);
  }
 }
}
module.exports.ActivityRounds=ActivityRounds;
