'use strict';
const fs=require('fs');
const {createHash}=require('crypto');
const {atomicWrite}=require('./settings');
const {activityWindow}=require('./fairy-activity');

// Only yield between daily tasks. Never cancel an in-flight game operation.
class TimedCoordinator {
 constructor(controller,binding,occupied,now=Date.now){
  this.controller=controller;
  this.binding=binding;
  this.occupied=occupied;
  this.now=now;
  this.until=0;
 }
 peerBusy(){
  if(!this.peers)return false;
  for(const peer of this.peers.values()){
   if(peer===this.binding||peer.key!==this.binding.key)continue;
   const other=peer.coordinator,q=other?.controller.dailyQueue;
   if(q?.active||q?.stopping||other?.standaloneBusy?.()||other?.occupied?.()||peer.gvg?.attempt||peer.gvg?.request||
      other?.controller.fairyActivity?.request)return true;
  }
  return false;
 }
 standaloneBusy(){
  const c=this.controller;
  const quiz=c.meowQuiz?.state?.();
  return !!(quiz?.starting||quiz?.active||quiz?.stopping||
   Object.values(c.dailyQueue?.services||{}).some(s=>s.active||s.stopCount));
 }
 assertManual(){
  this.assertIdle();
  if(this.hold())throw Error('正在检查或执行限时活动，请稍后再试');
 }
 assertIdle(){
  if(this.peerBusy())throw Error('同一角色正在其他标签执行任务，请稍后再试');
 }
 blocked(kind){
  if(this.peerBusy()||this.externalBusy?.())return true;
  if(!this.dailyBusy()&&this.standaloneBusy())return true;
  const g=this.binding.gvg;
  if(kind==='fairy')return this.dailyBusy()||!!g?.attempt;
  if(kind==='gvg')return (this.fairyDue()&&!g?.attempt)||this.request(6000);
  return this.dailyBusy()||this.fairyDue()||!!(g?.attempt||g?.request);
 }
 dailyBusy(){
  const q=this.controller.dailyQueue;
  return !!(q?.stopping || (q?.active&&!q.yielding));
 }
 request(ms){
  if(!this.dailyBusy())return false;
  this.until=this.now()+ms;
  return true;
 }
 fairyDue(){
  const f=this.controller.fairyActivity,w=activityWindow(this.now());
  return f.active&&w.active&&f.allowed(w.kind)&&!f.completed.has(w.key);
 }
 hold(){
  const g=this.binding.gvg;
  return !!(this.peerBusy()||this.occupied?.()||this.fairyDue()||g?.request||g?.attempt||this.now()<this.until);
 }
 entered(){
  const q=this.controller.dailyQueue;
  if(q?.timed===this&&q.active&&q.yielding)q.stop('限时活动已进场，请结束后手动继续日常').catch(()=>{});
 }
}

class TimedHistory {
 constructor(file){
  this.file=file;
  this.rows={};
  try{
   if(file&&fs.existsSync(file)){
    const rows=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!rows||typeof rows!=='object'||Array.isArray(rows))throw Error();
    this.rows=rows;
   }
  }catch{this.error='记录文件损坏，仅显示本次运行记录';}
 }
 list(key){
  const id=createHash('sha256').update(key).digest('hex');
  this.rows[id]=Array.isArray(this.rows[id])?this.rows[id].filter(r=>Number.isSafeInteger(r?.at)&&r.at>0&&r.at<8640000000000000-28800000&&typeof r.text==='string').slice(0,60):[];
  return this.rows[id];
 }
 add(key,source,message){
  const rows=this.list(key);
  const text=source+' · '+String(message).slice(0,160);
  const at=Date.now();
  if(rows.some(r=>r?.text===text&&at-r.at<300000))return;
  rows.unshift({at,text});
  if(rows.length>60)rows.length=60;
  if(this.file&&!this.error){
   try{atomicWrite(this.file,JSON.stringify(this.rows));}
   catch{this.error='记录保存失败，仅显示本次运行记录';}
  }
 }
}
module.exports={TimedCoordinator,TimedHistory};
