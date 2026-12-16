'use strict';
module.exports=function registerTasks({handle,settings,BrowserWindow,games,guests,visibilityControllers,rounds,requireMeowIdle,dialog}){
    const {KEYS}=require('../shared/core/features');
    const standalone=Object.fromEntries(['sealed-ninja','team-dungeon','abundance'].map(id=>[id,KEYS[id]]));
    function resolveGuest(event,id){
      const win=BrowserWindow.fromWebContents(event.sender);
      if(!games.has(win))throw Error('请在游戏窗口操作');
      const guest=[...(guests.get(win)||[])].find(item=>item.id===id&&!item.isDestroyed());
      const controller=guest&&visibilityControllers.get(guest);
      if(!controller)throw Error('请先选择游戏标签');
      return {win,guest,controller};
    }
    for(const [channel,key] of Object.entries(standalone)){
      handle(channel,async(event,action,id,options)=>{
        const {controller,guest}=resolveGuest(event,id);
        const service=controller[key],queue=controller.dailyQueue;
        if(action==='state')return service.state();
        if(action==='stop')return service.stop();
        if(action!=='start')throw Error('不支持的操作');
        if(!settings.get('dailyTasks'))throw Error('自动日常未开启');
        if(!controller.hasAuthenticatedPlayer())throw Error('请先进入游戏');
        requireMeowIdle(controller);
        if(rounds.jobs.has(guest))throw Error('请先停止限时活动');
        queue.timed?.assertManual();
        if(queue.active||queue.stopping)throw Error('请先停止自动日常队列');
        if(Object.values(queue.services).some(s=>s.active||s.state().stopping))throw Error('请先停止其他日常任务');
        return key==='sealedNinja'?service.start():service.start(options);
      });
    }
    handle('daily-queue', async (event, action, id, payload) => {
      if (!settings.get('dailyTasks') && !['state','stop'].includes(action)) throw new Error('自动日常未开启');
      const {win,guest,controller}=resolveGuest(event,id);
      const configurationActions=['create','select','rename','delete','template','import','forget'];
      if(!['state','save','start','resume','retry','stop','clearActivity',...configurationActions].includes(action))throw Error('不支持的操作');
      if(action==='start' && rounds.jobs.has(guest))throw Error('请先停止限时活动');
      const queue = controller.dailyQueue;
      const needsProfile=['save','start','resume','retry',...configurationActions].includes(action);
      if((action==='state' || needsProfile) && controller.dailyProfileReady)await controller.dailyProfileReady;
      if (action === 'state') return queue.state();
      if(needsProfile && !queue.profile)throw new Error('请先进入角色，自动日常配置会按角色保存');
      if(needsProfile){
        queue.checkSelection(payload?.expectedId);
        if(payload?.revision!==undefined&&queue.revision!==payload.revision)throw Error('配置已变化，请刷新后重试');
        for(const other of visibilityControllers.values()){
          const q=other.dailyQueue;
          if(q&&q!==queue&&q.profile?.key===queue.profile.key&&(q.active||q.stopping))throw Error('同一角色已在其他标签运行日常');
        }
      }
      if (configurationActions.includes(action)) return queue.configure(action,payload || {});
      if (action === 'save') return queue.save(payload?.items,payload?.trustAfter,payload?.expectedId);
      if (action === 'clearActivity') return queue.clearActivity();
      if (action === 'stop') return queue.stop();
      if (!controller.hasAuthenticatedPlayer()) throw new Error('请先进入游戏');
      requireMeowIdle(controller);
      if(rounds.jobs.has(guest))throw Error('请先停止限时活动');
      if(queue.active||queue.stopping)throw Error('队列正在运行或停止');
      queue.restore();
      const revision=queue.revision,profile=queue.profile;
      if(action!=='start'||Object.values(queue.state().results).some(r=>['stopped','interrupted','error'].includes(r))){
        const msg=action==='retry'?'只重试失败项，不启动托管':action==='resume'?'跳过本配置今日已成功项，继续其他任务':'重新执行所有勾选项';
        const answer=await dialog.showMessageBox(win,{type:'warning',message:msg+'？',detail:'请先核对游戏内结果。中断或失败的任务可能已消耗次数，重跑会从本项开头执行。',buttons:['取消','已核对，继续'],defaultId:0,cancelId:0});
        if(answer.response!==1)return queue.state();
        if(guest.isDestroyed()||queue.profile!==profile||queue.state().revision!==revision||!settings.get('dailyTasks')||!controller.hasAuthenticatedPlayer()||rounds.jobs.has(guest))throw Error('角色或任务已变化，请重试');
        requireMeowIdle(controller);
      }
      return queue.start(payload?.expectedId,action);
    });
};
