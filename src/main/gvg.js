'use strict';
const {randomBytes} = require('crypto');

const MAX_RETRIES=3;
const RETRY_MS=20000;
const CONFIRM_MS=10000;

function callGvg(action,id,mode) {
  const movies = [...document.querySelectorAll('object,embed')].filter(m=>typeof m.easyGvg==='function');
  return movies.length===1 ? movies[0].easyGvg(action,id,mode) : 'unavailable';
}

// Beijing Wednesday/Saturday at 19:30. 23:00 is the launcher's polling cap.
function windowAt(now) {
  const today = Math.floor((now+28800000)/86400000);
  for(let day=today;day<=today+7;day++){
    const weekday=new Date(day*86400000).getUTCDay();
    if(weekday!==3&&weekday!==6)continue;
    const start=day*86400000+690*60000;
    const end=day*86400000+15*3600000;
    if(now<end)return {day,start,end,active:now>=start};
  }
  throw Error('未找到忍战开放时间');
}

class Gvg {
  constructor(controller,mode,clock={now:Date.now,setTimeout,clearTimeout},history=new Map(),notify,bossBusy) {
    this.controller=controller;
    this.mode=mode;
    this.clock=clock;
    this.message='等待角色就绪';
    this.history=history;
    this.notify=notify;
    this.bossBusy=bossBusy;
    this.schedule(3000);
  }
  stop() {
    this.stopped=true;
    this.clock.clearTimeout(this.timer);
  }
  schedule(ms) {
    if(this.stopped)return;
    if(this.timer!=null)this.clock.clearTimeout(this.timer);
    this.timer=this.clock.setTimeout(()=>{this.timer=null;return this.tick();},ms);
  }
  finish(entry,reason) {
    this.attempt=null;
    this.lateEntry=null;
    const label=(entry.kind==='cross'?'跨服忍战':'忍界大战')+'第 '+entry.round+' 轮';
    if(reason==='inside') {
      entry.message=label+'已进入';
    } else {
      entry.message=label+(reason==='full'?'人满，退出本轮自动进场，请手动鼓舞。目前鼓舞未开发。':
        '进场失败，重试 '+MAX_RETRIES+' 次后仍未确认进场，已停止本轮尝试。请手动检查战场。');
      this.controller.log?.(entry.message);
      this.notify?.({message:entry.message});
    }
    if(reason==='inside')this.controller.log?.('限时任务：'+entry.message);
    this.report?.(entry.message,reason==='inside');
    this.message=entry.message;
  }
  async tick() {
    if (this.inFlight) return;
    this.inFlight = true;
    try { await this.step(); } finally { this.inFlight = false; }
  }
  async step() {
    const c=this.controller, w=windowAt(this.clock.now());
    if(this.stopped)return;
    if(!w.active || !c.hasAuthenticatedPlayer() || c.readyContexts.size!==1) {
      this.request=null;
      if(!w.active)this.attempt=null;
      this.message=w.active?'等待角色就绪':'等待周三、周六 19:30';
      if(w.active)this.report?.(this.message,false);
      this.schedule(w.active?10000:Math.max(1,w.start-this.clock.now()));
      return;
    }
    if(this.bossBusy?.()){
      this.request=null;
      this.message='等待角色空闲，暂停忍战';
      this.report?.(this.message,false);
      this.schedule(5000);
      return;
    }
    const [contextId]=c.readyContexts;
    const valid=()=>{
      const current=windowAt(this.clock.now());
      return !this.stopped && !this.bossBusy?.() && current.active && current.day===w.day && c.hasAuthenticatedPlayer() &&
        c.readyContexts.size===1 && c.readyContexts.has(contextId);
    };
    if(this.day!==w.day) {
      this.day=w.day;
      this.lateEntry=null;
      for(const [key,entry] of this.history)if(entry.day!==w.day)this.history.delete(key);
      this.attempt=null;
      this.request=null;
    }
    const now=this.clock.now();
    const poll=this.request?.contextId===contextId && now-this.request.at<9000;
    if(!poll && !this.attempt)this.request={contextId,at:now,id:randomBytes(12).toString('hex')};
    const call=async(action,mode,id)=>{
      const args=[action,id,mode].map(v=>JSON.stringify(v)).join(',');
      const response=await c.api.sendCommand('Runtime.evaluate',{
        contextId,returnByValue:true,expression:'('+callGvg.toString()+')('+args+')'
      });
      return response?.result?.value;
    };
    let delay=RETRY_MS;
    try {
      if(this.attempt) {
        const entry=this.attempt;
        this.request=null;
        const current=()=>this.history.get(entry.kind+':'+entry.round)===entry && !entry.message;
        if(entry.contextId!==contextId || !current()){this.attempt=null;return;}
        const result=await call('result',entry.kind,entry.id);
        if(!valid() || !current()){this.attempt=null;return;}
        if(result==='full')return this.finish(entry,'full');
        if(result==='inside:'+entry.kind)return this.finish(entry,'inside');
        const elapsed=this.clock.now()-entry.at;
        if(elapsed<CONFIRM_MS){delay=1000;return;}
        this.attempt=null;
        if(entry.count>MAX_RETRIES)return this.finish(entry,'failed');
        // The view may open after result polling has timed out.
        this.lateEntry=entry;
        this.message='未确认进场，等待重新检查资格';
        delay=Math.max(0,RETRY_MS-elapsed);
        return;
      }
      const {id,at}=this.request;
      const result=await call(poll?'poll':'query',this.mode,id);
      if(!valid()){this.request=null;return;}
      if(result==='pending' && this.clock.now()-at<9000) {
        this.message='正在查询忍战资格';
        delay=1000;
        return;
      }
      this.request=null;
      if(result==='inside:cross'||result==='inside:war') {
        const kind=result.slice(7);
        const late=this.lateEntry;
        if(late?.kind===kind && late.contextId===contextId && !late.message &&
           this.history.get(kind+':'+late.round)===late)return this.finish(late,'inside');
        this.message=kind==='cross'?'跨服战场已打开':'普通战场已打开';
        this.report?.(this.message,true);
        return;
      }
      const ready=/^ready:(\d+):([01])([01])$/.exec(result);
      if(!ready || !poll || this.clock.now()-at>=9000) {
        this.message=result==='busy'?'角色忙碌，暂停进入':result==='loading'?'等待忍战模块加载':'未确认忍战状态，稍后重试';
        return;
      }
      const [,round,war,cross]=ready;
      if(this.lateEntry?.round!==round)this.lateEntry=null;
      const kind=this.mode!=='war' && cross==='1'?'cross':this.mode!=='cross' && war==='1'?'war':null;
      const key=kind+':'+round;
      if(!kind){this.message='当前不可进入';return;}
      const entry=this.history.get(key) || {kind,round,day:w.day,count:0};
      if(entry.message){this.message=entry.message;return;}
      if(entry.at!==undefined && now-entry.at<RETRY_MS)return;
      if(entry.count>MAX_RETRIES)return this.finish(entry,'failed');
      // Reserve before dispatch so a lost response or another tab cannot cause an extra entry.
      const attempt={...entry,id,contextId,at:now,count:entry.count+1};
      this.lateEntry=null;
      this.history.set(key,attempt);
      this.attempt=attempt;
      const sent=await call('enter',kind,id);
      if(!valid() || this.history.get(key)!==attempt){this.attempt=null;return;}
      if(sent==='full')return this.finish(attempt,'full');
      if(sent==='inside:'+kind)return this.finish(attempt,'inside');
      if(['busy','blocked','expired','loading','closed'].includes(sent)){
        this.attempt=null;
        attempt.count--;
        this.message=sent==='loading'?'等待忍战模块加载':'等待重新检查资格';
        return;
      }
      this.message='第 '+round+' 轮'+(attempt.count===1?'已请求进场':'重试 '+(attempt.count-1)+'/'+MAX_RETRIES)+'，等待确认';
      delay=1000;
    } catch {
      this.request=null;
      if(this.attempt && this.clock.now()-this.attempt.at>=CONFIRM_MS){
        const entry=this.attempt;
        this.attempt=null;
        if(valid() && this.history.get(entry.kind+':'+entry.round)===entry && entry.count>MAX_RETRIES)
          return this.finish(entry,'failed');
      }
      this.message='忍战查询失败，稍后重试';
    } finally {
      if(!this.stopped&&this.message!==this.lastReported){
        this.lastReported=this.message;
        this.report?.(this.message,false);
      }
      this.schedule(delay);
    }
  }
}
module.exports={Gvg,windowAt};
