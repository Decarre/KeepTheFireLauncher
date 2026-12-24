'use strict';
const os=require('os');
const {version,profileVersion,features}=require('../shared/core/features');
const core=Object.freeze({version,profileVersion,count:features.length});
const slots=require('./resource-slots');
function frameRate(mode,base,visible,working){
 if(visible||mode==='performance'||working)return base;
 if(mode==='idle')return 15;
 return 0;
}
class RuntimeHealth{
 constructor({settings,animations,controllers,app,clock}){
  Object.assign(this,{settings,animations,controllers,app,clock});
 }
 start(){
  if(this.timer)return;
  this.timer=setInterval(()=>this.refresh(),10000);
  this.timer.unref();
 }
 rate(guest){
  const c=this.controllers.get(guest),mode=this.settings.get('performanceMode');
  return frameRate(mode,this.settings.get('gameFrameRate'),!c||c.visible?.(),
   c?.dailyQueue.active||c?.dailyQueue.timed?.standaloneBusy()||c?.dailyQueue.timed?.hold());
 }
 refresh(){
  const pressure=os.freemem()<Math.min(1024**3,os.totalmem()*.1);
  const mode=this.settings.get('performanceMode');
  const factor=pressure ? 0.25 : mode==='idle' ? 0.5 : 1;
  const cache=this.animations;
  cache.runtimeCap=Math.floor(this.settings.get('animationMemoryMB')*1048576*factor);
  while(cache.memory>cache.runtimeCap&&cache.hot.size)cache.evict(cache.hot.keys().next().value);
  for(const [guest,c] of this.controllers){
   if(c.stopped||guest.isDestroyed())continue;
   const rate=this.rate(guest);
   if(c.lastTarget!==rate){c.lastTarget=rate;c.updateDisplaySettings();}
  }
 }
 snapshot(){
  const metrics=this.app.getAppMetrics();
  const flash=metrics.filter(m=>/^(ppapi plugin|pepper plugin)$/i.test(m.type)&&m.memory)
   .map(m=>({pid:m.pid,memory:Math.round(m.memory.workingSetSize/1024)}));
  return {core,flash,jobs:this.clock.jobs.size,memory:Math.round(this.animations.memory/1048576),
   pending:slots.movies.queue.length+slots.large.queue.length+(this.animations.pendingEffects?.size||0),
   diskFiles:this.animations.records?.size||0, localHits:this.animations.hits||0, cacheSaves:this.animations.saves||0,
   tabs:[...this.controllers].filter(([g])=>!g.isDestroyed()).map(([g,c])=>{
    const m=metrics.find(x=>x.pid===g.getOSProcessId());
    return {id:g.id,ready:c.hasAuthenticatedPlayer(),visible:c.visible(),rate:this.rate(g),
     memory:m?.memory?Math.round(m.memory.workingSetSize/1024):null,
     task:c.dailyQueue.summary,features:[...(c.resource?.health||[['游戏接口','初始化失败']])]};
   })};
 }
 stop(){clearInterval(this.timer);this.timer=null;}
}
module.exports={RuntimeHealth,frameRate};
