'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Vault}=require('./vault'),{atomicWrite}=require('./settings');
const groups={
 preferences:['settings.json'],roles:['accounts.enc','accounts.enc.key'],
 tasks:['daily-plans.json','timed-activities.json','task-ledger.json'],
 pins:['ninja-pins.json'],shop:['shop-plans.json','merchant-potions.json'],
 scripts:['operations.json'],quiz:['meow-quiz-learned.json']
};
class LocalBackups{
 constructor(root,protect){
  this.root=root;this.dir=path.join(root,'local-backups');
  fs.mkdirSync(this.dir,{recursive:true});
  this.protect=protect;
 }
 vault(name){
  if(!/^(?:pending|\d{13}-[a-f0-9]{8})$/.test(name))throw Error('备份无效');
  return new Vault(path.join(this.dir,name+'.enc'),this.protect);
 }
 list(){return fs.readdirSync(this.dir).filter(f=>/^\d{13}-[a-f0-9]{8}\.enc$/.test(f)).sort().reverse().map(f=>f.slice(0,-4));}
 create(){
  const data={};
  for(const files of Object.values(groups)){
   for(const f of files){
    const file=path.join(this.root,f);
    if(fs.existsSync(file))data[f]=fs.readFileSync(file,'utf8');
   }
  }
  if(!Object.keys(data).length)return;
  const id=Date.now()+'-'+crypto.randomBytes(4).toString('hex');
  this.vault(id).write({schema:1,data});
  for(const old of this.list().slice(10)){
   const vault=this.vault(old);fs.unlinkSync(vault.file);
   if(fs.existsSync(vault.keyFile))fs.unlinkSync(vault.keyFile);
  }
  return id;
 }
 stage(id,selection){
  if(!this.list().includes(id)||!Array.isArray(selection))throw Error('请选择本机备份');
  const saved=this.vault(id).read(),data={};
  if(saved.schema!==1)throw Error('不支持的备份格式');
  for(const [group,files] of Object.entries(groups)){
   if(!selection.includes(group))continue;
   if(group==='roles'&&!files.every(f=>saved.data[f]))throw Error('该备份缺少完整的账号库');
   for(const f of files)if(saved.data[f])data[f]=saved.data[f];
  }
  if(!Object.keys(data).length)throw Error('备份中没有所选内容');
  this.create();
  this.vault('pending').write({schema:1,data});
 }
 startup(version){
  const pending=this.vault('pending');
  if(fs.existsSync(pending.file)){
   const saved=pending.read();
   if(saved.schema!==1)throw Error('恢复文件无效');
   const entries=Object.entries(saved.data);
   for(const [f,s] of entries){
    if(!Object.values(groups).flat().includes(f)||typeof s!=='string')throw Error('备份内容无效');
    if(f!=='accounts.enc.key')JSON.parse(s);
   }
   // Retain pending until the whole set is written. Replaying interrupted writes is idempotent.
   for(const [f,s] of entries)atomicWrite(path.join(this.root,f),s);
   fs.unlinkSync(pending.file);
  }
  const marker=path.join(this.dir,'version');
  if(!fs.existsSync(marker)||fs.readFileSync(marker,'utf8')!==version){
   this.create();atomicWrite(marker,version);
  }
 }
}
module.exports={LocalBackups};
