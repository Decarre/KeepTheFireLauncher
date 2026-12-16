'use strict';
const fs=require('fs');
const {createHash,randomBytes}=require('crypto');
const {atomicWrite}=require('./settings');
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const {day}=require('../shared/core/calendar');
class TaskLedger {
 constructor(file){
  this.file=file;
  this.data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{runs:{},templates:[]};
  if(!this.data?.runs||typeof this.data.runs!=='object'||Array.isArray(this.data.runs)||!Array.isArray(this.data.templates))
   throw Error('任务记录格式异常，请检查 task-ledger.json');
 }
 commit(data){atomicWrite(this.file,JSON.stringify(data));this.data=data;}
 read(role,id,items,now){
  const r=this.data.runs[digest([role,id])];
  if(r?.day!==day(now)||r.plan!==digest(items))return {};
  return {...r.results};
 }
 save(role,id,items,results,now){
  const runs=Object.fromEntries(Object.entries(this.data.runs).filter(([,r])=>r.day>=day(now)));
  runs[digest([role,id])]={day:day(now),plan:digest(items),results:{...results}};
  this.commit({...this.data,runs});
 }
 templates(){return this.data.templates.map(({id,name})=>({id,name}));}
 store(name,items,trustAfter){
  if(!items.length)throw Error('请先添加任务');
  if(this.data.templates.length>=50)throw Error('最多保存 50 个模板');
  const template={id:randomBytes(12).toString('hex'),name,items:JSON.parse(JSON.stringify(items)),trustAfter};
  this.commit({...this.data,templates:[...this.data.templates,template]});
 }
 remove(id){this.commit({...this.data,templates:this.data.templates.filter(t=>t.id!==id)});}
}
module.exports={TaskLedger,day};
