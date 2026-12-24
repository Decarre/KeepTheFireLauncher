'use strict';
const https=require('https'),crypto=require('crypto'),fs=require('fs'),path=require('path');
const {newerVersion}=require('./update-check');
const repo='Decarre/KeepTheFireLauncher';
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function message(version,bytes){
  return Buffer.from(['KeepTheFireLauncher','trial','win-x64','electron11-v1',version,digest(bytes)].join('\n'));
}
function verify(version,bytes,signature,key){
  if(!crypto.verify('sha256',message(version,bytes),key,signature))throw Error('更新包签名无效，已停止安装');
  return digest(bytes);
}
function select(rows,current){
  if(!Array.isArray(rows))throw Error('发布记录格式异常');
  let best=null;
  for(const row of rows){
    const m=/^trial-v(\d{1,8}\.\d{1,8}\.\d{1,8})$/.exec(row.tag_name);
    if(!m||row.draft||row.prerelease!==true||!newerVersion(m[1],best?.latest||current))continue;
    const assets=new Set((row.assets||[]).map(a=>a.name));
    best={latest:m[1],notes:String(row.body||'').slice(0,6000),ready:assets.has('app.asar')&&assets.has('app.asar.sig')};
  }
  return best;
}
function request(url,limit,job,hops=0){
  return new Promise((resolve,reject)=>{
    const u=new URL(url);
    if(job.cancelled||hops>4||u.protocol!=='https:'||u.port||u.username||u.password||
       !['api.github.com','github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(u.hostname))
      return reject(Error('更新请求已取消或来源不受信任'));
    const req=https.get(u,{headers:{'User-Agent':'KeepTheFireLauncher','Cache-Control':'no-cache'}},res=>{
      res.on('error',reject);
      if([301,302,303,307,308].includes(res.statusCode)&&res.headers.location){
        res.resume();
        return resolve(request(res.headers.location,limit,job,hops+1));
      }
      if(res.statusCode!==200){res.resume();return reject(Error('GitHub 返回 '+res.statusCode));}
      let size=0;const chunks=[];
      res.on('data',chunk=>{
        size+=chunk.length;
        if(size>limit){res.destroy();reject(Error('更新文件超过大小限制'));return;}
        chunks.push(chunk);
      });
      res.on('aborted',()=>reject(Error('下载中断')));
      res.on('end',()=>resolve(Buffer.concat(chunks)));
    });
    job.abort=()=>req.destroy(Error('更新已取消'));
    req.on('error',reject);
    req.setTimeout(15000,()=>req.destroy(Error('连接超时')));
  });
}
async function feed(fetch,current,job){
  const base='https://github.com/'+repo+'/releases';
  const xml=(await fetch(base+'.atom',2097152,job)).toString();
  if(!xml.includes('<feed ')||!xml.includes('</feed>')||!xml.includes(base))throw Error('无法识别发布订阅');
  const rows=[];
  for(const block of xml.split('<entry>').slice(1)){
    const tag=block.match(/<id>tag:github\.com,2008:Repository\/\d+\/(trial-v[\d.]+)<\/id>/)?.[1];
    if(!tag||!block.includes('href="'+base+'/tag/'+tag+'"'))continue;
    const body=(block.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1]||'')
      .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&');
    rows.push({tag_name:tag,prerelease:true,body});
  }
  const result=select(rows,current);
  if(!result)return null;
  const tag='trial-v'+result.latest;
  const page=(await fetch(base+'/tag/'+tag,2097152,job)).toString();
  if(!/>\s*Pre-release\s*<\/span>/i.test(page))throw Error('无法确认测试渠道，请稍后重试');
  const assets=(await fetch(base+'/expanded_assets/'+tag,1048576,job)).toString();
  result.ready=['app.asar','app.asar.sig'].every(n=>assets.includes('href="/'+repo+'/releases/download/'+tag+'/'+n+'"'));
  return result;
}
class Updates {
  constructor(current,fetch=request,stable=false){
    this.stable=stable;
    this.current=current;this.fetch=fetch;this.enabled=false;
  }
  start(){this.enabled=true;}
  stop(){this.enabled=false;this.cancel();this.result=null;this.checked=false;}
  cancel(){if(this.job){this.job.cancelled=true;this.job.abort?.();}}
  async run(task){
    if(!this.enabled)throw Error('请先启用在线更新');
    if(this.job)throw Error('正在处理更新请求');
    const job=this.job={};
    const timeout=setTimeout(()=>this.cancel(),90000);
    try{return await task(job);}finally{clearTimeout(timeout);this.job=null;}
  }
  check(manual=false){
    if(!this.enabled)return Promise.resolve(null);
    if(!manual&&this.checked)return Promise.resolve(this.result);
    return this.run(async job=>{
      this.checked=false;this.result=null;
      let result;
      if(this.stable){
        const data=await this.fetch('https://api.github.com/repos/'+repo+'/releases/latest',2097152,job);
        if(job.cancelled)throw Error('已取消检查');
        const raw=data.toString();
        const latest=newerVersion(require('./update-check').releaseVersion(raw),this.current);
        this.checked=true;
        return this.result=latest?{latest,notes:String(JSON.parse(raw).body||'').slice(0,6000),ready:false,stable:true}:null;
      }
      try{
        const data=await this.fetch('https://api.github.com/repos/'+repo+'/releases?per_page=50',2097152,job);
        result=select(JSON.parse(data.toString()),this.current);
      }catch(e){
        if(job.cancelled||!/^GitHub 返回 (403|429)$/.test(e.message))throw e;
        result=await feed(this.fetch,this.current,job);
      }
      if(job.cancelled)throw Error('已取消检查');
      this.checked=true;
      return this.result=result;
    });
  }
  download(expected){
    return this.run(async job=>{
      if(this.stable)throw Error('正式版请从发布页更新');
      const item=this.result;
      if(!item?.ready||expected!==item.latest||!newerVersion(expected,this.current))throw Error('请重新检查版本和签名文件');
      const url='https://github.com/'+repo+'/releases/download/trial-v'+item.latest+'/app.asar';
      const signature=await this.fetch(url+'.sig',4096,job);
      const bytes=await this.fetch(url,64*1024*1024,job);
      if(job.cancelled)throw Error('下载已取消');
      const hash=verify(item.latest,bytes,signature,fs.readFileSync(path.join(__dirname,'trial-public.pem')));
      return {bytes,hash,signature};
    });
  }
}
module.exports={Updates,verify,select,message,digest,request};
