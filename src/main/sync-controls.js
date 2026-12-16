'use strict';
const {PlanSync,pairing,unpack}=require('./plan-sync');
const {Profiles}=require('./profile-transfer');
const {Vault}=require('./vault');
const fs=require('fs'),path=require('path');
module.exports=function install({backups,games,root,plans,activities,accounts,protect,handle,launcher,dialog,app}){
 const profiles=new Profiles(root,plans,activities);
 const cards=()=>accounts.all().filter(c=>/^\d{5,12}$/.test(c.qq)&&/^\d{1,8}$/.test(c.zoneId));
 const key=c=>c.qq+':'+c.zoneId;
 const vault=new Vault(path.join(root,'sync.enc'),protect);
 let sync;
 try{sync=new PlanSync({profiles,vault,roles:()=>[...new Set(cards().map(key))]});}
 catch{
  sync=new PlanSync({profiles,vault:{read:()=>[],write:data=>vault.write(data)},roles:()=>[...new Set(cards().map(key))]});
  sync.warning='同步授权无法读取，请重新配对';
 }
 sync.schedule(6000);
 app.once('before-quit',()=>sync.stop());
 const changed=()=>sync.schedule(12000);
 activities.onEdit=changed;
 const state=()=>({warning:sync.warning,failure:sync.failure,account:sync.config&&{url:sync.config.url,user:sync.config.user},snapshots:backups?.list()||[],enabled:!!sync.enabled,configured:!!sync.config,busy:!!sync.busy,
  roles:cards().map((c,i)=>({id:c.id,label:(c.windowName||'角色 '+(i+1))+' · '+c.zoneId+'区',
   status:sync.status.get(key(c))||'',conflict:sync.conflicts.has(key(c)),backups:profiles.list(key(c))}))});
 handle('profile-sync',async(event,action,input={})=>{
  const win=launcher();
  if(!win||win.webContents!==event.sender)throw Error('请在启动器操作');
  if(action==='state')return state();
  if(sync.busy)throw Error('同步进行中，请稍后再试');
  const card=cards().find(c=>c.id===input.id),role=card&&key(card);
  const confirm=async(message,detail)=> (await dialog.showMessageBox(win,{type:'question',message,detail,buttons:['取消','确认'],defaultId:0,cancelId:0})).response===1;
  if(action==='snapshot'){
   backups.create();
  }else if(action==='rollback'){
   if(games.size)throw Error('恢复前请先关闭游戏窗口');
   if(await confirm('恢复所选本机数据并重启续火？','覆盖前会自动备份当前数据。仅恢复备份中已有的文件，云端同步将暂停。')){
    if(games.size||sync.busy)throw Error('请等待任务结束后重试');
    if(sync.enabled){sync.enabled=false;sync.save();sync.schedule();}
    backups.stage(input.snapshot,input.groups);app.relaunch();app.quit();
   }
  }else if(action==='connect'||action==='pair'){
   let config=input;
   if(action==='pair'){
    const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'续火配对文件',extensions:['ktfpair']}]});
    if(result.canceled)return state();
    const f=result.filePaths[0];
    if(!input.code||fs.statSync(f).size>65536)throw Error('配对文件或口令无效');
    config=unpack(fs.readFileSync(f,'utf8'),input.code.trim());
   }
   if(!await confirm('启用加密自动同步？','云端目录 '+require('./cloud-dav').endpoint(config.url)+'。同步本机各角色的日常与限时配置，下载的活动开关将生效。不同设备不会互相锁定任务，请勿同时挂机。'))return state();
   const connected=await sync.connect(config);sync.warning='';return {...state(),connected};
  }else if(action==='export'){
   if(!sync.config)throw Error('请先配置同步');
   const result=await dialog.showSaveDialog(win,{defaultPath:'续火同步.ktfpair',filters:[{name:'续火配对',extensions:['ktfpair']}]});
   if(result.canceled)return state();
   const code=require('crypto').randomBytes(12).toString('hex');
   fs.writeFileSync(result.filePath,pairing(sync.config,code),{flag:'wx'});
   return {...state(),code};
  }else if(action==='toggle'){
   if(!sync.config)throw Error('请先配置同步');
   sync.enabled=!sync.enabled;sync.save();sync.schedule(1000);
  }else if(action==='now'){await sync.run();}
  else if(role&&action==='backup'){profiles.backup(role);}
  else if(role&&action==='restore'){
   if(await confirm('恢复选中备份？','将覆盖此角色备份中包含的配置，并暂停自动同步。')){
    if(sync.enabled){sync.enabled=false;sync.save();sync.schedule();}
    profiles.restore(role,input.file);sync.status.set(role,'已恢复本地配置');
   }
  }else if(role&&['cloud','local'].includes(action)&&sync.enabled&&sync.conflicts.has(role)){
   if(await confirm('保留'+(action==='cloud'?'云端':'本机')+'冲突项？','另一份冲突配置将被替换。'))await sync.run(role,action);
  }else throw Error('请选择有效角色或重新刷新');
  return state();
 });
 return changed;
};
