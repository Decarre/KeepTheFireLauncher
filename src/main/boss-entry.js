'use strict';

function callMovie(kind,action,scene,view,type){
 const movies=Array.from(document.querySelectorAll('object,embed')).filter(m=>typeof m.easyBossActivity==='function');
 if(movies.length!==1)return 'missing';
 return movies[0].easyBossActivity(kind,action,scene,view,type);
}

function adapter(controller,kind,check){
 const contexts=[...controller.readyContexts];
 if(contexts.length!==1)throw Error('无法唯一确定游戏页面');
 const contextId=contexts[0];
 function verify(){
  check();
  if(controller.readyContexts.size!==1||!controller.readyContexts.has(contextId))throw Error('游戏页面已变化');
 }
 return async (action,scene=0,view="",type=0)=>{
  verify();
  const response=await controller.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,
   expression:'('+callMovie.toString()+')('+[kind,action,scene,view,type].map(v=>JSON.stringify(v)).join(',')+')'});
  verify();
  return response.result?.value || 'unknown';
 };
}

function foxDelay(now){
 const bj=new Date(now+28800000);
 const minute=bj.getUTCHours()*60+bj.getUTCMinutes();
 if(bj.getUTCDay()!==4||minute<1210||minute>=1260)return null;
 return Math.max(0,(1220-minute)*60000-bj.getUTCSeconds()*1000-bj.getUTCMilliseconds());
}

// Reads may be retried while the game is loading. Never retry a dispatched entry.
async function enterBoss({kind,call,now,sleep,notify,reserve}){
 const limit=now()+18000;
 let sent=false,queried=false;
 while(now()<limit){
  const state=await call('state');
  if(/^inside:[1-9]\d*$/.test(state)){
   if(!sent)reserve?.();
   return {scene:Number(state.slice(7))};
  }
  if(state==='busy'&&!sent)return {message:'当前角色忙，已跳过'};
  if(!sent && state==='closed'){
   if(kind==='beast')return {message:'组织未开启抓捕，已跳过'};
   if(!queried){queried=true;await call('query');await sleep(1200);continue;}
   return {message:'九尾尚未开放，已跳过'};
  }
  if(!sent && state==='open'){
   const undo=reserve?.();
   notify('活动已开放，正在进场');
   const result=await call('enter');
   // These replies precede the Flash command. An unknown reply must stay reserved.
   if(['busy','closed','moving','changed'].includes(result)&&typeof undo==='function'){
    undo();
    return {message:'进场前角色或活动状态变化，未发送进场请求'};
   }
   if(result!=='sent')return {message:'活动状态变化，未确认进场，已停止'};
   sent=true;
  }
  await sleep(600);
 }
 return {message:sent?'未确认进入活动地图，已停止，不会重复进场':'未读到活动状态，请打开游戏活动页再试'};
}
module.exports={adapter,enterBoss,foxDelay};
