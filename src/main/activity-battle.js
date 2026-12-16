'use strict';
async function autoBattle({kind,read,control,enableAuto,autoStatus,check,pressControl,notify,sleep,now}){
 if(!['beast','fox'].includes(kind))throw Error('活动无效');
 const initial=await read();
 const beast=kind==='beast';
 const matches=(s,battle)=>s.contextId===initial.contextId&&s.scene===initial.scene&&
  s.battling===battle&&s.fighting===battle;
 let type,autoState;
 async function observe(){
  check();
  const s=await read();
  if(s.contextId!==initial.contextId||s.scene!==initial.scene)throw Error('活动地图已变化，已停止');
  if(s.fighting&&type!==undefined&&type!==s.type)throw Error('战斗类型已变化，已停止');
  if(enableAuto&&autoState==='waiting'&&matches(s,true)&&Number.isInteger(s.type)&&s.type>0){
   type=s.type;
   check();
   const result=await enableAuto(type);
   check();
   if(result==='replay')throw Error('观战或录像不能操作，已停止');
   if(result==='changed')throw Error('战斗状态已改变，未切换自动战斗');
   if(result!=='loading'){
    autoState=result;
    notify(({enabled:'游戏已开启自动战斗',requested:'已请求开启自动战斗',unsupported:'本场不支持自动战斗，继续检查撤退'})[result]||'自动战斗接口不可用，继续检查撤退');
   }
  }
  if(autoState==='requested'&&autoStatus&&matches(s,true)&&s.type===type){
   check();
   const status=await autoStatus(type);
   check();
   if(status==='changed'||status==='replay')throw Error('战斗状态已变化，已停止');
   if(status==='enabled'){
    autoState='enabled';
    notify('已确认游戏开启自动战斗');
   }
  }
  const view=await control();
  check();
  const battle=view==='fight'||view==='confirm';
  if(!matches(s,battle))return 'unknown';
  if(battle){
   if(!Number.isInteger(s.type)||s.type<=0) return 'unknown';
   type=s.type;
  }
  return view;
 }
 async function waitFor(expected,ms,hold=180){
  const end=now()+ms;
  let previous,since,started=false;
  while(now()<end){
   const view=await observe();
   if(expected.includes('fight')){
    if(view==='fight'&&autoState!=='waiting')started=true;
    else if(view==='fight'&&!started){previous=undefined;await sleep(220);continue;}
    else if(started)throw Error('战斗中断或控件变化，已停止');
   }
   if(view!==previous){previous=view;since=now();}
   if(expected.includes(view)&&now()-since>=hold)return view;
   await sleep(220);
  }
  if(expected[0].startsWith('map')){
   if(/^headBlocked[12]$/.test(previous))throw Error('剩余攻击次数 '+previous.slice(-1)+'/2，通灵兽头像控件未就绪或未绑定点击事件');
   if(previous==='countMissing')throw Error('已找到通灵兽面板，但无法读取剩余攻击次数，已停止');
   if(/^map[012]$/.test(previous))throw Error(expected.length===1&&!expected.includes(previous)?'奖励后剩余攻击次数未按预期减少，已停止':'剩余攻击次数尚未稳定，已停止');
   if(previous==='unknown')throw Error('未找到唯一可用的通灵兽面板，已停止');
  }
  if(expected[0]==='fight'&&type!==undefined)throw Error(autoState==='waiting'?'战斗未进入可操作阶段，已停止':'已检测到战斗，但未找到可用的撤退控件，已停止');
  const stage={fight:'开战',confirm:'撤退提示',reward:'通灵兽奖励'};
  throw Error('无法确认'+(stage[expected[0]]||'剩余攻击次数')+'，已停止，请核对游戏控件');
 }
 async function press(view){
  if(await observe()!==view)throw Error('控件已变化，未点击');
  const current=await read();
  check();
  const battle=view==='fight'||view==='confirm';
  if(!matches(current,battle)||(battle&&type!==current.type))throw Error('战斗状态变化，未点击');
  await pressControl(view,type??0);
 }
 let left=1;
 if(beast){
  const map=await waitFor(['map0','map1','map2'],15000);
  left=Number(map.slice(-1));
  if(!left)return '通灵兽剩余攻击次数为 0，未开战';
 }
 while(left>0){
  if(beast){
   notify('通灵兽剩余 '+left+' 次，正在触发头像控件');
   await press('map'+left);
   notify('已触发通灵兽头像，等待寻路和开战');
  }else notify('等待九尾原生自动战斗，请保持当前活动在前台');
  if(enableAuto)autoState='waiting';
  await waitFor(['fight'],45000,3000);
  if(autoState==='requested'){
   autoState='unconfirmed';
   notify('未确认自动战斗开启，不重复切换，按计划检查撤退');
  }else notify('已检测到持续战斗 3 秒，正在核对撤退提示');
  await press('fight');
  await waitFor(['confirm'],5500);
  await press('confirm');
  if(beast)notify('已触发撤退确认，等待通灵兽奖励');
  if(!beast)return '已点击撤退确认，请在游戏内核对九尾奖励';
  await waitFor(['reward'],16000);
  await press('reward');
  left--;
  await waitFor(['map'+left],9000);
 }
 return '已确认通灵兽奖励，剩余攻击次数为 0';
}
module.exports={autoBattle};
