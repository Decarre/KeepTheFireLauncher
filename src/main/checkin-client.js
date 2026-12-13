'use strict';
const crypto=require('crypto');
const {TextDecoder}=require('util');
const endpoint='https://comm.ams.game.qq.com/ams/ame/amesvr?ameVersion=0.3&sServiceType=dj&iActivityId=11117&sServiceDepartment=djc&isXhrPost=1';
const rewards=new Map([[322021,3],[322036,7],[322037,10],[322038,15],[322039,20],[322040,25],[881740,31],[324410,1]]);
const nowCN=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const ok=v=>v===0||v==='0';

function decode(bytes){
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch(_){text=new TextDecoder('gb18030').decode(bytes);}
  try{return JSON.parse(text);}catch(_){throw Error('format');}
}
function resultOf(body){
  const flow=body?.flowRet,mod=body?.modRet;
  if(!flow || flow.iRet==null)return {error:'format'};
  // AMS can report a generic activity failure and a separate business error.
  // Only carry short, redacted error details across the IPC boundary.
  const errors=[];
  for(const [source,part] of [['活动',flow],['请求',body],['签到服务',mod]]){
    if(!part)continue;
    const value=[part.iRet,part.ret].find(v=>v!=null&&!ok(v));
    if(value==null)continue;
    const code=/^-?\d{1,8}$/.test(String(value))?String(value):'';
    const message=[part.sMsg,part.msg].map(v=>String(v||'').trim()).find(v=>
      /^[\u4e00-\u9fff，。！、：；~～,.!? 0-9]{1,60}$/.test(v)&&!/\d{5}/.test(v))||'';
    const login=code==='101'||/未登录|重新登录|登录过期|请先登录/.test(message);
    errors.push({source,code,message,login});
  }
  if(errors.length){
    const first=errors[0],details=[];
    const seen=new Set();
    for(const e of errors){
      if(e.message&&!seen.has(e.message)){
        details.push(e===first?e.message:e.source+(e.code&&e.code!==first.code?'（'+e.code+'）':'')+' · '+e.message);
        seen.add(e.message);
      }else if(e!==first&&e.code&&e.code!==first.code&&!e.message){
        details.push(e.source+'（'+e.code+'）');
      }
    }
    return {error:errors.some(e=>e.login)?'login':'rejected',code:first.code,message:details.join(' · ')};
  }
  return {data:mod};
}

// Only the selected launcher's own partition is used. Electron supplies cookies
// to the fixed HTTPS origin. No credentials are passed over renderer IPC.

// Match the PC task centre. Only collect rewards for known completed rules.
// No task URL, purchase, exchange or other prerequisite action is followed.
const taskEndpoint='https://apps.game.qq.com/daoju/igw/main';
const taskRules=new Set(['302124','327091','327097','201266','302128','302139','201422','201679','302127','263400','263404','263403']);
function taskClient(request){
  const available=new Set(),attempted=new Set();
  async function list(){
    available.clear();
    const response=await request(taskEndpoint+'?_service=welink.usertask.swoole&optype=get_usertask_list&appname=pc');
    const groups=response?.data?.list;
    if(!ok(response?.ret)||!groups||!['day','game','growup','limit_time'].some(k=>Array.isArray(groups[k])))throw Error('format');
    const tasks=new Map();
    for(const key of ['day','game','growup','limit_time']){
      if(!Array.isArray(groups[key]))continue;
      for(const item of groups[key]){
        const id=String(item?.iruleId);
        if(!taskRules.has(id)&&!(item?.sTask==='浏览视频'&&/^\d{1,10}$/.test(id)))continue;
        const name=String(item.sTask||'').trim().slice(0,64);
        if(!name||tasks.has(id))throw Error('format');
        const received=String(item.iReceive)==='1';
        const claimable=String(item.iStatus)==='1'&&ok(item.iReceive)&&!attempted.has(id);
        tasks.set(id,{id,name,claimable,state:received?'已领取':claimable?'领取奖励':'未完成'});
      }
    }
    for(const t of tasks.values())if(t.claimable)available.add(t.id);
    return [...tasks.values()];
  }
  async function claim(id){
    if(!available.delete(id)||attempted.has(id))return false;
    attempted.add(id);
    const response=await request(taskEndpoint+'?_service=welink.usertask.swoole&optype=receive_usertask&iruleId='+id);
    return ok(response?.ret);
  }
  return {list,claim};
}

function makeTransport(session,net){
  let pending=null,closed=false;
  async function send(flow,date){
    if(closed)throw Error('closed');
    if(pending)throw Error('busy');
    if(![96938,96939,464218].includes(flow)&&!rewards.has(flow))throw Error('invalid');
    const cookies=await session.cookies.get({url:endpoint,name:'skey'});
    // Match Tencent's AMS web SDK for QQ Connect and standard login sessions.
    let hash=5381;
    for(const c of (cookies[0]?.value||'a1b2c3'))hash=(33*hash+c.charCodeAt(0))|0;
    const form=new URLSearchParams({iActivityId:'11117',iFlowId:String(flow),sServiceType:'dj',
      sServiceDepartment:'djc',g_tk:String(hash&0x7fffffff),sign_version:'1.0'});
    if(flow===96938)form.set('month',date.slice(0,7).replace('-',''));
    else if(flow!==464218)form.set('set_info','newterminals');
    return resultOf(await request(endpoint,form));
  }
  async function request(url,form){
    if(closed||pending)throw Error('closed');
    return new Promise((resolve,reject)=>{
      const req=net.request({url,method:form?'POST':'GET',session,useSessionCookies:true,redirect:'error'});
      const finish=(error,value)=>{
        if(pending!==cancel)return;
        clearTimeout(timer);pending=null;
        if(error){reject(Error(error));req.abort();}else resolve(value);
      };
      const cancel=()=>finish('closed');
      pending=cancel;
      const timer=setTimeout(()=>finish('timeout'),15000);
      req.on('error',()=>finish('network'));
      req.on('response',res=>{
        if(res.statusCode!==200)return finish(res.statusCode===429?'busy':'network');
        const chunks=[];let size=0;
        res.on('error',()=>finish('network'));
        res.on('data',chunk=>{
          if((size+=chunk.length)>262144)return finish('format');
          chunks.push(chunk);
        });
        res.on('end',()=>{
          try{finish(null,decode(Buffer.concat(chunks)));}
          catch(_){finish('format');}
        });
      });
      if(!form){req.end();return;}
      req.setHeader('Content-Type','application/x-www-form-urlencoded');
      req.end(form.toString());
    });
  }
  return {send,tasks:taskClient(request),close(){closed=true;pending?.();}};
}

