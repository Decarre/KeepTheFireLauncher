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
  this.closedSessions=0; this.sessionResets=0; this.evictions=0;
  this.pressure='normal';
 }
 start(){
  if(this.timer)return;
  this.rebalance();
  this.timer=setInterval(()=>this.refresh(),10000);
  this.timer.unref();
 }
 rate(guest){
  const c=this.controllers.get(guest),mode=this.settings.get('performanceMode');
  return frameRate(mode,this.settings.get('gameFrameRate'),!c||c.visible?.(),
   c?.dailyQueue.active||c?.dailyQueue.timed?.standaloneBusy()||c?.dailyQueue.timed?.hold());
 }
 rebalance(free=os.freemem()){
  const mb=1048576;
  // Hysteresis prevents alternating reload/eviction around each threshold.
  const critical=free < (this.pressure==='critical'?512:256)*mb;
  const low=free < (this.pressure==='normal'?1024:1280)*mb;
  this.pressure=critical?'critical':low?'low':'normal';
  const cache=this.animations;
  cache.critical=critical;
  const factor=critical?0:low?0.25:this.settings.get('performanceMode')==='idle'?0.5:1;
  cache.runtimeCap=Math.floor(this.settings.get('animationMemoryMB')*mb*factor);
  if(cache.memory<=cache.runtimeCap)return;
  const foreground=new Set();
  for(const state of cache.clients.values()){
   if(state.controller?.visible?.())for(const job of state.wanted.values())foreground.add(job.url);
  }
  for(const visible of [false,true]){
   for(const url of cache.hot.keys()){
    if(cache.memory<=cache.runtimeCap)return;
    if(foreground.has(url)===visible){cache.evict(url);this.evictions++;}
   }
  }
 }
 refresh(){
  this.rebalance();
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
  return {core,flash,sessions:this.controllers.size,resets:this.sessionResets,closed:this.closedSessions,
   pressure:this.pressure,evictions:this.evictions,capMB:Math.round((this.animations.runtimeCap||0)/1048576),jobs:this.clock.jobs.size,memory:Math.round(this.animations.memory/1048576),
   pending:slots.movies.queue.length+slots.large.queue.length+(this.animations.pendingEffects?.size||0),
   earlyHits:this.animations.earlyHits||0, diskFiles:this.animations.records?.size||0, localHits:this.animations.hits||0, cacheSaves:this.animations.saves||0,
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
