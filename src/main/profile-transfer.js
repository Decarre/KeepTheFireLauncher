'use strict';
const {normalizeItems}=require('./daily-queue');
const {validate}=require('./timed-activities');
const {atomicWrite}=require('./settings');
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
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
function merge(local,remote,base={},choice){
 const result={};
 for(const k of ['daily','timed']){
  const l=local[k],r=remote[k];
  if(!l&&!r)continue;
  if(!l||!r||hash(l)===hash(r)){result[k]=l||r;continue;}
  if(hash(l)===base[k])result[k]=r;
  else if(hash(r)===base[k])result[k]=l;
  else if(choice)result[k]=choice==='local'?l:r;
  else return null;
 }
 return result;
}
const signatures=data=>Object.fromEntries(Object.entries(data).map(([k,v])=>[k,hash(v)]));
class Profiles {
 constructor(root,plans,activities){
  this.root=path.join(root,'plan-backups');this.plans=plans;this.activities=activities;
 }
 read(key){
  const p=this.plans(),a=this.activities;
  a.read(key);
  return clean({daily:p.plans[key],timed:a.roles[key]});
 }
 idle(key){
  for(const [c,b] of this.activities.bindings){
   if(b.key===key&&(b.coordinator.dailyBusy()||c.dailyQueue?.active||b.coordinator.standaloneBusy()||b.coordinator.hold()))return false;
  }
  return true;
 }
 directory(key){return path.join(this.root,hash(key));}
 list(key){
  const dir=this.directory(key);
  return fs.existsSync(dir)?fs.readdirSync(dir).filter(n=>/^\d{13}-[a-f0-9]{8}\.json$/.test(n)).sort().reverse():[];
 }
 backup(key){
  const data=this.read(key);
  if(!Object.keys(data).length)return;
  const dir=this.directory(key);fs.mkdirSync(dir,{recursive:true});
  atomicWrite(path.join(dir,Date.now()+'-'+crypto.randomBytes(4).toString('hex')+'.json'),JSON.stringify({schema:1,data}));
  for(const n of this.list(key).slice(20))fs.unlinkSync(path.join(dir,n));
 }
 restore(key,name){
  if(!this.list(key).includes(name))throw Error('备份已失效');
  const snapshot=JSON.parse(fs.readFileSync(path.join(this.directory(key),name),'utf8'));
  if(snapshot.schema!==1)throw Error('备份格式不支持');
  this.apply(key,{...this.read(key),...clean(snapshot.data)});
 }
 apply(key,value){
  const data=clean(value),old=this.read(key);
  if(hash(old)===hash(data))return;
  if(!this.idle(key))throw Error('角色任务进行中，稍后再同步');
  this.backup(key);
  const a=this.activities,p=this.plans();
  if(data.daily&&hash(data.daily)!==hash(old.daily||null))p.writeProfile(key,data.daily);
  if(data.timed&&hash(data.timed)!==hash(old.timed||null)){
   const previous=a.roles[key]||{};
   const next={...a.roles,[key]:{...data.timed,foxDate:previous.foxDate,captureDate:previous.captureDate}};
   atomicWrite(a.file,JSON.stringify(next));a.roles=next;
   for(const [c,b] of a.bindings)if(b.key===key)a.apply(c,b,data.timed);
  }
 }
}
module.exports={Profiles,clean,merge,hash,signatures};
