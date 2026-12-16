'use strict';
const {day}=require('./task-ledger');
const catalog=require('../shared/daily-tasks');
const {randomBytes}=require('crypto');
const {outcome}=require('./task-result');
const KEYS={'sealed-ninja':'sealedNinja','team-dungeon':'teamDungeon',abundance:'abundance','ninja-quiz':'ninjaQuiz',survival:'survival','ranked-battle':'rankedBattle',befall:'befall',wanted:'wanted','weekend-pursuit':'weekendPursuit',escort:'escort','arena-ranked':'arena','arena-casual':'arena','arena-first-win':'arena','double-arena':'arena'};
function normalizeItems(items){
 if(!Array.isArray(items) || items.length>catalog.tasks.length)throw Error('无效的任务队列');
 const seen=new Set();
 return items.map(item=>{
  if(item?.type==='arena')item={...item,type:item.options?.mode==='ranked'?'arena-ranked':'arena-casual',options:{}};
  if(!item || !KEYS[item.type] || seen.has(item.type) || typeof item.enabled!=='boolean')throw Error('队列任务无效或重复');
  seen.add(item.type);return {type:item.type,enabled:item.enabled,options:catalog.normalize(item.type,item.options)};
 });
}
class DailyQueue {
 constructor(services,clock={now:Date.now,setTimeout,clearTimeout}){
  this.services=services;this.clock=clock;this.items=[];this.activity=[];this.results={};this.active=false;
  this.stopping=false;this.summary='未运行';this.revision=0;this.epoch=0;this.serial=0;this.current=null;
  this.trustAfter=false;
 }
 restore(){
  if(!this.ledger||!this.profile||this.active||this.stopping)return;
  const {key}=this.profile;
  const now=this.clock.now();
  this.results=this.ledger.read(key,this.profileData.activeId,this.items,now);
  this.resultDay=day(now);
  for(const type of Object.keys(this.results))if(this.results[type]==='running')this.results[type]='interrupted';
 }
 checkpoint(){
  if(!this.ledger||!this.profile)return true;
  try{
   this.ledger.save(this.profile.key,this.profileData.activeId,this.items,this.results,this.startedAt);
   return true;
  }catch{
   this.active=false;this.summary='无法保存进度，队列已停止，请检查磁盘及游戏记录';
   this.add(this.summary,'error');return false;
  }
 }
 state(){
  this.syncProfile();
  if(this.ledger&&this.profile&&day(this.clock.now())!==this.resultDay&&!this.active&&!this.stopping){
   this.restore();this.summary='未运行';this.revision++;
  }
  const configurations=this.profileData?.configurations.map(({id,name})=>({id,name})) || [];
  return JSON.parse(JSON.stringify({templates:this.ledger?.templates()||[],configurations,configurationId:this.profileData?.activeId || null,items:this.items,trustAfter:this.trustAfter,activity:this.activity,results:this.results,active:this.active,stopping:this.stopping,summary:this.summary,current:this.current?.type || null,revision:this.revision}));
 }
 add(message,kind='info',type=null){
  const last=this.activity[this.activity.length-1];
  if(last?.message===message && last.type===type){if(last.kind!==kind){last.kind=kind;this.revision++;}return;}
  this.activity.push({id:++this.serial,time:this.clock.now(),message,kind,type});if(this.activity.length>200)this.activity.shift();this.revision++;
 }
 record(type,message){if(this.active && this.current?.type===type)this.add(message,'info',type);}
 async bindProfile(store,key){
  if(this.profile?.key===key)return;
  if(this.active)await this.stop('角色已切换，任务队列已停止');
  if(this.stopping)throw Error('任务正在停止，请稍后重试');
  const data=store.readProfile(key);
  this.loadProfile(data,false);
  this.profile={store,key};this.activity=[];this.summary='未运行';this.restore();
  if(Object.values(this.results).includes('interrupted'))this.summary='上次运行中断，请核对游戏结果后再继续';
 }
 loadProfile(data,restore=true){
  const selected=data.configurations.find(config=>config.id===data.activeId);
  const items=normalizeItems(selected.items);
  if(data.activeId!==this.profileData?.activeId)this.summary='未运行';
  this.profileData=data;
  this.setPlan(items,selected.options?.trustAfter===true);
  if(restore)this.restore();
 }
 syncProfile(){
  if(!this.profile || this.active || this.stopping)return;
  const data=this.profile.store.readProfile(this.profile.key);
  if(data!==this.profileData)this.loadProfile(data);
 }
 checkSelection(expectedId){
  this.syncProfile();
  if(expectedId!==undefined && expectedId!==this.profileData?.activeId)throw Error('当前配置已切换，请重试');
 }
 setPlan(items,trustAfter){
  this.trustAfter=trustAfter;
  this.items=items;this.results={};this.current=null;this.revision++;
 }
 save(items,trustAfter=this.trustAfter,expectedId){
  if(typeof trustAfter!=='boolean')throw Error('无效的完成后托管设置');
  if(this.active || this.stopping)throw Error('请先停止队列再修改任务');
  this.checkSelection(expectedId);
  const next=normalizeItems(items);
  if(this.profile){
   const {activeId,configurations}=this.profileData;
   const data={activeId,configurations:configurations.map(config=>config.id===activeId?{...config,items:next,options:{...config.options,trustAfter}}:config)};
   this.profile.store.writeProfile(this.profile.key,data);
   this.profileData=data;
  }
  this.setPlan(next,trustAfter);this.restore();
  return this.state();
 }
 configure(action,{id,name,expectedId}={}){
  if(!this.profile)throw Error('请先进入角色');
  if(this.active || this.stopping)throw Error('请先停止队列再管理配置');
  this.checkSelection(expectedId);
  let {activeId,configurations}=this.profileData;
  if(action==='template'){
   const selected=configurations.find(c=>c.id===activeId);
   this.ledger.store(selected.name,this.items,this.trustAfter);this.revision++;return this.state();
  }else if(action==='forget'){
   this.ledger.remove(id);this.revision++;return this.state();
  }else if(action==='import'){
   const t=this.ledger.data.templates.find(t=>t.id===id);
   if(!t)throw Error('模板已删除，请重新选择');
   activeId=randomBytes(12).toString('hex');
   configurations=[...configurations,{id:activeId,name:t.name.slice(0,35)+' · 副本',items:normalizeItems(t.items),options:{trustAfter:t.trustAfter===true}}];
  }else if(action==='create'){
   let number=configurations.length+1;
   while(configurations.some(config=>config.name==='配置 '+number))number++;
   activeId=randomBytes(12).toString('hex');
   configurations=[...configurations,{id:activeId,name:'配置 '+number,items:[],options:{}}];
  }else{
   const index=configurations.findIndex(config=>config.id===id);
   if(index<0)throw Error('配置已不存在');
   if(action==='select'){
    if(id===activeId)return this.state();
    activeId=id;
   }else if(action==='rename'){
    if(typeof name!=='string' || !name.trim() || name.trim().length>40)throw Error('配置名称须为 1～40 个字符');
    configurations=configurations.map(config=>config.id===id?{...config,name:name.trim()}:config);
   }else if(action==='delete'){
    if(configurations.length===1)throw Error('请至少保留一套配置');
    configurations=configurations.filter(config=>config.id!==id);
    if(id===activeId)activeId=configurations[Math.min(index,configurations.length-1)].id;
   }else throw Error('不支持的配置操作');
  }
  const data={activeId,configurations};
  if(activeId!==this.profileData.activeId)normalizeItems(configurations.find(config=>config.id===activeId).items);
  this.profile.store.writeProfile(this.profile.key,data);
  if(activeId===this.profileData.activeId){this.profileData=data;this.revision++;}
  else this.loadProfile(data);
  return this.state();
 }
 clearActivity(){this.activity=[];this.revision++;return this.state();}
 start(expectedId,mode='start'){
  if(this.active || this.stopping)throw Error('队列正在运行或停止');
  this.checkSelection(expectedId);
  if(!this.items.some(item=>item.enabled))throw Error('请先添加并勾选至少一个任务');
  if(Object.values(this.services).some(service=>service.active || service.state().stopping))throw Error('请先停止当前标签页正在执行的日常任务');
  this.timed?.assertIdle();
  this.restore();
  if(!['start','retry','resume'].includes(mode))throw Error('队列操作无效');
  const selected=this.items.filter(i=>i.enabled&&(mode==='start'||(mode==='retry'?this.results[i.type]==='error':this.results[i.type]!=='success')));
  if(!selected.length)throw Error('没有符合条件的任务');
  this.startedAt=this.clock.now();this.resultDay=day(this.startedAt);
  this.mode=mode;
  this.runItems=JSON.parse(JSON.stringify(selected));this.index=-1;
  if(mode==='start')this.results={};
  this.current=null;
  const configuration=this.profileData?.configurations.find(config=>config.id===this.profileData.activeId);
  this.active=true;this.summary='准备开始';const epoch=++this.epoch;
  if(mode!=='start')this.add(mode==='retry'?'仅重试失败任务':'继续未完成任务，跳过今日成功项','running');
  else this.add(configuration?'开始运行任务队列（'+configuration.name+'）':'开始运行任务队列','running');
  this.schedule(()=>this.next(epoch),0);return this.state();
 }
 schedule(fn,delay=1000){if(this.active)this.timer=this.clock.setTimeout(()=>{this.timer=null;fn();},delay);}
 async next(epoch){
  if(!this.active || epoch!==this.epoch)return;
  if(day(this.clock.now())!==this.resultDay){
   this.active=false;this.summary='已跨北京时间零点，请核对新一天任务';this.add(this.summary,'stopped');return;
  }
  if((this.index+1<this.runItems.length||(this.trustAfter&&this.mode!=='retry'))&&this.timed?.hold()){
   this.current=null;
   if(!this.yielding){
    this.yielding=true;this.summary='等待限时活动检查结束';this.add(this.summary);
   }
   this.schedule(()=>this.next(epoch));return;
  }
  this.yielding=false;
  this.current=this.runItems[++this.index];
  if(!this.current){
   if(this.trustAfter&&this.mode!=='retry'){
    this.summary='正在进入游戏托管';this.add(this.summary,'running');
    try{this.services.trusteeship.outcome=null;await this.services.trusteeship.start();if(!this.active || epoch!==this.epoch)return;this.waitForTrust(epoch);}
    catch(error){if(this.active && epoch===this.epoch){this.active=false;this.summary='任务已结束，进入游戏托管失败';this.add(this.summary+'：'+error.message,'error');}}return;
   }
   this.active=false;this.summary='队列已完成';this.add('所有已勾选任务执行结束','success');return;
  }
  const {type,options}=this.current, task=catalog.get(type), service=this.services[KEYS[type]];
  this.results[type]='running';if(!this.checkpoint()){this.results[type]='interrupted';return;}this.summary='正在运行：'+task.label;this.lastProgress='';this.add('开始：'+task.label,'running',type);
  try {
   service.outcome=null;
   await service.start(options,type);
   if(!this.active || epoch!==this.epoch)return;
   this.observe(epoch);
  }catch(e){if(this.active && epoch===this.epoch){this.results[type]='error';if(!this.checkpoint())return;this.active=false;this.summary=task.label+'启动失败';this.add(this.summary+'：'+e.message,'error',type);}}
 }
 waitForTrust(epoch){
  if(!this.active || epoch!==this.epoch)return;const s=this.services.trusteeship.state();
  if(s.active || s.stopping){this.schedule(()=>this.waitForTrust(epoch));return;}
  this.active=false;const ok=outcome(this.services.trusteeship,s.summary)==='success';this.summary=ok?'队列已完成，已进入游戏托管':'任务已结束，进入游戏托管失败';this.add(s.summary,ok?'success':'error');
 }
 observe(epoch){
  if(!this.active || epoch!==this.epoch || !this.current)return;
  const type=this.current.type, service=this.services[KEYS[type]], state=service.state(), task=catalog.get(type);
  if(state.stopping){this.schedule(()=>this.observe(epoch));return;}
  if(state.active){
   let message=state.summary || '正在执行';
   if(Number.isInteger(state.completed))message+=' · 已完成 '+state.completed+(type==='sealed-ninja'?'/2 场':' 次');
   if(Number.isInteger(state.remaining))message+=' · 剩余 '+state.remaining+' 次';
   if(message!==this.lastProgress){this.lastProgress=message;this.add(task.label+'：'+message,'running',type);}
   this.schedule(()=>this.observe(epoch));return;
  }
  const reason=state.summary || '任务已停止';
  const code=outcome(service,reason),success=code==='success',skipped=code==='skipped';
  this.results[type]=success?'success':skipped?'skipped':'error';this.add(task.label+'：'+reason,this.results[type],type);
  this.current=null;
  if(!this.checkpoint())return;
  if(!success && !skipped){this.active=false;this.summary='队列已中止：'+task.label;this.add('后续任务未执行，请检查后重新运行','error');return;}
  this.schedule(()=>this.next(epoch),0);
 }
 async stop(reason='已停止任务队列'){
  if(!this.active || this.stopping)return this.state();
  this.active=false;this.stopping=true;this.epoch++;this.clock.clearTimeout(this.timer);this.timer=null;
  const yielded=this.yielding;this.yielding=false;
  const current=this.current,enteringTrust=this.summary==='正在进入游戏托管';this.summary='正在停止';this.revision++;
  try{if(current){this.results[current.type]='stopped';this.checkpoint();await this.services[KEYS[current.type]].stop();}else if(!yielded&&enteringTrust&&this.services.trusteeship)await this.services.trusteeship.stop();}
  finally{this.stopping=false;this.summary=reason;this.add(reason,'stopped');}
  return this.state();
 }
}
module.exports={DailyQueue,normalizeItems};
