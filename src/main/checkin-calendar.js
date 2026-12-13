'use strict';

// Executed in the official HTTPS page. Authentication and requests stay inside
// Tencent's own browser SDK. Return only the calendar state, never session data.
function calendar(action) {
  return new Promise(resolve=>{
    const user=()=>document.querySelector('#login_qq_judou')?.innerText.trim();
    const fail=()=>resolve({error:'sdk'});
    const loginVisible=()=>document.querySelector('#logined_index')?.getClientRects().length>0;
    if(!window.milo?.ams?.getActivityConfig || typeof window.need!=='function')return fail();
    const deadline=Date.now()+12000;
    setTimeout(()=>resolve({error:'timeout'}),12000);
    window.milo.ams.getActivityConfig(11117,desc=>{
      const query=desc?.flows?.f_96938,submit=desc?.flows?.f_96939;
      if(String(desc?.iActivityId)!=='11117' || desc.sServiceType!=='dj' ||
        desc.sActivityName!=='道聚城APP签到抽奖活动' ||
        query?.sFlowName!=='查询' || submit?.sFlowName!=='提交' ||
        ![query,submit].every(f=>f.functions?.[0]?.method==='checkin.checkin' &&
          String(f.functions[0].sExtModuleId)==='7932'))return fail();
      window.need('ams.flowengine',engine=>{
        if(typeof engine?.submit!=='function')return fail();
        if(!loginVisible())return resolve({error:'login'});
        const identity=user();
        if(!identity || identity==='xx')return resolve({error:'login'});
        if(action==='query')window.__ktfCalendarUser=identity;
        else if(identity!==window.__ktfCalendarUser)return resolve({error:'changed'});
        const now=window.milo.getSeverDateTime();
        if(!Number.isFinite(now?.getTime()))return fail();
        const today=new Date(now.getTime()+28800000).toISOString().slice(0,10);
        const month=today.slice(0,7).replace('-','');
        const reward=action.startsWith('reward-')?Number(action.slice(7)):0;
        const isWrite=action==='sign'||!!reward;
        const allowed=[322021,322036,322037,322038,322039,322040,881740,324410];
        const name=desc.flows['f_'+reward]?.sFlowName;
        if(reward && (!allowed.includes(reward) || !(reward===324410?name==='抽聚豆新版本201611':
            /^累计(\d+天领取\d+聚豆|签到整月-全勤奖)$/.test(name))))return fail();
        const milestones=Object.values(desc.flows).map(f=>/^累计(\d{1,2})天领取(\d{1,4})聚豆$/.exec(f.sFlowName))
          .filter(Boolean).map(m=>({day:Number(m[1]),amount:Number(m[2])})).sort((a,b)=>a.day-b.day);
        if(Date.now()>=deadline)return;
        function rejected(result){
          const value=result?.iRet ?? result?.ret;
          const code=/^-?\d{1,8}$/.test(String(value))?String(value):'';
          const reason=String(result?.sMsg||result?.msg||'').trim();
          const message=/^[\u4e00-\u9fff，。！、：；~～,.!? 0-9]{1,60}$/.test(reason) && !/\d{5}/.test(reason)?reason:'';
          if(action==='sign' && (code==='600' || /今日已(?:经)?签到|无需再次签到/.test(message)))
            return resolve({already:true});
          return resolve({error:/未登录|重新登录|登录过期|请先登录/.test(message)?'login':'rejected',code,message});
        }
        const loginFailed=()=>resolve({error:'login'});
        engine.setLoginErrorCallback?.(loginFailed);
        // Calendar reads need a month. The check-in submit uses the activity's
        // own routing field and must not inherit filters from calendar reads.
        const sData={sServiceType:'dj',sign_version:'1.0'};
        if(action!=='sign')sData.month=month;
        else sData.set_info='newterminals';
        sData.safeguardCallback=()=>resolve({error:'busy'});
        engine.submit({
          iActivityId:11117,iFlowId:reward || (isWrite?96939:96938),sServiceType:'dj',
          sData,sNeedSubmitPopDiv:false,
          fFlowSubmitEnd(result) {
            if(user()!==identity)return resolve({error:'changed'});
            const ret=isWrite ? result?.iRet ?? result?.ret : result?.ret ?? result?.iRet;
            if(ret!==0 && ret!=='0')return rejected(result);
            if(isWrite)return resolve({submitted:true});
            if(!Array.isArray(result.data))return resolve({error:'format'});
            const seen=new Set();
            for(const item of result.data) {
              const day=String(item?.FupdateDate || item?.Fdate || '').slice(0,10);
              if(!/^\d{4}-\d{2}-\d{2}$/.test(day) || !day.startsWith(today.slice(0,7)) ||
                day>today || Number(day.slice(-2))<1)return resolve({error:'format'});
              seen.add(day);
            }
            resolve({today,days:seen.size,signed:seen.has(today),next:milestones.find(m=>m.day>seen.size)||null});
          },
          fFlowSubmitFailed:rejected,
          fFlowProssFailed:rejected,
          objCustomFun:{101:()=>resolve({error:'login'})},
          objCustomMsg:{101:()=>resolve({error:'login'})}
        });
      });
    });
  });
}

async function runSign(action,call){
  const before=await call('query');
  if(action!=='sign'||before?.error)return before;
  if(before?.signed!==false)return before?.signed?{...before,signOutcome:'skipped'}:before;
  const current=await call('recheck');
  if(current?.error||!current)return current;
  if(current.today!==before.today)return {error:'changed'};
  if(current.signed!==false)return current.signed?{...current,signOutcome:'skipped'}:current;
  if(current.days!==before.days)return {error:'changed'};
  // Never repeat the write, even if the callback times out or reports an error.
  const result=await call('sign').catch(()=>({error:'timeout'}));
  let after=await call('recheck').catch(()=>({error:'timeout'}));
  // A success/duplicate response can precede the calendar update. Only read again.
  if((result?.submitted || result?.already) && after?.signed===false &&
     after.today===current.today && !after.error){
    after=await call('recheck').catch(()=>({error:'timeout'}));
  }
  if(after?.signed && !after.error && after.today===current.today)
    return {...after,signOutcome:result?.submitted?'submitted':result?.already?'already':'verified'};
  if(after?.today && after.today!==current.today)return {error:'changed',stage:'verify'};
  if(after?.error==='changed' || after?.error==='login')return {...after,stage:'verify'};
  if(!result?.submitted && result?.error)return {...result,stage:'submit',verified:after?.signed===false};
  return {error:'uncertain',stage:'verify',verified:after?.signed===false};
}
module.exports={calendar,runSign};
