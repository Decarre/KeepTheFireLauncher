'use strict';
// A tab outlives its documents. Only the current generation owns role work.
class GameSession {
  constructor(guest, report) {
    this.guest=guest;
    this.id=guest.id;
    this.report=report;
    this.generation=0;
    this.role=null;
    this.closed=false;
    this.resetters=[];
    this.finalizers=[];
    this.navigate=(_,url,same,main)=>{if(main&&!same)this.reset('navigate');};
    this.crash=()=>this.reset('crash');
    this.destroy=()=>this.close();
    guest.on('did-start-navigation',this.navigate);
    guest.on('plugin-crashed',this.crash);
    guest.on('render-process-gone',this.crash);
    guest.once('destroyed',this.destroy);
  }
  onReset(fn){ this.resetters.push(fn); }
  onClose(fn){ this.finalizers.push(fn); }
  valid(generation){ return !this.closed && generation===this.generation; }
  identify(role){
    if(this.closed)return false;
    if(this.role && this.role!==role)this.reset('role');
    this.role=role;
    return true;
  }
  run(list,reason){
    for(const fn of list){
      try { Promise.resolve(fn(reason)).catch(()=>this.report('cleanup-error',this.id)); }
      catch(_){ this.report('cleanup-error',this.id); }
    }
  }
  reset(reason){
    if(this.closed)return;
    this.generation++;
    this.role=null;
    this.run(this.resetters,reason);
    this.report(reason,this.id);
  }
  close(){
    if(this.closed)return;
    this.closed=true;
    this.generation++;
    this.role=null;
    const g=this.guest;
    g.removeListener('did-start-navigation',this.navigate);
    g.removeListener('plugin-crashed',this.crash);
    g.removeListener('render-process-gone',this.crash);
    g.removeListener('destroyed',this.destroy);
    this.run(this.resetters,'close');
    this.run(this.finalizers,'close');
    this.guest=null;
    this.resetters.length=this.finalizers.length=0;
    this.report('close',this.id);
  }
}
module.exports={GameSession};
