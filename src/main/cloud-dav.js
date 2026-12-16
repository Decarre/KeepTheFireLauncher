'use strict';
const https=require('https'),crypto=require('crypto');
const limit=1024*1024;
function endpoint(url){
 const u=new URL(url);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('请填写不含账号和参数的 HTTPS WebDAV 目录');
 if(!u.pathname.endsWith('/'))u.pathname+='/';
 return u.href;
}
function request(config,file,method,body,condition){
 return new Promise((resolve,reject)=>{
  const headers={Authorization:'Basic '+Buffer.from(config.user+':'+config.password).toString('base64')};
  if(method==='PROPFIND')headers.Depth='0';
  if(body){
   if(Buffer.byteLength(body)>limit)throw Error('配置超过 1 MB');
   headers['Content-Type']='application/octet-stream';
   headers['Content-Length']=Buffer.byteLength(body);
   if(condition)headers['If-Match']=condition;
   else headers['If-None-Match']='*';
  }
  const req=https.request(new URL(file,endpoint(config.url)),{method,headers},res=>{
   let size=0;const chunks=[];
   res.on('data',chunk=>{size+=chunk.length;if(size>limit)res.destroy(Error('文件过大'));else chunks.push(chunk);});
   res.on('error',()=>reject(Error('读取同步文件失败')));
   res.on('end',()=>{
    const code=res.statusCode;
    if(code===404&&['GET','PROPFIND'].includes(method))return resolve(null);
    if(method==='PROPFIND'&&code===207)return resolve(true);
    if(method==='MKCOL'&&code===405)return resolve(null);
    if(code===404||code===409){
     const stage={GET:'读取配置',PROPFIND:'检查目录',MKCOL:'创建目录',PUT:'上传配置'}[method]||'访问云盘';
     return reject(Error(stage+'失败（HTTP '+code+'），请检查云盘目录和访问权限'));
    }
    if(method==='MKCOL'&&code===403)return reject(Error('无法自动建目录，请在坚果云新建 KeepTheFire 文件夹后点立即同步'));
    if(![200,201,204].includes(code))return reject(Error(code===412?'远端刚被修改，下一轮重新比较':code===401||code===403?'请检查云盘账号和应用密码':'WebDAV 请求失败 HTTP '+code));
    resolve({text:Buffer.concat(chunks).toString('utf8'),etag:res.headers.etag});
   });
  });
  const timer=setTimeout(()=>req.destroy(),20000);
  req.on('close',()=>clearTimeout(timer));
  req.on('error',()=>reject(Error('无法连接 WebDAV，请检查网络和地址')));
  req.end(body);
 });
}
function nutRoot(config){
 return endpoint(config.url)==='https://dav.jianguoyun.com/dav/';
}
async function ensureFolder(config,send=request){
 const folder=nutRoot(config)?'KeepTheFire/':'';
 if(await send(config,folder,'PROPFIND'))return;
 if(!folder)throw Error('云盘目录不存在（HTTP 404），请检查目录地址');
 if(!await send(config,folder,'MKCOL')&&!await send(config,folder,'PROPFIND'))
  throw Error('请在坚果云新建 KeepTheFire 文件夹后点立即同步');
}
function codec(secret,role){
 const key=crypto.scryptSync(secret,'KeepTheFire/sync/v1/'+role,32);
 const id=crypto.createHash('sha256').update('KeepTheFire/role/'+role).digest('hex');
 const file='KeepTheFire-'+id+'.json';
 return {file,encode(value){
  const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);
  const payload=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);
  return JSON.stringify({schema:1,data:Buffer.concat([iv,c.getAuthTag(),payload]).toString('base64')});
 },decode(text){
  let box;try{box=JSON.parse(text);}catch{throw Error('云端文件异常，未覆盖');}
  if(box?.schema!==1)throw Error('云端格式不兼容，请更新续火');
  try{
   const b=Buffer.from(box.data,'base64'),d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
   d.setAuthTag(b.subarray(12,28));
   return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8'));
  }catch{throw Error(role==='pairing'?'配对口令不正确或文件损坏':'应用密码不匹配或云端文件损坏，未覆盖。旧版自设口令用户请从原设备导入配对文件');}
 }};
}
module.exports={endpoint,request,codec,nutRoot,ensureFolder};
