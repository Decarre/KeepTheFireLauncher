'use strict';
const path=require('path'),fs=require('fs');
const {Vault,protectWindows}=require('./vault');

// One isolated, user-authorized Daoju partition per profile. Do not import
// QQ login frames, game partitions or any external application data.
const origin='https://daoju.qq.com/mall/judou.shtml';
const domains=new Set(['daoju.qq.com','.daoju.qq.com','.qq.com']);
const allowed=c=>domains.has(c.domain) && c.session===true && c.path?.startsWith('/') &&
  typeof c.name==='string' && typeof c.value==='string' && c.value.length>0;
function remember(root,slot,dpapi){
  if(!/^d[a-f0-9]{16}$/.test(slot))throw Error('account');
  const file=path.join(root,'checkin-'+slot+'.enc');
  const vault=new Vault(file,(data,decrypt)=>protectWindows(data,decrypt,dpapi));
  function forget(){
    for(const p of [file,file+'.tmp',file+'.key',file+'.key.tmp']){
      try{fs.unlinkSync(p);}catch(e){if(e.code!=='ENOENT')throw e;}
    }
  }
  async function save(ses){
    const own=(await ses.cookies.get({url:origin,session:true})).filter(allowed);
    if(!own.length){forget();return false;}
    vault.write({slot,items:own});
    return true;
  }
  async function restore(ses){
    if(!fs.existsSync(file))return false;
    const saved=vault.read();
    if(saved.slot!==slot || !Array.isArray(saved.items) || !saved.items.every(allowed))throw Error('storage');
    const live=await ses.cookies.get({url:origin});
    for(const c of saved.items){
      if(live.some(l=>l.name===c.name && l.domain===c.domain && l.path===c.path))continue;
      const item={url:origin,name:c.name,value:c.value,path:c.path,secure:true,httpOnly:!!c.httpOnly};
      if(!c.hostOnly)item.domain=c.domain;
      if(['no_restriction','lax','strict'].includes(c.sameSite))item.sameSite=c.sameSite;
      await ses.cookies.set(item);
    }
    return true;
  }
  return {save,restore,forget};
}
module.exports={remember};
