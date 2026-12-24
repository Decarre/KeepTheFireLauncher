'use strict';
// One short-lived CPU worker per distinct input. Only one result is retained,
// including unsupported revisions, so opening another tab avoids redecoding it.
const {Worker,isMainThread,parentPort,workerData}=require('worker_threads');
const {createHash}=require('crypto');
if(!isMainThread && workerData?.battlePatch===true){
 const result=require('./battle-unit-details-swf').patchBattleUnitDetails(Buffer.from(workerData.bytes),workerData.details);
 parentPort.postMessage(result);
}else{
 let last,failed=false;
 const pending=new Map();
 async function prepare(bytes,details){
  const key=String(details)+':'+createHash('sha256').update(bytes).digest('hex');
  if(last?.key===key)return last.value;
  if(pending.has(key))return pending.get(key);
  const task=run(bytes,details).then(value=>{
   last={key,value};
   return value;
  }).finally(()=>pending.delete(key));
  pending.set(key,task);
  return task;
 }
 async function run(bytes,details){
  if(!failed){
   try{
    return await new Promise((resolve,reject)=>{
     const worker=new Worker(__filename.replace(/([\\/])app\.asar([\\/])/,'$1app.asar.unpacked$2'),{workerData:{battlePatch:true,bytes,details}});
     const timeout=setTimeout(()=>{worker.terminate();resolve(null);},4000);
     worker.once('message',data=>{clearTimeout(timeout);resolve(data?Buffer.from(data):null);});
     worker.once('error',err=>{clearTimeout(timeout);reject(err);});
     worker.once('exit',()=>{clearTimeout(timeout);reject(Error('worker exited'));});
    });
   }catch(_){failed=true;}
  }
  return require('./battle-unit-details-swf').patchBattleUnitDetails(bytes,details);
 }
 module.exports={prepare,workerFailed:()=>failed};
}
