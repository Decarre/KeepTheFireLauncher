'use strict';
const {schedule,due,foxDue,watch}=require('./beast-schedule');
const fs=require('fs');
const {TimedCoordinator,TimedHistory}=require('./timed-coordinator');
const {randomBytes}=require('crypto');
const {atomicWrite}=require('./settings');
const {activityWindow}=require('./fairy-activity');
const {Gvg,windowAt}=require('./gvg');
const beijingDate=now=>new Date(now+28800000).toISOString().slice(0,10);
function validate(value){
 const result={};
 for(const key of ['battlefield','arena']){
  if(typeof value?.[key]!=='boolean')throw Error('仙界开关无效');
  result[key]=value[key];
 }
 for(const key of ['autoWar','autoCross']){
  if(value[key]!==undefined && typeof value[key]!=='boolean')throw Error('忍战开关无效');
  result[key]=value[key]===true;
 }
 if(value.autoFox!==undefined && typeof value.autoFox!=='boolean')throw Error('九尾开关无效');
 if(value.visual!==undefined&&typeof value.visual!=='boolean')throw Error('画面识别选项无效');
 if(value.visual)result.visual=true;
 return {...result,autoFox:value.autoFox===true,...schedule(value)};
}
class Activities{
 constructor(file,legacy,clock){
  this.clock=clock;
  this.history=new TimedHistory(file&&file+'.history.json');
  this.file=file;this.legacy=legacy;this.roles=null;this.bindings=new Map();this.results=new Map();this.gvgHistory=new Map();
 }
 read(key){
  if(!this.roles){
   const data=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{};
   if(!data||typeof data!=='object'||Array.isArray(data))throw Error('活动设置损坏');
   this.roles=data;
  }
  const enabled=!!this.legacy();
  return validate(this.roles[key]??{battlefield:enabled,arena:enabled});
 }
 bind(controller,key,capture,notify,bossBusy,occupied){
  this.release(controller);
  const binding={key,capture,notify,clock:this.clock?.scope(2)};
  const coordinator=binding.coordinator=new TimedCoordinator(controller,binding,occupied);
  binding.record=(source,message)=>this.history.add(key,source,message);
  coordinator.peers=this.bindings;
  coordinator.externalBusy=bossBusy;
  binding.bossBusy=()=>coordinator.blocked('gvg');
  if(controller.dailyQueue)controller.dailyQueue.timed=coordinator;
  controller.fairyActivity.blocked=()=>coordinator.blocked('fairy');
  controller.fairyActivity.report=(msg,entered)=>{
   binding.record('仙界',msg);
   if(entered)coordinator.entered();
  };
  controller.fairyActivity.completed=this.results.get(key)||new Set();
  this.results.set(key,controller.fairyActivity.completed);
  this.bindings.set(controller,binding);
  try{this.apply(controller,binding,this.read(key));}
  catch{controller.fairyActivityEnabled=()=>false;controller.fairyActivity.stop();}
 }
 release(controller){
  const binding=this.bindings.get(controller);
  if(controller.dailyQueue)controller.dailyQueue.timed=null;
  controller.fairyActivity.blocked=null;
  controller.fairyActivity.report=null;
  binding?.gvg?.stop();
  binding?.notify?.(null);
  if(binding?.clock)binding.clock.dispose();else clearTimeout(binding?.captureTimer);
  this.bindings.delete(controller);
  controller.fairyActivityEnabled=()=>false;
  controller.fairyActivity.stop();
 }
 refreshDefaults(){
  for(const [controller,binding] of this.bindings){
   if(this.roles && !Object.prototype.hasOwnProperty.call(this.roles,binding.key))
    this.apply(controller,binding,this.read(binding.key));
  }
 }
 apply(controller,binding,value){
  binding.token=randomBytes(16).toString('hex');
  const previous=binding.value;
  binding.value=value;
  const mode=value.autoWar?(value.autoCross?'both':'war'):value.autoCross?'cross':undefined;
  if(mode!==binding.gvg?.mode){
   binding.gvg?.stop();
   if(mode&&!this.gvgHistory.has(binding.key))this.gvgHistory.set(binding.key,new Map());
   binding.gvg=mode?new Gvg(controller,mode,binding.clock,this.gvgHistory.get(binding.key),binding.notify,binding.bossBusy):null;
  }
  if(binding.coordinator)binding.coordinator.until=0;
  if(binding.gvg)binding.gvg.report=(message,entered)=>{
   binding.record('忍战',message);
   if(entered)binding.coordinator.entered();
  };
  binding.captureStatus='';binding.foxStatus='';
  watch(binding,()=>this.bindings.get(controller)===binding);
  if(!previous||previous.battlefield!==value.battlefield||previous.arena!==value.arena){
   const current=activityWindow(Date.now());
   const keep=current.active && previous?.[current.kind] && value[current.kind] && controller.fairyActivity.active;
   if(!keep)controller.fairyActivity.stop();
   controller.fairyActivity.allowed=kind=>value[kind];
   controller.fairyActivityEnabled=()=>value.battlefield||value.arena;
   controller.updateFairyActivity();
  }
 }
 busy(controller,now){
  const fairy=controller.fairyActivity;
  const window=activityWindow(now);
  // An armed timer can be waiting for next week. Only reserve this event's live window.
  if(fairy.active && window.active && fairy.allowed(window.kind) && !fairy.completed.has(window.key))return true;
  const quiz=controller.meowQuiz.state();
  return quiz.active || quiz.starting || quiz.stopping ||
   Object.values(controller.dailyQueue.services).some(task=>task.active||task.stopCount);
 }
 canFox(binding,now){
  return foxDue(binding.value,now)&&this.roles?.[binding.key]?.foxDate!==beijingDate(now);
 }
 reserveDate(binding,field,now){
  const key=binding.key,previous=this.roles[key]?.[field];
  const reservation={...this.roles[key],...binding.value,[field]:beijingDate(now)};
  const next={...this.roles,[key]:reservation};
  atomicWrite(this.file,JSON.stringify(next));this.roles=next;
  return ()=>{
   if(this.roles[key]!==reservation)return;
   const restored={...this.roles,[key]:{...reservation,[field]:previous}};
   atomicWrite(this.file,JSON.stringify(restored));this.roles=restored;
  };
 }
 reserveFox(binding,scheduled){
  const now=Date.now();
  if(scheduled&&!this.canFox(binding,now))throw Error('九尾已启动或不在活动时间');
  return this.reserveDate(binding,'foxDate',now);
 }
 canCapture(binding,now){
  return due(binding.value,now)&&this.roles?.[binding.key]?.captureDate!==beijingDate(now);
 }
 // Reserve before entry. A restart, cancellation or ambiguous settlement must
 // never restart a sequence that may already have consumed an attempt.
 reserveCapture(binding,scheduled){
  const now=Date.now();
  if(scheduled&&!this.canCapture(binding,now))throw Error('已过预约时间或今天已启动抓捕');
  return this.reserveDate(binding,'captureDate',now);
 }
 state(controller,payload){
  const binding=this.bindings.get(controller);
  if(!binding||!controller.hasAuthenticatedPlayer())throw Error('请先进入游戏角色');
  const {key}=binding;
  let value=this.read(key);
  if(payload!==undefined && payload!==null){
   if(payload.token!==binding.token)throw Error('角色或设置已变化，请重新打开活动页');
   value=validate(payload.value);
   const next={...this.roles,[key]:{...value,foxDate:this.roles[key]?.foxDate,captureDate:this.roles[key]?.captureDate}};
   atomicWrite(this.file,JSON.stringify(next));this.roles=next;
   for(const [c,b] of this.bindings)if(b.key===key)this.apply(c,b,value);
   this.onEdit?.();
  }
  const now=Date.now(),windows={war:windowAt(now)};
  for(const kind of ['arena','battlefield']){
   const w=activityWindow(now,kind);
   windows[kind]={start:w.start,end:w.end,finished:controller.fairyActivity.completed.has(w.key)};
  }
  const reserved=this.roles[key]?.captureDate===beijingDate(now);
  const foxReserved=this.roles[key]?.foxDate===beijingDate(now);
  const captureStatus=reserved?(binding.captureResult||'今日已启动，不再自动重试'):binding.captureStatus;
  const foxStatus=foxReserved?(binding.foxResult||'今日已启动，不再自动重试'):binding.foxStatus;
  return {history:this.history.list(key),historyError:this.history.error,token:binding.token,value,windows,captureStatus,reserved,foxReserved,foxStatus,fairyActive:controller.fairyActivity.active,gvg:binding.gvg?.message||'自动进场未开启'};
 }
}
module.exports={Activities,validate};
