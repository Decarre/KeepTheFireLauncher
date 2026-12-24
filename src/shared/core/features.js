'use strict';
const catalog=require('../daily-tasks');
const version='1.7.14';
const profileVersion=1;
const KEYS={'sealed-ninja':'sealedNinja','team-dungeon':'teamDungeon',abundance:'abundance','ninja-quiz':'ninjaQuiz',survival:'survival','ranked-battle':'rankedBattle',befall:'befall',wanted:'wanted','weekend-pursuit':'weekendPursuit',escort:'escort','arena-ranked':'arena','arena-casual':'arena','arena-first-win':'arena','double-arena':'arena'};

Object.freeze(KEYS);
const timed=[
 ['battlefield','仙界战场','fairy','battlefield'],
 ['arena','仙界竞技场','fairy','arena'],
 ['autoWar','普通忍界大战','gvg','autoWar'],
 ['autoCross','跨服忍界大战','gvg','autoCross'],
 ['beast','组织通灵兽','boss','beastCapture'],
 ['fox','九尾入侵','boss','autoFox']
].map(([id,label,service,setting])=>({id,label,service,setting}));
const features=[];
function add(id,label,capability,scope,extra={}){
 features.push(Object.freeze({id,label,capability,scope,pc:'implemented',
  ios:scope==='desktop'?'pc-only':'unverified',...extra}));
}
for(const task of catalog.tasks){
 const service=KEYS[task.type];
 if(!service)throw Error('缺少日常执行服务 '+task.type);
 add('daily.'+task.type,task.label,'game.'+service,'profile',{service});
}
for(const item of timed)add('timed.'+item.id,item.label,'game.'+item.service,'profile',
 {service:item.service,setting:item.setting});
for(const [id,label,capability,scope] of [
 ['game.trusteeship','日常结束后托管','game.trusteeship','profile'],
 ['ninja.pins','忍者置顶','game.pins','device'],
 ['shop.potions','自动购买药水','game.shop','device'],
 ['shop.exchange','商店兑换','game.shop','device'],
 ['quiz.meow','喵问答','game.quiz','device'],
 ['game.effects','战斗资源修复','game.assets','device'],
 ['sync.plans','加密配置同步','storage.webdav','device'],
 ['backup.local','本机加密备份','windows.dpapi','desktop'],
 ['desktop.windows','多开与后台帧率','windows.guest','desktop'],
 ['desktop.dashboard','角色与窗口管理','windows.guest','desktop'],
 ['desktop.modules','模块管理中心','windows.modules','desktop'],
 ['desktop.diagnostics','卡顿诊断','windows.metrics','desktop'],
 ['desktop.updates','在线更新','windows.releases','desktop'],
 ['desktop.hyol','签到助手','windows.exe','desktop'],
 ['desktop.record','操作录制与回放','windows.input','desktop']
])add(id,label,capability,scope);
for(const item of timed)Object.freeze(item);
Object.freeze(timed);
const services=Object.freeze([...new Set(Object.values(KEYS))]);
Object.freeze(features);
function assess(capabilities=[]){
 const available=new Set(capabilities);
 return features.map(f=>({id:f.id,status:f.scope==='desktop'?'pc-only':
  available.has(f.capability)?'needs-test':'needs-adapter'}));
}
module.exports={version,profileVersion,features,services,timed,KEYS,assess};
