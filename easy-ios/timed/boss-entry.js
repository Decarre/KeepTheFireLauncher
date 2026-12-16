const {foxDelay}=require('../../src/shared/core').calendar;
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
   reserve?.();
   notify('活动已开放，正在进场');
   const result=await call('enter');
   if(result!=='sent')return {message:'活动状态变化，未确认进场，已停止'};
   sent=true;
  }
  await sleep(600);
 }
 return {message:sent?'未确认进入活动地图，已停止，不会重复进场':'未读到活动状态，请打开游戏活动页再试'};
}
module.exports={enterBoss,foxDelay};
