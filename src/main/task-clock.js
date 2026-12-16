'use strict';
// One native alarm across tabs. Recheck wall time on wake, never replay missed ticks.
class TaskClock {
 constructor(base={now:Date.now,setTimeout,clearTimeout},onError=()=>{}){
  this.base=base;this.onError=onError;this.jobs=new Map();this.seq=0;
  this.now=()=>base.now();
 }
 scope(priority=0){
  const owner={};
  return {now:this.now,setTimeout:(fn,delay)=>this.add(owner,priority,fn,delay),
   clearTimeout:id=>{if(this.jobs.delete(id))this.arm();},
   dispose:()=>{for(const [id,j] of this.jobs)if(j.owner===owner)this.jobs.delete(id);this.arm();}};
 }
 add(owner,priority,fn,delay){
  if(this.stopped)return null;
  const id=++this.seq;
  this.jobs.set(id,{owner,priority,fn,at:this.now()+Math.max(0,delay||0)});
  this.arm();return id;
 }
 arm(){
  if(this.draining||this.stopped)return;
  if(this.timer!=null)this.base.clearTimeout(this.timer);
  this.timer=null;
  let next=Infinity;
  for(const j of this.jobs.values())next=Math.min(next,j.at);
  if(next!==Infinity)this.timer=this.base.setTimeout(()=>this.wake(),Math.min(60000,Math.max(0,next-this.now())));
 }
 wake(){
  if(this.stopped)return;
  this.draining=true;
  const now=this.now();
  const ready=[...this.jobs].filter(([,j])=>j.at<=now).sort((a,b)=>b[1].priority-a[1].priority||a[1].at-b[1].at);
  try{
   for(const [id,j] of ready){
    if(!this.jobs.delete(id))continue;
    try{Promise.resolve(j.fn()).catch(this.onError);}catch(e){this.onError(e);}
   }
  }finally{this.draining=false;this.arm();}
 }
 stop(){this.stopped=true;this.jobs.clear();if(this.timer!=null)this.base.clearTimeout(this.timer);}
}
module.exports={TaskClock};
