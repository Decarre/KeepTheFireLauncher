'use strict';

const {schedule}=require('../shared/core/config');
const {due,foxDue}=require('../shared/core/calendar');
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
