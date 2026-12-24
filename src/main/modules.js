'use strict';
const {features}=require('../shared/core/features');
class Modules {
  constructor(definitions) {
    this.items=new Map();
    for(const spec of definitions){
      if(this.items.has(spec.id))throw Error('重复模块 '+spec.id);
      this.items.set(spec.id,{deps:[],...spec,state:'off',error:''});
    }
  }
  set(id,on,path=new Set()){
    const m=this.items.get(id);
    if(!m)throw Error('缺少模块 '+id);
    if(path.has(id))throw Error('循环依赖 '+id);
    if(m.state===(on?'on':'off'))return;
    if(on && m.state==='error')m.stop();
    if(!on){
      const dependent=[...this.items.values()].find(x=>x.state==='on'&&x.deps.includes(id));
      if(dependent)throw Error('请先关闭 '+dependent.label);
    }
    try{
      if(on){
        for(const dep of m.deps){
          if(!this.items.get(dep)?.required && this.items.get(dep)?.state!=='on')throw Error('依赖未启用 '+dep);
          this.set(dep,true,new Set([...path,id]));
        }
        m.start();
      }else m.stop();
      m.state=on?'on':'off';
      m.error='';
    }catch(e){
      if(on)try{m.stop();}catch(_){}
      m.state='error';m.error=e.message;
      throw e;
    }
  }
  boot(settings){
    for(const m of this.items.values()){
      try{this.set(m.id,m.required || settings.get(m.key));}catch(_){ /* shown in module center */ }
    }
  }
  change(settings,key,value){
    const m=[...this.items.values()].find(x=>x.key===key);
    if(!m||typeof value!=='boolean')throw Error('模块设置无效');
    const before=m.state==='on';
    this.set(m.id,value);
    try{settings.set(key,value);}catch(e){this.set(m.id,before);throw e;}
  }
  list(){
    return [...this.items.values()].map(({id,key,label,version,deps,state,error})=>({id,key,label,version,deps,state,error}));
  }
  close(){
    for(const m of [...this.items.values()].reverse())try{this.set(m.id,false);}catch(_){}
  }
}
function desktopModules({settings,health,lag,animations,sync,updates}){
  const spec=(id,key,version,deps,start,stop)=>{
    const {label}=features.find(f=>f.id===id);
    return {id,label,key,version,deps,start,stop,required:!key};
  };
  const diagnostics=on=>{lag.enabled=on;if(!on)lag.stop();sync();};
  const effects=on=>{animations.suspended=!on;animations.configure();};
  const modules=new Modules([
    spec('desktop.windows',null,'1.7.11',[],()=>health.start(),()=>health.stop()),
    spec('desktop.diagnostics','moduleDiagnostics','1.7.12',['desktop.windows'],()=>diagnostics(true),()=>diagnostics(false)),
    spec('game.effects','moduleEffects','1.7.11',['desktop.windows'],()=>effects(true),()=>effects(false)),
    spec('desktop.updates','moduleUpdates','1.7.13',[],()=>updates.start(),()=>updates.stop())
  ]);
  lag.enabled=false;animations.suspended=true;
  modules.boot(settings);
  return modules;
}
module.exports={Modules,desktopModules};
