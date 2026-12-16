'use strict';
// Build-time only. No runtime module loader, eval, Node globals or user files in the export.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {registry,daily}=require('../src/shared/core');
const root=path.resolve(__dirname,'../src/shared');
const modules=['daily-tasks','core/features','core/config','core/calendar','core/index'];
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
function bundle(){
 const parts=["(function(){'use strict';"];
 for(const [i,name] of modules.entries()){
  const src=fs.readFileSync(path.join(root,name+'.js'),'utf8').replace(/\r\n/g,'\n');
  const body=src.replace(/\brequire\(['"]([^'"]+)['"]\)/g,(_,id)=>{
   const ref=path.posix.join(path.posix.dirname(name),id);
   const n=modules.indexOf(ref);
   if(n<0||n>=i)throw Error('Nonportable dependency: '+id);
   return 'm'+n;
  });
  if(/\b(?:require|process|Buffer|__dirname|setInterval|setTimeout|fetch|XMLHttpRequest|eval)\b/.test(body))
   throw Error('Platform API in shared code: '+name);
  parts.push('const m'+i+'=(function(module){\n'+body+'\nreturn module.exports;})({exports:{}});');
 }
 parts.push('globalThis.KeepTheFireCore=m'+(modules.length-1)+';})();\n');
 return parts.join('\n');
}
function manifest(source){
 const items=registry.features.map(f=>{
  const task=f.id.startsWith('daily.')?daily.get(f.id.slice(6)):null;
  return {...f,...(task?{defaults:task.defaults,fields:task.fields}: {})};
 });
 const rules=Object.fromEntries(modules.map(id=>[id,sha(fs.readFileSync(path.join(root,id+'.js'),'utf8').replace(/\r\n/g,'\n'))]));
 return {version:registry.version,profileVersion:registry.profileVersion,sha256:sha(source),rules,features:items};
}
function publish(dir,baseline){
 const js=bundle(),m=manifest(js);
 const old=baseline?JSON.parse(fs.readFileSync(baseline,'utf8')):null;
 const prev=new Map((old?.features||[]).map(f=>[f.id,f]));
 const lines=['# iOS 适配清单','', '共享核心 '+m.version+'，配置 v'+m.profileVersion,
  old?'对照核心 '+old.version+'。功能定义相同也需要复查行为变化。':'首次导出，没有指定已适配版本。待核验不代表该功能缺失。',
  '','| 功能 | ID | 所需接口 | 定义变化 |','|---|---|---|---|'];
 if(old){
  const changed=Object.keys(m.rules).filter(k=>old.rules?.[k]!==m.rules[k]);
  if(changed.length)lines.splice(4,0,'规则变更需复测 '+changed.join('、'),'');
 }
 for(const f of m.features){
  const before=prev.get(f.id);
  const diff=f.scope==='desktop'?'PC 专属':!old?'待核验':!before?'新增':
   JSON.stringify(before)===JSON.stringify(f)?'定义相同':'有变化';
  lines.push('| '+[f.label,f.id,f.capability,diff].join(' | ')+' |');
  prev.delete(f.id);
 }
 for(const f of prev.values())lines.push('| '+[f.label,f.id,f.capability,'已移除'].join(' | ')+' |');
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'core.js'),js);
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(m,null,2)+'\n');
 fs.writeFileSync(path.join(dir,'ios-review.md'),lines.join('\n')+'\n');
 return m;
}
if(require.main===module){
 const out=path.resolve(__dirname,'../dist/shared-core',registry.version);
 const m=publish(out,process.argv[2]);
 console.log('Shared core',m.version,m.features.length,'features',m.sha256);
}
module.exports={bundle,manifest,publish};
