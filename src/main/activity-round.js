'use strict';

function readSnapshot(raw,scene,contextId){
 if(raw==='replay')throw Error('已进入观战或录像，活动已停止');
 const m=/^live:([1-9]\d*):([01]):([01]):(\d+)$/.exec(raw);
 if(!m||Number(m[1])!==scene||!Number.isSafeInteger(Number(m[4]))||
    (m[3]==='1')!==(Number(m[4])>0))throw Error('未确认活动地图或战斗状态，已停止');
 return {contextId,scene,battling:m[2]==='1',fighting:m[3]==='1',type:Number(m[4])};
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
 async run({guest,controller,valid,invalidReason,kind,notify,reserve,visual=false,retreat=false}){
  if(!['fox','beast'].includes(kind)||this.jobs.has(guest))throw Error('活动无效或正在进行');
  const start=now(),limit=kind==='fox'?720000:180000;
  let abort;
  const cancelled=new Promise((_,reject)=>{abort=reject;});
  let stopped=false;
  const job={valid,cancel:()=>{stopped=true;abort(Error('操作已停止'));}};
  this.jobs.set(guest,job);
  const check=()=>{
   if(stopped||this.jobs.get(guest)!==job)throw Error('活动已停止');
   if(now()-start>=limit)throw Error('超过活动执行时限，已停止');
   if(!valid())throw Error(invalidReason?.()||'活动页面状态已改变，已停止');
  };
  const timer=setInterval(()=>{try{check();}catch(e){abort(e);}},200);
  const task=async()=>{
    const {adapter,enterBoss,foxDelay}=require('./boss-entry');
    const {autoBattle}=require('./activity-battle');
    const call=adapter(controller,kind,check);
    const [contextId]=controller.readyContexts;
    if(kind==='fox' && foxDelay(Date.now())===null)return '九尾仅在北京时间周四 20:10–20:59 可启动';
    notify(kind==='beast'?'正在检查组织通灵兽':'正在检查九尾入侵');
    const screen=visual && (kind==='beast'||retreat) ? await require('./activity-visual').prepare(guest,check) : null;
    const entry=await enterBoss({kind,call,now,sleep,notify,reserve});
    if(entry.message)return entry.message;
    const verifyMap=async()=>{
     if(await call('state')!=='inside:'+entry.scene)throw Error('活动地图已变化，已停止');
    };
    if(kind==='fox'){
     if(retreat!==true)return '已进入九尾，请开启游戏自动战斗。本轮不会自动撤退';
     notify(screen?'已进场，请开启游戏自动战斗，20:20 起等待开战':'已进场，20:20 起等待开战并检查自动战斗');
     for(;;){
      const delay=foxDelay(Date.now());
      if(delay===null)throw Error('九尾活动时间已结束');
      if(!delay)break;
      await sleep(Math.min(2000,delay));
      await verifyMap();
     }
    }
    const readBoss=async()=>{
     for(let i=0;i<12;i++){
      const value=await call('snapshot',entry.scene);
      if(value!=='loading')return readSnapshot(value,entry.scene,contextId);
      await sleep(160);
     }
     throw Error('战斗类型未就绪，已停止');
    };
    if(screen)return require('./activity-visual').autoBattle({kind,read:readBoss,sleep,now,notify,...screen});
    return autoBattle({kind,read:readBoss,check,sleep,now,notify,
      control:()=>call('control',entry.scene),
      enableAuto:type=>call('auto',entry.scene,'',type),
      autoStatus:type=>call('autoStatus',entry.scene,'',type),
      pressControl:async(view,type)=>{
        if(await call('press',entry.scene,view,type)!=='pressed')
          throw Error('活动控件已改变或不可用，已停止，请核对游戏状态');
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
