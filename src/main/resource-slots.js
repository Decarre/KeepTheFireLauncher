'use strict';
// FIFO admission before fetching the response, so queued tabs hold no JS buffers.
class ResourceSlots {
 constructor(limit,wait=2500,maxPending=32){
  this.free=limit;this.wait=wait;this.maxPending=maxPending;this.queue=[];
 }
 acquire(owner){
  if(this.free>0){this.free--;return Promise.resolve(this.ticket());}
  if(this.queue.length>=this.maxPending)return Promise.resolve(null);
  return new Promise(resolve=>{
   const job={owner,resolve,at:Date.now()};this.queue.push(job);
   job.timer=setTimeout(()=>this.drop(job),this.wait);
  });
 }
 drop(job){
  const i=this.queue.indexOf(job);
  if(i<0)return;
  this.queue.splice(i,1);clearTimeout(job.timer);job.resolve(null);
 }
 cancel(owner){for(const job of [...this.queue])if(job.owner===owner)this.drop(job);}
 ticket(){
  let done=false;
  return ()=>{
   if(done)return;
   done=true;
   // A waiting tab ages into the first slot even if focus never returns.
   const focused=this.queue.findIndex(j=>j.owner?.foreground?.());
   const next=focused>0&&Date.now()-this.queue[0].at<600?this.queue.splice(focused,1)[0]:this.queue.shift();
   if(!next){this.free++;return;}
   clearTimeout(next.timer);next.resolve(this.ticket());
  };
 }
}
module.exports={ResourceSlots,large:new ResourceSlots(1),movies:new ResourceSlots(2)};
