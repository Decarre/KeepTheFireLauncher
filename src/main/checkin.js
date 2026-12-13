'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {runSign}=require('./checkin-calendar');
const {createSession}=require('./checkin-session');
const steps=['每日签到','累计签到奖励','签到抽聚豆','任务奖励'];
const day=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const grants=[[3,322021],[7,322036],[10,322037],[15,322038],[20,322039],[25,322040]];
function createCheckin(root,open=createSession,ask,dpapi){
  const memory=id=>require('./checkin-memory').remember(root,id,dpapi);
  const file=path.join(root,'checkin-v2.json');
  const verified=new Set();
  let state={users:[],logs:[]},busy=false,broken=false;
  try{
    const saved=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!Array.isArray(saved.logs)||!saved.users.every(u=>/^d[a-f0-9]{16}$/.test(u.id)&&u.steps.length===4))throw Error('invalid');
    state=saved;
  }catch(e){broken=e.code!=='ENOENT';}
  function save(){
    state.logs=state.logs.filter(l=>Date.now()-Date.parse(l[1])<7*86400000).slice(0,3000);
    fs.writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  }
  function drawsToday(id,date=day()){
    return state.logs.filter(l=>l[0]===id&&l[2]==='exchange'&&l[4].startsWith('兑换成功：限定忍者宝箱')&&
      new Date(Date.parse(l[1])+28800000).toISOString().slice(0,10)===date).length;
  }
  function report(){
    return {accounts:state.users.map(u=>[u.id,u.name,'道聚城',u.auth==='login'||u.balance==null?'—':String(u.balance),...u.steps.map(b=>b?'1':'0'),verified.has(u.id)?(u.remembered?'已验证 · 已加密':'已验证'):u.auth==='login'?'需重新授权':u.remembered?'已加密 · 待验证':'待验证',u.auth!=='login'&&u.progress?.month===day().slice(0,7)?u.progress:null,u.auth!=='login'&&u.taskStats?.day===day()?u.taskStats:null]),
      goods:state.users.map(u=>[u.id,'限定忍者宝箱','1',u.goods?'1':'0',u.role?.roleId?u.role.label:'',u.lastDraw||'',drawsToday(u.id)]),logs:state.logs};
  }
  const confirm=ask|| (async(win,message,detail)=>{
    const answer=await require('electron').dialog.showMessageBox(win,{type:'question',title:'续火 · 签到与抽奖',
      message,detail,buttons:['取消','确认'],defaultId:0,cancelId:0,noLink:true});
    return answer.response===1 && !win.isDestroyed();
  });
  return async function handle(action,win,id){
    if(broken)return {error:'storage'};
    if(action==='report')return report();
    if(busy)return {error:'busy'};
    if(typeof action!=='string'||!(/^(login|new|query|run|ledger|role|exchange|remove|toggle[0-4][01])$/.test(action)))return {error:'invalid'};
    let user=state.users.find(u=>u.id===id);
    if(!user && action!=='new')return {error:'account'};
    const log=(step,message,level=1)=>{
      state.logs.unshift([user.id,new Date().toISOString(),step,String(level),message]);save();
    };
    if(action.startsWith('toggle')){
      const i=+action[6],old=i===4?user.goods:user.steps[i];
      if(+old!==+action[7])return {error:'changed'};
      if(i===4)user.goods=!old;else user.steps[i]=!old;
      save();return {saved:true};
    }
    let worker;
    busy=true;
    try{
      if(action==='remove'){
        if(!await confirm(win,'移除 '+user.name+'？','仅清除续火内的道聚城会话、设置和本地签到记录。'))return {cancelled:true};
        const ses=require('electron').session.fromPartition('persist:ktf-djc-'+id);
        memory(id).forget();verified.delete(id);
        await ses.clearStorageData();await ses.clearCache();
        state.users=state.users.filter(u=>u.id!==id);state.logs=state.logs.filter(l=>l[0]!==id);save();
        return {removed:true};
      }
      if(action==='new')id='d'+crypto.randomBytes(8).toString('hex');
      const native=open===createSession && ['new','login','query','run'].includes(action);
      worker=native?require('./checkin-client').openClient(win,id,user,action,open):open(win,id);
      const store=memory(id);
      if(user && worker.restore){
        try{await worker.restore(store);}
        catch(_){
          if(action!=='login')return {error:'restore'};
          store.forget();user.remembered=false;
        }
      }
      await worker.load();
      const login=action==='new'||action==='login';
      const profile=login?await worker.login():await worker.profile();
      if(!profile?.name){
        verified.delete(id);
        if(user){user.auth='login';log('account','未检测到有效登录，请重新授权',2);}
        return {error:'login'};
      }
      if(user && user.name!==profile.name){verified.delete(id);return {error:'changed'};}
      if(!user){
        user={id,name:profile.name,steps:[true,false,false,false],goods:false,claimed:{}};
        state.users.push(user);
      }
      if(!native||!user.clientTag)user.balance=profile.balance;
      if((!native||!user.clientTag)&&user.auth!=='login')user.auth='profile';
      save();
      const rememberVerified=async()=>{
        if(worker.identity){
          user.auth='valid';user.clientTag=worker.identity();
          user.balance=profile.balance;
        }
        user.auth='valid';
        if(!worker.remember)return;
        try{user.remembered=await worker.remember(store);save();}
        catch(_){user.remembered=false;log('account','登录成功，但本机加密保存失败，请检查数据目录。',3);}
      };
      if(login)log('account','QQ 授权已确认');
      if(['role','exchange'].includes(action)&&worker.matchesAccount&&!await worker.matchesAccount(user.clientTag))
        return {error:'changed'};
      if(action==='role'){
        const role=await worker.chooseRole();
        if(role?.cancelled)return {cancelled:true};
        if(!role?.name||!role.area||!role.zone||!role.roleId||role.name.length>64||role.area.length>100){
          log('exchange','未能读取腾讯返回的区服或角色，请重新选择',2);return {error:'role'};
        }
        const matched=worker.matchesAccount?await worker.matchesAccount(user.clientTag):(await worker.profile())?.name===user.name;
        if(!matched){log('exchange','未能复核账号，角色未保存',2);return {error:'changed'};}
        user.role={label:role.area+' · '+role.name,zone:role.zone,roleId:role.roleId,name:role.name};
        log('exchange','已选择 '+user.role.label+' · 抽宝箱将使用此角色');
        return {message:'已记住区服和角色，未扣聚豆'};
      }
      const syncLedger=async ()=>{
        const entries=await worker.ledger(action==='exchange');
        if(!entries.length)return {message:'最近一页没有限定忍者宝箱记录'};
        const used=new Set();
        for(const e of entries){
          const ts=Date.parse(e.time.replace(' ','T')+'+08:00');
          if(!Number.isFinite(ts)||Date.now()-ts>7*86400000)continue;
          const iso=new Date(ts).toISOString();
          const base='兑换成功：限定忍者宝箱，消耗 '+e.cost+' 聚豆';
          const detail=(e.prize?' · '+e.prize:'')+(e.area?' · '+e.area:'');
          const candidates=state.logs.filter(l=>!used.has(l)&&l[0]===id&&l[1]===iso&&l[2]==='exchange'&&l[4].startsWith(base));
          const old=candidates.find(l=>l[4]===base+detail)||candidates.find(l=>l[4]===base);
          const row=old||[id,iso,'exchange','1',base+detail];
          if(!old)state.logs.push(row);
          else if(detail)row[4]=base+detail;
          used.add(row);

        }
        state.logs.sort((a,b)=>b[1].localeCompare(a[1]));
        const last=state.logs.find(l=>l[0]===id&&l[2]==='exchange'&&l[4].startsWith('兑换成功：限定忍者宝箱'));
        if(last)user.lastDraw=last[4].split(' · ').slice(1).join(' · ');
        save();
        return {message:'已核对最近一页宝箱记录'};
      };
      if(action==='ledger')return await syncLedger();
      if(action==='exchange'){
        if(!user.goods)return {error:'disabled'};
        if(!Number.isInteger(profile.balance)||profile.balance<10)return {error:'balance'};
        if(!user.role?.roleId||!user.role.zone||!user.role.name)return {error:'role'};
        const today=day();
        await syncLedger();
        const count=drawsToday(id,today);
        if(count>=10)return {message:'今天已经抽满 10 次'};
        if(user.pendingDraw?.day===today&&count<=user.pendingDraw.before){
          return {error:'uncertain',message:'上次抽奖仍待核对，未再扣豆。请先同步明细'};
        }
        const limit=Math.min(10-count,Math.floor(profile.balance/10));
        let done=0,expected=profile.balance;
        const stop=message=>{
          const text='本次已核实 '+done+' 次 · '+message;
          log('exchange',text,2);
          return {error:'uncertain',message:text};
        };
        while(done<limit){
          if(day()!==today||drawsToday(id,today)!==count+done)return stop('日期或次数变化，已停止');
          await worker.load();
          const fresh=await worker.profile();
          if(fresh?.name!==user.name||fresh.balance!==expected)return stop('账号或余额变化，已停止');
          if((await worker.catalog())?.cost!==10)return stop('商品或价格变化，已停止');
          user.pendingDraw={day:today,before:count+done};save();
          try{
            const result=await worker.exchange(user.role,user.name,expected,today);
            if(result?.error==='changed'||result?.error==='rejected'){
              delete user.pendingDraw;
              return stop(result.error==='changed'?'信息已变化，未提交':'腾讯未接受抽奖，请核对角色和活动资格');
            }
            if(!result?.submitted)return stop('结果待核对，未重复提交');
            await syncLedger();
            if(drawsToday(id,today)!==count+done+1)return stop('明细未匹配，已停止，请同步明细');
            done++;expected-=10;user.balance=expected;
            delete user.pendingDraw;save();
          }catch(_){return stop('结果待核对，未重复提交，请同步明细');}
        }
        const message='抽取 '+done+' 次，消耗 '+(10*done)+' 聚豆 · 今日 '+(count+done)+'/10';
        log('exchange',message);
        return {message};
      }
      const run=action==='run',names=steps.filter((_,i)=>i!==2&&user.steps[i]);
      if(run && !names.length)return {error:'empty'};
      const updateTasks=list=>{
        user.taskStats={day:day(),total:list.length,received:list.filter(t=>t.state==='已领取').length,
          available:list.filter(t=>t.claimable).length,video:list.find(t=>t.name==='浏览视频')?.state};
        save();
      };
      const eligible=[];
      const finish=async outcome=>{
        const startingBalance=user.balance;
        let count=0,unknown=0;
        if(user.steps[3]){
          let list=await worker.taskList();
          const targets=[...new Set(list.filter(t=>t.claimable).map(t=>t.id))];
          if(!targets.length)log('task','返回 '+list.length+' 项任务，当前没有可领取的奖励');
          for(const key of targets){
            const item=list.find(t=>t.id===key && t.claimable);
            if(!item)continue;
            if(!await worker.claim(key)){
              unknown++;log('task',item.name+' · 状态变化，未提交',2);continue;
            }
            list=await worker.taskList();
            if(list.some(t=>t.id===key && t.state==='已领取')){
              count++;log('task',item.name+' · 已领取');
            }else{
              unknown++;log('task',item.name+' · 结果待核对，未重复提交',2);
            }
          }
          updateTasks(list);
        }
        if(user.steps[3] || eligible.length){
          await worker.load();
          const fresh=await worker.profile();
          if(fresh?.name!==user.name)return {error:'changed'};
          if(fresh.balance!=null){user.balance=fresh.balance;save();}
        }
        if(unknown && !outcome.error)outcome.error='uncertain';
        if(user.steps[3])outcome.message+=' · 任务领奖 '+count+' 项'+(unknown?'，待核对 '+unknown+' 项':'');
        if(Number.isFinite(startingBalance) && user.balance>startingBalance){
          const delta='聚豆余额增加 '+(user.balance-startingBalance);
          log('account',delta);outcome.message+=' · '+delta;
        }
        return outcome;
      };
      const result=await runSign(run && user.steps[0]?'sign':'query',a=>worker.calendar(a));
      if(result?.error || typeof result?.signed!=='boolean'){
        const error=result?.error||'format';
        const stage=result?.stage==='submit'?'提交签到':result?.stage==='verify'?'签到复查':'查询日历';
        if(!result?.verified)verified.delete(id);
        if(error==='login'){verified.delete(id);user.auth='login';}
        else if(result?.verified){verified.add(id);await rememberVerified();}
        const detail=error==='rejected' && result.code==='-1'
          ? '活动接口返回失败'+(result.message?' · '+result.message:'')
          : result?.message || ({busy:'活动服务请求受限，请稍后再试',login:'登录已失效，请重新授权',changed:'账号或日期发生变化',
          network:'连接道聚城失败',sdk:'腾讯组件未就绪',timeout:'请求超时',rejected:'腾讯未接受请求',format:'未识别返回格式',
          uncertain:'结果未确认，未重复提交'})[error]||'请求未完成';
        const message=stage+' · '+detail+(error==='login'?' · 请点击重新授权':'')+(result?.code?'（'+result.code+'）':'')+(result?.verified?' · 登录有效，复查显示今天未签到':'');
        log('sign',native?'客户端 · '+message:message,3);
        const outcome={error,message,selected:id};
        if(run && result.verified && error==='rejected'){
          if(user.steps[1])log('sign_rules','复查未签到，跳过累计奖励',2);
          return await finish(outcome);
        }
        return outcome;
      }
      verified.add(id);user.auth='valid';await rememberVerified();
      const reason={skipped:'已跳过提交',submitted:'本次签到成功',already:'腾讯提示已签，复查确认',verified:'复查确认，未重复提交'}[result.signOutcome];
      const text=(result.signed?'今日已签到':'今日未签到')+' · 本月 '+result.days+' 天'+(reason?' · '+reason:'');
      user.progress={month:result.today.slice(0,7),days:result.days,next:result.next};
      log('sign',native?'客户端 · '+text:text);
      if(!run){
        if(native && action==='query'){
          try{updateTasks(await worker.taskList());}
          catch(e){
            if(e.message==='closed')throw e;
            user.taskStats=null;log('task','任务列表未能同步，签到日历已更新',2);
          }
        }
        return {message:text,selected:id};
      }
      const month=result.today.slice(0,7);
      if(user.steps[1] && result.signed){
        for(const [n,flow] of grants)if(result.days>=n)eligible.push([flow,month,'sign_rules','累计 '+n+' 天奖励']);
        if(result.days===new Date(Date.UTC(+month.slice(0,4),+month.slice(-2),0)).getUTCDate())
          eligible.push([881740,month,'sign_rules','全勤奖励']);
      }

      if(!result.signed && (user.steps[1]))log('sign_rules','今日尚未签到，跳过签到奖励',2);
      for(const [flow,date,kind,title] of eligible){
        if(user.claimed[flow]===date)continue;
        if(day()!==result.today || (await worker.profile())?.name!==user.name)return {error:'changed'};
        const reward=await worker.calendar('reward-'+flow);
        if(!reward.submitted){
          if(reward.error==='rejected' && /已经?领取|已领过|已抽过|已经抽过/.test(reward.message||'')){
            user.claimed[flow]=date;log(kind,title+' · 已领取，跳过');continue;
          }
          log(kind,title+' · '+(reward.message||'未确认领取，已停止'),2);
          const outcome={error:reward.error||'uncertain',message:title+' · '+(reward.message||'待核对')};
          if(reward.error==='rejected')return await finish(outcome);
          return outcome;
        }
        user.claimed[flow]=date;log(kind,title+' · 腾讯已返回成功');
      }
      return await finish({message:text});
    }catch(e){
      const code=['timeout','closed','product','login','page','changed','format','busy','quota'].includes(e.message)?e.message:'network';
      return code==='closed'?{cancelled:true}:{error:code};
    }finally{
      busy=false;worker?.close();
    }
  };
}
module.exports=createCheckin;
