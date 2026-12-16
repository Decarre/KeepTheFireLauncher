'use strict';
const crypto=require('crypto'),dav=require('./cloud-dav');
const {hash,clean,merge,signatures}=require('./profile-transfer');
function appKey(password){
 return crypto.createHmac('sha256',password).update('KeepTheFire/WebDAV/sync-key/v1').digest('hex');
}
function credentials(input){
 const {user,password}=input;
 if(typeof user!=='string'||!user.trim()||user.includes(':')||typeof password!=='string'||!password.trim())throw Error('请填写云盘账号和应用密码');
 const secret=input.secret??appKey(password);
 if(typeof secret!=='string'||secret.length<12)throw Error('同步密钥无效，请重新连接');
 return {url:dav.endpoint(input.url),user:user.trim(),password,secret};
}
function pairing(config,code){
 return dav.codec(code,'pairing').encode(credentials(config));
}
function unpack(text,code){
 return credentials(dav.codec(code,'pairing').decode(text));
}
class PlanSync{
 constructor({profiles,vault,roles,request=dav.request}){
  Object.assign(this,{profiles,vault,roles,request});
  this.status=new Map();this.conflicts=new Map();
  const data=vault.read();
  if(data.config){
   this.config=credentials(data.config);this.enabled=data.enabled===true;
   this.base=data.base||{};
  }
 }
 save(){this.vault.write({config:this.config,enabled:this.enabled,base:this.base});}
 connection(input){
  const old=this.config;
  if(input.password||!old)return credentials(input);
  if(dav.endpoint(input.url)!==old.url||input.user?.trim()!==old.user)throw Error('更换目录或账号时，请重新输入应用密码');
  return {...old};
 }
 async connect(input){
  if(this.busy)throw Error('正在同步，请稍后操作');
  const next=this.connection(input);
  this.busy=true;
  try{await dav.ensureFolder(next,this.request);}
  finally{this.busy=false;if(this.again){this.again=false;this.schedule(12000);}}
  if(this.closed)return false;
  this.configure(input.password?input:next);
  await this.run();
  return !this.failure;
 }
 configure(config){
  if(this.busy)throw Error('正在同步，请稍后操作');
  const next=credentials(config);
  if(!this.config||this.config.url!==next.url||this.config.user!==next.user)this.base={};
  // Retain an existing custom key when reconnecting a legacy account.
  else if(config.secret==null&&this.config.secret!==appKey(this.config.password))next.secret=this.config.secret;
  this.config=next;this.enabled=true;this.save();this.status.clear();this.conflicts.clear();
 }
 stop(){clearTimeout(this.timer);this.closed=true;}
 schedule(delay=300000){
  clearTimeout(this.timer);
  if(this.enabled&&!this.closed)this.timer=setTimeout(()=>this.run(),delay);
 }
 async run(key,choice){
  if(!this.enabled||this.closed)return;
  if(this.busy){this.again=true;return;}
  this.busy=true;this.failure=null;
  try{
   for(const role of this.roles()){
    if(key&&key!==role)continue;
    if(this.closed)break;
    try{await this.one(role,choice);}
    catch(e){this.failure=e.message||'同步失败，将自动重试';this.status.set(role,this.failure);}
   }
  }finally{this.busy=false;this.schedule(this.again?12000:300000);this.again=false;}
 }
 async one(role,choice){
  const config=this.config,codec=dav.codec(config.secret,role);
  let file=codec.file;
  let r=await this.request(config,file,'GET');
  // Continue using existing root files, including on older paired devices.
  if(!r&&dav.nutRoot(config)){
   // Nutstore returns 409, not 404, for a GET below a missing folder.
   await dav.ensureFolder(config,this.request);
   file='KeepTheFire/'+file;
   r=await this.request(config,file,'GET');
  }
  if(this.closed)return;
  const local=this.profiles.read(role);
  const remote=r?clean(codec.decode(r.text)):{};
  const id=hash(role),base=this.base[id]||{};
  if(!r&&Object.keys(base).length)throw Error('云端配置已移除，暂停同步以防误覆盖');
  const version=hash([local,remote]);
  if(choice&&version!==this.conflicts.get(role))throw Error('配置已变化，请重新同步后确认');
  const result=merge(local,remote,base,choice);
  if(!result){
   this.conflicts.set(role,version);
   this.status.set(role,'两台设备的配置不同，请选择保留哪一份');return;
  }
  this.conflicts.delete(role);
  if(!Object.keys(result).length){this.status.set(role,'等待首次保存任务配置');return;}
  if(hash(local)!==hash(result))this.profiles.apply(role,result);
  if(hash(remote)!==hash(result)){
   if(r&&!r.etag)throw Error('云盘不支持 ETag，已停止覆盖');
   if(this.closed)return;
   await this.request(config,file,'PUT',codec.encode(result),r?.etag);
  }
  const next=signatures(result);
  if(hash(base)!==hash(next)){this.base[id]=next;this.save();}
  this.status.set(role,'同步成功 · '+new Date().toLocaleString('zh-CN'));
 }
}
module.exports={PlanSync,pairing,unpack};
