'use strict';

function schedule(value){
 const enabled=value.beastCapture===true;
 const mode=value.beastMode===undefined?'auto':value.beastMode;
 const days=value.captureDays===undefined?[]:value.captureDays;
 const time=value.captureTime===undefined?'18:00':value.captureTime;
 if(!['auto','manual'].includes(mode))throw Error('请选择通灵兽检测方式');
 if(!Array.isArray(days)||days.length>2||new Set(days).size!==days.length||
    days.some(d=>!Number.isInteger(d)||d<0||d>6)||(enabled&&mode==='manual'&&!days.length))
  throw Error('请选择每周 1 至 2 个组织预约日');
 if(typeof time!=='string'||!/^(18|19|20|21|22):[0-5]\d$/.test(time))
  throw Error('请填写北京时间 18:00 至 22:59');
 return {beastCapture:enabled,beastMode:mode,captureDays:[...days],captureTime:time};
}

function due(value,now){
 if(!value.beastCapture)return false;
 const bj=new Date(now+28800000);
 const time=bj.toISOString().slice(11,16);
 if(time<'18:00'||time>='23:00')return false;
 return value.beastMode==='auto'||(value.captureDays.includes(bj.getUTCDay())&&time>=value.captureTime);
}

function foxDue(value,now){
 const bj=new Date(now+28800000);
 return value.autoFox===true && bj.getUTCDay()===4 && bj.getUTCHours()===20 && bj.getUTCMinutes()>=10;
}

// One timer per bound character. Re-arm only after the previous check settles.
function watch(binding,current){
 const {setTimeout,clearTimeout}=binding.clock||global;
 clearTimeout(binding.captureTimer);
 if(!binding.capture||!(binding.value.beastCapture||binding.value.autoFox))return;
 const token=binding.token;
 const valid=()=>current()&&token===binding.token;
 const tick=async()=>{
  if(!valid())return;
  try{
   binding.retrySoon=false;
   const now=Date.now();
   const fox=foxDue(binding.value,now);
   if(fox && await binding.capture(token,'fox'))return;
   if(valid()&&due(binding.value,Date.now()))await binding.capture(token,'beast');
  }catch(error){
   if(valid())binding.captureStatus=error.message;
  }finally{
   if(valid())binding.captureTimer=setTimeout(tick,binding.retrySoon?3000:60000);
  }
 };
 binding.captureTimer=setTimeout(tick,5000);
}
module.exports={schedule,due,foxDue,watch};
