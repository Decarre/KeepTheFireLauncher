'use strict';
const fs=require('fs'), path=require('path'), crypto=require('crypto');
const execute=require('util').promisify(require('child_process').execFile);
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const name='hyolhelper-desktop';
async function unpack(file,dest){
  await execute(process.execPath,[path.join(__dirname,'hyol-unpack.js'),file,dest],{
    windowsHide:true,timeout:60000,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}
  });
}
function createAddon(binary,root,dialog,extract=unpack,inspect=async(action,file)=>{
  const options={timeout:10000,windowsHide:true};
  // Only the HYOL launch process shares the standalone app's local settings.
  if(action==='open')options.env=require('./paths').helperEnvironment();
  const result=await execute(binary,[action,file],options);
  return JSON.parse(result.stdout);
}){
  const dir=path.join(root,'addons',name), file=path.join(dir,name+'.exe');
  let busy=false;
  return async (action,win,input)=>{
    if (busy) return {error:'busy'};
    busy=true;
    let stage;
    try {
      fs.mkdirSync(dir,{recursive:true});
      if(fs.lstatSync(dir).isSymbolicLink() || fs.lstatSync(path.dirname(dir)).isSymbolicLink()) return {error:'link'};
      const exists=fs.existsSync(file);
      if(exists && fs.lstatSync(file).isSymbolicLink()) return {error:'link'};
      if(action==='open') return exists ? await inspect('open',file) : {error:'missing'};
      const current=await inspect('info',file);
      if(action==='info') return current;
      if(action!=='update') return {error:'invalid'};
      if(current.running) return {error:'running'};
      if(input===undefined){
        const result=await dialog.showOpenDialog(win,{title:'选择 HYOL 安装包',properties:['openFile'],filters:[{name:'EXE 安装包',extensions:['exe']}]});
        if(result.canceled) return {cancelled:true};
        input=result.filePaths[0];
      }
      if(typeof input!=='string' || !/^[a-z]:[\\/].+\.exe$/i.test(input)) return {error:'invalid'};
      stage=fs.mkdtempSync(path.join(dir,'.update-'));
      const next=path.join(stage,name+'.exe');
      try {await extract(input,next);} catch (_) {return {error:'package'};}
      const candidate=await inspect('info',next);
      if(!candidate.version) return {error:'invalid'};
      const digest=hash(next);
      if(exists && hash(file)===digest) return {same:true,version:candidate.version};
      if(current.version && candidate.version.localeCompare(current.version,'en',{numeric:true})<0) return {error:'older'};
      if(win.isDestroyed()) return {cancelled:true};
      const choice=await dialog.showMessageBox(win,{type:'warning',title:'更新 HYOL 助手',
        message:(current.version || '未安装')+' → '+candidate.version,
        detail:path.basename(input)+'\n仅替换续火内的助手程序，保留上一版。请确认安装包来自原作者，版本信息无法证明来源。\n\n程序 SHA-256\n'+digest,
        buttons:['取消','安装到续火'],defaultId:0,cancelId:0,noLink:true});
      if(choice.response!==1 || win.isDestroyed()) return {cancelled:true};
      if((await inspect('info',next)).running) return {error:'running'};
      if(hash(next)!==digest) return {error:'invalid'};
      if(exists){
        const backup=path.join(stage,'previous');
        fs.copyFileSync(file,backup,fs.constants.COPYFILE_EXCL);
        fs.renameSync(backup,file+'.bak');
      }
      fs.renameSync(next,file);
      return {updated:true,version:candidate.version};
    } catch (_) {return {error:'failed'};}
    finally {
      busy=false;
      if(stage){
        for(const item of [name+'.exe','previous']){
          try {fs.unlinkSync(path.join(stage,item));} catch (_) {}
        }
        try {fs.rmdirSync(stage);} catch (_) {}
      }
    }
  };
}
module.exports={createAddon,unpack};
