'use strict';
const path=require('path');
const {digest}=require('./online-updates');
const {spawn}=require('child_process');
async function stage({app,games,updates,version,dialog,owner,valid}){
  const fs=require('original-fs');
  const check=()=>{
    if(!valid()||!updates.enabled||updates.result?.latest!==version)throw Error('更新状态已变化，请重新检查');
    if(games.size)throw Error('请先关闭所有游戏窗口，避免中断游戏');
    if(!app.isPackaged||path.basename(process.execPath)!=='KeepTheFireLauncher-1.7.14-Test.exe')throw Error('只允许在独立测试版中安装');
  };
  check();
  const {bytes,hash}=await updates.download(version);
  check();
  const file=path.join(process.resourcesPath,'pending-'+hash+'.asar');
  const current=path.join(process.resourcesPath,'app.asar');
  const oldHash=digest(await fs.promises.readFile(current));
  const helper=path.join(process.resourcesPath,'native','trial-updater.exe');
  if(!fs.existsSync(helper))throw Error('更新助手缺失，请重新安装完整测试包');
  if(!fs.existsSync(file))await fs.promises.writeFile(file,bytes,{flag:'wx'});
  let dispatched=false;
  try{
    if(digest(await fs.promises.readFile(file))!==hash)throw Error('暂存包已改变，请重试');
    const pkg=JSON.parse(require('fs').readFileSync(path.join(file,'package.json'),'utf8'));
    if(pkg.version!==version||pkg.name!=='keepthefirelauncher'||pkg.main!=='main.js')throw Error('包版本或应用标识不匹配');
    check();
    const answer=await dialog.showMessageBox(owner,{title:'续火测试版',message:'已验证签名，安装 '+version+' 并重启？',
      detail:'仅替换测试版应用包，保留本机数据和上一份应用包。',buttons:['取消','安装并重启'],defaultId:0,cancelId:0});
    if(answer.response!==1)return '已取消安装';
    check();
    const child=spawn(helper,[String(process.pid),oldHash,hash],{stdio:'ignore',windowsHide:true,detached:true});
    await new Promise((resolve,reject)=>{child.once('error',reject);if(child.pid)setImmediate(resolve);});
    child.unref();dispatched=true;app.quit();
    return '正在退出并交给更新助手';
  }finally{
    if(!dispatched)await fs.promises.unlink(file).catch(()=>{});
  }
}
module.exports={stage};
