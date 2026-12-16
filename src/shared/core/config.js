'use strict';
const {KEYS,profileVersion,timed}=require('./features');
const catalog=require('../daily-tasks');
function normalizeItems(items){
 if(!Array.isArray(items) || items.length>catalog.tasks.length)throw Error('无效的任务队列');
 const seen=new Set();
 return items.map(item=>{
  if(item?.type==='arena')item={...item,type:item.options?.mode==='ranked'?'arena-ranked':'arena-casual',options:{}};
  if(!item || typeof item.type!=='string' || !Object.prototype.hasOwnProperty.call(KEYS,item.type) || seen.has(item.type) || typeof item.enabled!=='boolean')throw Error('队列任务无效或重复');
  seen.add(item.type);return {type:item.type,enabled:item.enabled,options:catalog.normalize(item.type,item.options)};
 });
}
function schedule(value){
 const enabled=value.beastCapture===true;
 const mode=value.beastMode===undefined?'auto':value.beastMode;
 const days=value.captureDays===undefined?[]:value.captureDays;
 const time=value.captureTime===undefined?'18:00':value.captureTime;
 if(!['auto','manual'].includes(mode))throw Error('请选择通灵兽检测方式');
 if(!Array.isArray(days)||days.length>2||new Set(days).size!==days.length||
    days.some(d=>!Number.isInteger(d)||d<0||d>6)||(enabled&&mode==='manual'&&!days.length))
  throw Error('请选择每周 1 至 2 个组织预约日');
 if(typeof time!=='string'||!/^(18|19|20|21|22):[0-5]\d$/.test(time))
  throw Error('请填写北京时间 18:00 至 22:59');
 return {beastCapture:enabled,beastMode:mode,captureDays:[...days],captureTime:time};
}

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
function clean(data){
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(k=>!['daily','timed'].includes(k)))throw Error('配置格式不兼容');
 const result={};
 if(data.daily){
  const {activeId,configurations}=data.daily;
  if(!Array.isArray(configurations)||!configurations.length||configurations.length>100)throw Error('日常配置数量无效');
  const ids=new Set();
  result.daily={activeId,configurations:configurations.map(c=>{
   if(typeof c.id!=='string'||!/^[a-z0-9]{1,64}$/.test(c.id)||ids.has(c.id)||typeof c.name!=='string'||!c.name.trim()||c.name.length>40)throw Error('配置名称或标识无效');
   ids.add(c.id);
   return {id:c.id,name:c.name,items:normalizeItems(c.items),options:{trustAfter:c.options?.trustAfter===true}};
  })};
  if(!ids.has(activeId))throw Error('未找到选中的日常配置');
 }
 if(data.timed)result.timed=validate(data.timed);
 return result;
}

// The transport still encrypts the original v1 payload. Never translate a
// future schema by silently discarding unknown settings.
function decodeProfile(version,data){
 if(version!==profileVersion)throw Error('不支持此配置版本，请升级后再导入');
 return clean(data);
}
// A mobile adapter can use a constrained view. Never write this filtered
// execution view over the full profile or silently enable untested features.
function executionView(version,data,verified=[]){
 const view=decodeProfile(version,data);
 const allowed=new Set(verified),blocked=new Set();
 function gate(object,key,id){
  if(object[key]===true&&!allowed.has(id)){
   blocked.add(id);
   object[key]=false;
  }
 }
 for(const plan of view.daily?.configurations||[]){
  for(const item of plan.items)gate(item,'enabled','daily.'+item.type);
  gate(plan.options,'trustAfter','game.trusteeship');
 }
 if(view.timed){
  for(const {setting,id} of timed)gate(view.timed,setting,'timed.'+id);
  if(view.timed.visual)delete view.timed.visual;
 }
 return {view,blocked:[...blocked]};
}
module.exports={normalizeItems,schedule,validate,clean,decodeProfile,executionView};
