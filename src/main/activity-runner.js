'use strict';
module.exports=function createActivityRunner({games,guests,rounds,activities,visibilityControllers,activeGuest,visibleGuests,recording,log}){
  function officialGuest(guest) {
  try {
    const url = new URL(guest.getURL());
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
    if (url.hostname === 'minigame.qq.com') {
      return url.pathname.replace(/\/$/, '') === '/plat/social_hall/app_frame' &&
        url.searchParams.get('appid') === '10190';
    }
    return url.hostname === 'game.huoying.qq.com' || url.hostname === 'huoying.qq.com';
  } catch (_) { return false; }
}

  async function runActivity(win,id,options,scheduled=false){
      if(!games.has(win))throw Error('请在游戏窗口操作');
      const guest=[...(guests.get(win)||[])].find(item=>item.id===id&&!item.isDestroyed());
      if(!guest)throw Error('请先选择游戏标签');
      if(options.action==='stop'){rounds.cancel(guest);return;}
      if(options.action!=='auto'||!['beast','fox'].includes(options.kind))throw Error('不支持的活动');
      const controller=visibilityControllers.get(guest);
      const binding=activities.bindings.get(controller);
      const {action,kind,token}=options;
      if(!binding||binding.token!==token)throw Error('请重新打开当前角色的活动页');
      const due=()=>kind==='fox'?activities.canFox(binding,Date.now()):activities.canCapture(binding,Date.now());
      if(scheduled&&!due())return;
      if(binding.gvg?.attempt||binding.gvg?.request){
        throw Error('正在检查忍战或确认进场，请稍后再试');
      }
      if(rounds.jobs.has(guest))throw Error('已有活动正在进行');

      // Native fox entry targets the selected webview, even when another app has focus.
      const nativeFox=kind==='fox' && options.retreat!==true;
      const selected=()=>visibleGuests.get(win)===id && (nativeFox
        ? win.isVisible()&&!win.isMinimized() : activeGuest()===id);
      const invalidReason=()=>{
        if(guest.isDestroyed()||win.isDestroyed())return '游戏窗口已关闭';
        if(recording(guest))return '正在录制操作，活动已停止';
        if(!selected())return '游戏标签不在前台，活动已停止';
        if(visibilityControllers.get(guest)!==controller||activities.bindings.get(controller)!==binding||binding.token!==token)return '角色或活动配置已切换，活动已停止';
        if(!controller.loginConfirmed||!controller.hasAuthenticatedPlayer()||!officialGuest(guest))return '游戏页面或登录状态已改变，活动已停止';
        if(binding.coordinator.peerBusy())return '同角色的其他标签正在执行任务，活动已停止';
        if(binding.coordinator.dailyBusy()||controller.trusteeship?.active||activities.busy(controller,Date.now()))return '日常、托管或其他任务已占用角色，活动已停止';
        return '';
      };
      const valid=()=>!invalidReason();
      if(scheduled){
        if(!selected())throw Error('等待角色标签切到前台');
        if(binding.coordinator.request(5000)){
          binding.retrySoon=true;
          throw Error('等待本项日常完成后再检查');
        }
        if(!valid())throw Error('等待角色空闲，检查日常、托管和其他活动');
      }
      if(scheduled&&kind==='beast'){
        const check=()=>{if(!valid()||rounds.jobs.has(guest)||binding.gvg?.request||binding.gvg?.attempt)throw Error('等待前台角色空闲');};
        const state=await require('./boss-entry').adapter(controller,'beast',check)('state');
        check();
        if(state!=='open'&&!/^inside:[1-9]\d*$/.test(state)){
          throw Error(state==='closed'?'尚未开放，稍后再检查':state==='missing'?'活动接口未加载，请刷新游戏':'等待角色空闲或活动状态更新');
        }
        if(!activities.canCapture(binding,Date.now()))return;
      }
      if(!valid())throw Error('请保持游戏在前台，先停止日常或托管');
      const notify=message=>{
        const key=kind==='fox'?'fox':'capture';
        if(scheduled&&message==='正在检查九尾入侵')return;
        if(activities.bindings.get(controller)!==binding||binding.token!==token)return;
        binding.record(kind==='fox'?'九尾':'通灵兽',message);
        if(kind==='fox'&&message.startsWith('已进入九尾'))binding.coordinator.entered();
        binding[key+'Status']=message;
        binding[key+'Result']=message;
        if(!scheduled||binding[key+'Last']!==message)log('限时任务 '+kind+'：'+message);
        binding[key+'Last']=message;
        if(!win.isDestroyed())win.webContents.send('activity-round-status',id,message,rounds.jobs.has(guest));
      };
      const cancelBattle=()=>rounds.cancel(guest);
      try{
        if(action==='auto')win.on('resize',cancelBattle);
        const reserve=()=>{
          if(!valid())throw Error('角色或配置已变化');
          return kind==='fox'?activities.reserveFox(binding,scheduled):activities.reserveCapture(binding,scheduled);
        };
        const result=await rounds.run({visual:!scheduled&&binding.value.visual===true,reserve,guest,controller,valid,invalidReason,kind,notify,retreat:options.retreat===true});
        if(!scheduled||kind!=='fox'||!['当前角色忙，已跳过','九尾尚未开放，已跳过'].includes(result))notify(result);
        else binding[kind==='fox'?'foxStatus':'captureStatus']=result;
      }catch(error){notify(error.message);}
      finally{win.removeListener('resize',cancelBattle);}
  }
  return runActivity;
};
