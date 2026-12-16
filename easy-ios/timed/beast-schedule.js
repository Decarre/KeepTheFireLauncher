'use strict';

const {config:{schedule},calendar:{due}}=require('../../src/shared/core');
// One timer per bound character. Re-arm only after the previous check settles.
function watch(binding,current){
 clearTimeout(binding.captureTimer);
 if(!binding.capture||!binding.value.beastCapture)return;
 const token=binding.token;
 const valid=()=>current()&&token===binding.token;
 const tick=async()=>{
  if(!valid())return;
  try{
   if(due(binding.value,Date.now()))await binding.capture(token);
  }catch(error){
   if(valid())binding.captureStatus=error.message;
  }finally{
   if(valid())binding.captureTimer=setTimeout(tick,60000);
  }
 };
 binding.captureTimer=setTimeout(tick,5000);
}
module.exports={schedule,due,watch};
