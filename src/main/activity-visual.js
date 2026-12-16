'use strict';

// Normalized 16:9 game viewport, excluding the toolbar. Require positive
// screen evidence even when the activity model supplies an attempt count.
function recognize({width,height,data},remaining){
 if(width!==1440||height!==810||data.length!==width*height*4)return 'unknown';
 function count(x,y,w,h,test){
  let n=0;
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
   const k=4*(width*j+i);
   if(test(data[k+2],data[k+1],data[k]))n++;
  }
  return n;
 }
 const gold=(r,g,b)=>r>150&&g>110&&b<r-42;
 const red=(r,g,b)=>r>135&&g<85&&b<85;
 const white=(r,g,b)=>Math.min(r,g,b)>185&&Math.max(r,g,b)-Math.min(r,g,b)<35;
 const blue=(r,g,b)=>b>100&&b>r+55&&g>60;
 const ink=(r,g,b)=>Math.abs(r-28)<10&&Math.abs(g-37)<10&&Math.abs(b-51)<10;
 if(count(704,295,233,69,ink)>9500&&count(707,295,231,69,white)>1300&&
    count(870,492,99,34,blue)>1350&&count(965,272,36,36,red)>155)return 'reward';
 if(count(500,724,437,70,blue)>5500&&count(1295,745,69,55,blue)>330&&count(1339,746,24,51,white)>175){
  const panel=count(1138,639,194,51,ink);
  if(panel>8200&&count(1151,646,181,43,white)>900&&count(1170,697,52,25,blue)>560&&
     count(1261,697,54,25,blue)>530)return 'confirm';
  return panel<1000?'fight':'unknown';
 }
 if(count(882,46,110,49,gold)<1100||count(999,42,127,30,red)<350)return 'unknown';
 if([0,1,2].includes(remaining))return 'map'+remaining;
 if(count(1002,77,20,16,red)!==41)return 'unknown';
 const digit=count(993,78,9,14,red);
 if(digit===32&&count(994,82,2,6,red)>=10)return 'map0';
 if(digit===28&&count(997,81,1,8,red)===8)return 'map1';
 if(digit===21&&count(994,82,2,6,red)<=2)return 'map2';
 return 'unknown';
}
const targets={enter:[682,64],fight:[1329,770],confirm:[1197,709],reward:[917,510]};
async function autoBattle({kind,read,frame,check,click,notify,sleep,now}){
 if(!['beast','fox'].includes(kind))throw Error('活动无效');
 const initial=await read();
 const beast=kind==='beast';
 const matches=(s,battle)=>s.contextId===initial.contextId&&s.scene===initial.scene&&
  s.battling===battle&&s.fighting===battle;
 let type;
 async function observe(){
  check();
  const s=await read();
  if(s.contextId!==initial.contextId||s.scene!==initial.scene)throw Error('活动地图已变化，已停止');
  if(s.fighting&&type!==undefined&&type!==s.type)throw Error('战斗类型已变化，已停止');
  const view=await frame();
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
    if(view==='fight')started=true;
    else if(started)throw Error('战斗中断或画面变化，已停止');
   }
   if(view!==previous){previous=view;since=now();}
   if(expected.includes(view)&&now()-since>=hold)return view;
   await sleep(220);
  }
  const stage={fight:'开战',confirm:'撤退提示',reward:'通灵兽奖励'};
  throw Error('无法确认'+(stage[expected[0]]||'剩余攻击次数')+'，已停止，请核对游戏画面');
 }
 async function press(view,button){
  if(await observe()!==view)throw Error('画面已变化，未点击');
  const current=await read();
  check();
  const battle=view==='fight'||view==='confirm';
  if(!matches(current,battle)||(battle&&type!==current.type))throw Error('战斗状态变化，未点击');
  click(...targets[button]);
 }
 let left=1;
 if(beast){
  const map=await waitFor(['map0','map1','map2'],5000);
  left=Number(map.slice(-1));
  if(!left)return '通灵兽剩余攻击次数为 0，未开战';
 }
 while(left>0){
  if(beast){
   notify('通灵兽剩余 '+left+' 次，准备点击头像');
   await press('map'+left,'enter');
  }else notify('等待九尾原生自动战斗，请保持当前活动在前台');
  await waitFor(['fight'],45000,3000);
  notify('已检测到持续战斗 3 秒，正在核对撤退提示');
  await press('fight','fight');
  await waitFor(['confirm'],5500);
  await press('confirm','confirm');
  if(!beast)return '已点击撤退确认，请在游戏内核对九尾奖励';
  await waitFor(['reward'],16000);
  await press('reward','reward');
  left--;
  await waitFor(['map'+left],9000);
 }
 return '已确认通灵兽奖励，剩余攻击次数为 0';
}
async function capture(guest,remaining){
 const image=await guest.capturePage();
 const size=image.getSize();
 if(image.isEmpty()||size.width<720||size.height<405||Math.abs(size.width/size.height-16/9)>.01)return 'unknown';
 const normalized=size.width===1440&&size.height===810?image:image.resize({width:1440,height:810,quality:'best'});
 return recognize({width:1440,height:810,data:normalized.toBitmap({scaleFactor:1})},remaining);
}
// Optional community mode, selected before entry. Never switch during a fight.
async function prepare(guest,check){
 const viewport=await guest.executeJavaScript('({width: innerWidth, height: innerHeight})');
 check();
 const scale=guest.getZoomFactor();
 if(!Number.isFinite(scale)||scale<=0||!Number.isInteger(viewport?.width)||!Number.isInteger(viewport.height)||
    viewport.width<720||viewport.height<405||Math.abs(viewport.width/viewport.height-16/9)>.01)
  throw Error('社区画面模式需要至少 720×405 的 16:9 游戏画面');
 function stable(){
  check();
  if(guest.getZoomFactor()!==scale)throw Error('游戏缩放已改变，已停止');
 }
 return {
  check:stable,
  async frame(){
   stable();
   const view=await capture(guest);
   stable();
   return view;
  },
  click(x,y){
   stable();
   const px=Math.round(x*viewport.width*scale/1440),py=Math.round(y*viewport.height*scale/810);
   for(const type of ['mouseDown','mouseUp'])guest.sendInputEvent({type,x:px,y:py,button:'left',clickCount:1});
   guest.sendInputEvent({type:'mouseMove',x:Math.round(viewport.width*scale*.54),y:Math.round(viewport.height*scale*.55)});
  }
 };
}
module.exports={autoBattle,capture,recognize,prepare};