function client(send,slot,bound,clock=nowCN){
  let identity=bound,last,submitted=false;
  const writes=new Set();
  const tag=uin=>crypto.createHash('sha256').update(slot+'|'+uin).digest('hex');
  async function calendar(action){
    const today=clock();
    if(action==='query'||action==='recheck'){
      last=null;
      const result=await send(96938,today);
      if(result.error)return result;
      const m=result.data;
      if(!/^\d{5,16}$/.test(String(m?.uin))||!Array.isArray(m.data))return {error:'format'};
      if(identity&&identity!==tag(m.uin))return {error:'changed'};
      if(clock()!==today)return {error:'changed'};
      const dates=new Set();
      for(const item of m.data){
        const d=String(item?.FupdateDate||item?.Fdate||'').slice(0,10);
        if(!/^\d{4}-\d\d-\d\d$/.test(d)||!d.startsWith(today.slice(0,7))||d>today||d.endsWith('-00'))return {error:'format'};
        dates.add(d);
      }
      identity=tag(m.uin);
      const days=dates.size;
      const next=[[3,5],[7,15],[10,20],[15,25],[20,30],[25,50]].find(([n])=>n>days);
      last={today,days,signed:dates.has(today),next:next?{day:next[0],amount:next[1]}:null};
      return {...last};
    }
    if(!last||last.today!==today||!identity)return {error:'changed'};
    const sign=action==='sign';
    const flow=sign?96939:Number(/^reward-(\d+)$/.exec(action)?.[1]);
    if(sign){
      if(submitted||last.signed)return {error:'changed'};
      submitted=true;
    }else{
      const required=flow===881740?new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),0)).getUTCDate():rewards.get(flow);
      if(!required||!last.signed||last.days<required||writes.has(flow))return {error:'changed'};
    }
    writes.add(flow);
    const result=await send(flow,today);
    if(result.error){
      if(sign&&result.error==='rejected'&&(result.code==='600'||/今日已(?:经)?签到|无需再次签到/.test(result.message||'')))return {already:true};
      return result;
    }
    return {submitted:true};
  }
  return {calendar,identity:()=>identity,async balance(){
    const r=await send(464218,clock());
    const value=r.data?.sOutValue1;
    return !r.error&&/^\d{1,9}$/.test(String(value))?Number(value):null;
  }};
}

// Authorize and confirm a legacy profile once. Regular calendar, balance
// and task requests do not create a BrowserWindow.
function openClient(parent,slot,user,action,openWeb){
  if(!/^d[a-f0-9]{16}$/.test(slot))throw Error('account');
  const {net,session}=require('electron');
  const ses=session.fromPartition('persist:ktf-djc-'+slot);
  const transport=makeTransport(ses,net);
  const api=client(transport.send,slot,user?.clientTag);
  const interactive=action==='login'||action==='new';
  let web,profile,closed=false;
  const active=()=>!closed && !parent.isDestroyed();
  function close(){
    closed=true;transport.close();web?.close();
    parent.removeListener('closed',close);
  }
  parent.once('closed',close);
  return {
    restore:store=>store.restore(ses),remember:store=>store.save(ses),close,
    identity:api.identity,
    async load(){
      if(!active())throw Error('closed');
      if(action==='login' && user?.auth==='login' && !web){
        // Only a user-initiated reauthorization resets the expired browser session.
        await ses.clearStorageData({storages:['cookies']});
        if(!active())throw Error('closed');
      }
      if(!profile && (interactive||!user?.clientTag)){
        web=openWeb(parent,slot);
        await web.load();
        if(!interactive)profile=await web.profile();
      }else{
        const balance=await api.balance().catch(()=>null);
        profile={name:user?.name||profile?.name,balance};
      }
    },
    async login(){profile=await web.login();return profile;},
    async profile(){return profile;},
    async calendar(a){
      if(a!=='query')await new Promise(r=>setTimeout(r,1200));
      if(!active())throw Error('closed');
      try{return await api.calendar(a);}
      catch(e){
        if(e.message==='closed')throw e;
        return {error:['timeout','busy','format'].includes(e.message)?e.message:'network'};
      }
    },
    async taskList(){
      if(!active()||!api.identity())throw Error('closed');
      return transport.tasks.list();
    },
    async claim(key){
      if(!active()||!api.identity())throw Error('closed');
      return transport.tasks.claim(key);
    }
  };
}
module.exports={taskClient,client,makeTransport,resultOf,decode,openClient};

