package {
 import flash.utils.setTimeout;import flash.utils.getDefinitionByName;import flash.utils.getQualifiedClassName;import flash.utils.Dictionary;import flash.display.DisplayObject;import flash.display.DisplayObjectContainer;import flash.events.MouseEvent;import flash.geom.Point;
 public class EasyWanted {
  private static var session:String="";private static var battle:Object;private static var listener:Function;private static var command:Object;private static var done:Function;private static var commandState:String="idle";
  private static var entered:Boolean=false;private static var battleOwned:Boolean=false;private static var engaged:Boolean=false;private static var autoRequested:Boolean=false;private static var speedRequested:Boolean=false;private static var failed:String="";private static var clicked:Dictionary=new Dictionary(true);
  private static var readyRequested:Boolean=false;private static var readyCommand:Object;private static var readyDone:Function;private static var targetNpc:int=0;private static var targetTask:int=0;private static var battles:int=0;private static var movementOwned:Boolean=false;private static var managerScene:int=0;private static var managerNpc:int=0;private static var baselineReward:Object;private static var rewardAllowed:Boolean=false;
  private static function lookup(n:String):Class {try{return getDefinitionByName(n) as Class;}catch(e:Error){}var plugin:String="";if(n.indexOf("com.tencent.morefun.naruto.plugin.battle.")==0)plugin="BATTLE";else if(n.indexOf("com.tencent.morefun.naruto.plugin.prewar.")==0)plugin="PREWAR";else if(n.indexOf("com.tencent.morefun.naruto.plugin.ai.")==0)plugin="AI";else if(n.indexOf("com.tencent.morefun.naruto.plugin.team.")==0)plugin="TEAM";if(plugin!="")try{var defs:Class=getDefinitionByName("def.PluginDef") as Class;var info:Object=app().getPluginInfo(defs[plugin]);if(info && info.domain.hasDefinition(n))return info.domain.getDefinition(n) as Class;}catch(missing:Error){}return null;}
  private static function cls(n:String):Class {var c:Class=lookup(n);if(!c)throw new Error("游戏类未加载："+n);return c;}
  private static function app():Object{return cls("base.ApplicationData")["singleton"];}
  private static function model(k:String):Object{return app().getModel(cls("def.ModelDef")[k]);}
  private static function tasks():Object{return model("TASK");}
  private static function boxes():Class{return cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");}
  private static function box(name:String):Object{return boxes()["getBoxByName"](name);}
  private static function json(o:Object):String{return cls("JSON")["stringify"](o);}
  private static var practice:Boolean=false;
  private static var practiceActivity:String="";
  private static var practiceSearching:Boolean=false;
  private static var practiceMapTransfer:Boolean=false;
  private static var practiceRoof:Boolean=false;
  private static var roofContactSent:Boolean=false;
  private static const ROOF_APPROACH_DISTANCE:int=65;
  private static var targetUsesListId:Boolean=false;
  private static function taskRows():Array {
   return tasks().getTaskInfosByType(cls("task.defs.TaskTypeDef")[practice ? "PRACTICE" : "WANTED"]);
  }
  private static function remaining():int {
   return practice ? tasks().getPraticeRemainderNum() : tasks().wantedRemainderNum;
  }
  private static function task(id:int):Object {for each(var t:Object in taskRows())if(t.id==id)return t;return null;}
  private static function queryPractice(token:String):void {
   practiceActivity="pending";
   var protocol:int=cls("def.ProtocolCmdDef")["CMD_ACTIVITY_WEEK_ACT_QUERY"];
   var request:Class=cls("serverProto.inc.EmptyMessage");
   var response:Class=cls("serverProto.activity.ProtoWeekActQueryRsp");
   cls("base.ProtocalUtil")["instance"].sendMessageAndRsp(protocol,new request(),response,function(packet:Object):void {
    if(session!=token)return;
    try {
     var reply:Object=packet.serverMessage;
     if(packet.error || !reply || !reply.ret || reply.ret.code!=0){practiceActivity="error";return;}
     practiceActivity="closed";
     if(app().selfInfo.level<30 || reply.currTime<reply.beginTime || reply.currTime>=reply.endTime)return;
     for each(var entry:Object in reply.weekActInfo)if(entry.id==2){practiceActivity="open";break;}
    }catch(error:Error){practiceActivity="error";}
   },null,false,2);
  }
  private static var fightRequested:Boolean=false;private static var targetScene:int=0;private static var resolvedNpc:int=0;
  private static function targetMatches():Boolean {
   if(!battle || battle.isWatch || battle.type!=cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_NPC"])return false;
   // Href targets may use a list ID, while the fight request uses the resolved NPC configuration ID.
   return int(battle.id)==targetNpc || int(battle.clientId)==targetNpc || (resolvedNpc>0 && (int(battle.id)==resolvedNpc || int(battle.clientId)==resolvedNpc));
  }
  private static function resolveLiveNpc():Object {
   var npcs:Object=app().getModel("npc.NpcModel");if(!npcs)return null;
   var npc:Object=npcs.getNpc(targetNpc);targetUsesListId=false;
   if(!npc && ("getNpcByListId" in npcs)){
    npc=npcs.getNpcByListId(targetNpc);targetUsesListId=Boolean(npc);
   }
   if(npc && ("getCfg" in npc) && npc.getCfg())resolvedNpc=int(npc.getCfg().id);
   return npc;
  }
  private static function resolveTarget():String {
   var scene:Object=app().globelInfo;
   if(int(scene.sceneId)!=targetScene || (!practice && scene.sceneToId && int(scene.sceneToId)!=targetScene))return "";
   return resolveLiveNpc() ? "ready" : "waiting";
  }
  private static function roofContactBlocker():String {
   var self:Object=app().selfInfo;
   if(int(app().globelInfo.sceneId)!=targetScene)return "尚未到目标地图";
   if(self.state && (!self.state.getFlagByName("ACTION_CAN_WALK") ||
    self.state.getFlagByName("BASE_JUMPING")))return "角色仍不可移动或正在攀爬";
   var npc:Object=resolveLiveNpc();
   if(!npc || (("isInViewPoint" in npc) && !npc.isInViewPoint))return "鸣人尚未进入视野";
   var selfPoint:Point=self.getPosition();
   var npcPoint:Point=new Point(npc.x,npc.y);
   var distance:Number=Point.distance(selfPoint,npcPoint);
   if(distance>ROOF_APPROACH_DISTANCE+32)return "与鸣人相距 "+Math.round(distance);
   var blockType:Class=cls("map.commands.GetPixelBlockCommand");
   var selfBlock:Object=new blockType(selfPoint);
   var npcBlock:Object=new blockType(npcPoint);
   selfBlock.call();
   npcBlock.call();
   if(int(selfBlock.block)<0 || selfBlock.block!=npcBlock.block)
    return "角色与鸣人的地图区块分别为 "+selfBlock.block+"/"+npcBlock.block;
   return "";
  }
  private static function practiceTargetConfig():Object {
   var npcs:Object=app().getModel("npc.NpcModel");
   if(!npcs || int(app().globelInfo.sceneId)!=targetScene)return null;
   return npcs.getCfgByListId(targetNpc) || npcs.getCfg(targetNpc);
  }
  private static function ownBattle():Boolean{return entered && battleOwned && battle && !battle.isWatch && battle.type==cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_NPC"];}
  private static function clearCommand():void {if(command && done!=null){command.removeEventListener("finish",done);command.removeEventListener("faild",done);}command=null;done=null;}
  private static function currentFormation():Object {
   var m:Object=model("NINJA_SELF");
   if(!m || !("getFormation" in m))return null;
   return m.getFormation(0);
  }
  private static function issue(c:Object,formationIndex:int=-1):String {clearCommand();command=c;commandState="pending";
   var previousIndex:int=-1;var formationState:Object;
   if(formationIndex>=0){formationState=currentFormation();if(formationState){previousIndex=int(formationState.formationIndex);formationState.formationIndex=formationIndex;}}
   done=function(e:Object):void{if(formationIndex>=0){var current:Object=currentFormation();if(current){if(e.type=="finish" && (!("errorCode" in command) || !command.errorCode) && (!("ecode" in command) || !command.ecode))current.formationIndex=formationIndex;else if(previousIndex>=0)current.formationIndex=previousIndex;}}if(e.type!="finish" && teamRequested && teamId=="" && !model("TEAM").isJoined){model("TEAM").removeEventListener("update",teamWatcher);model("BATTLE").removeEventListener("update",teamWatcher);teamWatcher=null;teamRequested=false;cleanupPending=false;}commandState=e.type=="finish" && (!("errorCode" in command) || !command.errorCode)?"ok":"failed";clearCommand();};command.addEventListener("finish",done);command.addEventListener("faild",done);try{command.call();}catch(switchError:Error){if(formationIndex>=0 && previousIndex>=0){var old:Object=currentFormation();if(old)old.formationIndex=previousIndex;}clearCommand();throw switchError;}return json({status:commandState});}
  private static function hide(name:String):void {if(boxes()["isShowingByName"](name))boxes()["hideBoxByName"](name);}
  private static function stop():void {if(teamRequested){cleanupPending=true;cleanupTick();}session="";groupTeamId="";entered=false;clearReady();clearCommand();if(battle && listener!=null)battle.removeEventListener("update",listener);battle=null;listener=null;if(movementOwned && !app().selfInfo.isBattling){var c:Class=cls("player.commands.StopCrossSceneCommand");new c().call();c=cls("player.commands.StopSelfMoveCommand");new c().call();}movementOwned=false;targetTask=0;}
  private static function ui():void {
   if(entered && !app().selfInfo.isBattling){var confirm:Object=box("WantedNpcConfirm");var current:Object=task(targetTask);if(confirm && confirm.isShow && !clicked[confirm] && int(app().globelInfo.sceneId)==targetScene && current && current.state==cls("task.defs.TaskStateDef")["RECEIVED"]){clicked[confirm]=true;fightRequested=true;confirm["AI__clickFightBtn"]();}}
   if(rewardAllowed){var reward:Object=box("ItemIconBox");if(reward && reward!==baselineReward && reward.isShow && !clicked[reward] && ("AI__clickBtn" in reward)){clicked[reward]=true;reward["AI__clickBtn"]();}}
  }
  private static function setManager(t:Object):void {var link:String=cls("task.commands.HrefEventCommand")["DATA_WANTED_NPC"];var parts:Array=link.split(",");managerScene=int(parts[1]);managerNpc=int(parts[2]);if(t && t.cfg && t.cfg.receiveNpcSceneId>0 && t.cfg.receiveNpcId>0){managerScene=t.cfg.receiveNpcSceneId;managerNpc=t.cfg.receiveNpcId;}}
  private static function nearManager():Boolean {if(app().globelInfo.sceneId!=managerScene || !boxes()["isShowingByName"]("WantedNpcDialog"))return false;var npcs:Object=app().getModel("npc.NpcModel");var npc:Object=npcs?npcs.getNpc(managerNpc):null;if(!npc)return false;var p:Object=app().selfInfo.getPosition();var dx:Number=p.x-npc.x;var dy:Number=p.y-npc.y;return dx*dx+dy*dy<=22500;}
  private static var teamRequested:Boolean=false;private static var teamId:String="";private static var teamWatcher:Function;private static var cleanupPending:Boolean=false;private static var exitSent:Boolean=false;
  private static var groupTeamId:String="";
  private static function captainWithTeammates(team:Object):Boolean {
   return team && team.isJoined && team.isCaptain && team.id && team.members && team.members.length>=2;
  }
  private static function cleanupTick():void {watchTeam();if(cleanupPending)setTimeout(cleanupTick,500);}
  private static function watchTeam():void {
   var tm:Object=model("TEAM");if(tm.isJoined && teamRequested && teamId=="")teamId=String(tm.id);
   if(!cleanupPending)return;
   if(!tm.isJoined && teamId!=""){
    tm.removeEventListener("update",teamWatcher);model("BATTLE").removeEventListener("update",teamWatcher);teamWatcher=null;teamRequested=false;teamId="";cleanupPending=false;exitSent=false;return;
   }
   if(tm.isJoined && teamRequested && String(tm.id)==teamId && !app().selfInfo.isBattling && !exitSent){exitSent=true;var c:Class=cls("team.cmd.RequestExitTeamCommand");new c().call();}
  }
  public static function install():void{}
  private static function clearReady():void {if(readyCommand && readyDone!=null){readyCommand.removeEventListener("finish",readyDone);readyCommand.removeEventListener("faild",readyDone);}readyCommand=null;readyDone=null;}
  private static function ready():void {
   if(readyRequested || !ownBattle())return;
   var prewar:Object=app().getModel(cls("def.ModelDef")["PREWAR"]);if(!prewar)return;
   var player:Object=null;for each(var row:Object in prewar.prewarPlayers)if(row.isSelf){player=row;break;}
   if(!player || !player.formationInfo)return;
   var status:Class=cls("com.tencent.morefun.naruto.plugin.prewar.def.StatusDef");
   if(player.status==status["READY"]){readyRequested=true;return;}
   if(!player.formationInfo.arranges || player.formationInfo.arranges.length==0){failed="请先指定至少一名上阵忍者，已停止";return;}
   readyRequested=true;var c:Class=cls("battle.command.PrewarReadyAckCommand");readyCommand=new c();
   readyDone=function(e:Object):void{if(e.type=="finish")player.status=status["READY"];else failed="通缉任务开战失败，已停止";clearReady();};
   readyCommand.addEventListener("finish",readyDone);readyCommand.addEventListener("faild",readyDone);readyCommand.call();
  }
  private static function click(button:Object):Boolean {
   if(!button || !button.visible || !button.mouseEnabled || (("enabled" in button) && !button.enabled) || !button.willTrigger(MouseEvent.CLICK))return false;
   if(clicked[button])return true;
   clicked[button]=true;button.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));return true;
  }
  private static function maintain():void {
   if(!entered)return;

   var layers:Class=cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
   var layer:DisplayObject=layers["singleton"].findLayerByName("fightUI") as DisplayObject;
   // Battle results live in fightUI; task rewards are separate managed boxes.
   var root:DisplayObject=layer;
   var stack:Array=[root];var seen:Dictionary=new Dictionary();var checked:int=0;
   while(stack.length>0 && checked++<600){
    var item:DisplayObject=stack.pop() as DisplayObject;
    if(!item || !item.visible || item.alpha<=0 || seen[item])continue;
    seen[item]=true;var name:String=getQualifiedClassName(item);var ui:Object=item;
    if(ownBattle() && name=="com.tencent.morefun.naruto.plugin.battle.view::FightOverView"){
     if(ui.view && ui.view.ui)stack.push(ui.view.ui);
    }
    if(ownBattle() && name=="ui.battle::FightLoseUI")failed="本次挑战战败，已停止";
    if(ownBattle() && (name=="ui.battle::FightWinUI" || name=="ui.battle::FightLoseUI")){
     if(!click(ui.defaultOkButton))click(ui.okButton);
    }
    var group:DisplayObjectContainer=item as DisplayObjectContainer;
    if(group)for(var i:int=0;i<group.numChildren;i++)stack.push(group.getChildAt(i));
   }
   if(!ownBattle())return;
   engaged=true;
   var bd:Class=cls("com.tencent.morefun.naruto.plugin.battle.data.BattleData");
   var data:Object=bd["singleton"];var c:Class;
   // Acknowledge only the prewar belonging to the current wanted target.
   if(data.fightState==bd["FIGHT_STATE_PREWAR_OPTION"]){ready();return;}
   if(data.fightState!=bd["FIGHT_STATE_FIGHTING"])return;
   var types:Class=cls("com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup");
   if(!autoRequested && types["isEnableAutoType"](battle.type)){
    autoRequested=true;if(!types["getAutoStatus"](battle.type)){c=cls("com.tencent.morefun.naruto.plugin.battle.command.RequestAutoFightCommand");new c().call();}
   }
   if(!speedRequested && types["isEnableSpeedType"](battle.type)){
    speedRequested=true;if(!data.isSpeedUp){c=cls("com.tencent.morefun.naruto.plugin.battle.command.SendSpeedMessageCommand");new c(1).call();}
   }
  }


  private static function snapshot():String {
   watchTeam();if(failed==""){maintain();if(failed=="")ui();}var a:Object=app();var self:Object=a.selfInfo;var current:int=int(a.globelInfo.sceneId);var cfg:Object=cls("world.SceneConfig")["getSceneInfo"](current);if(!cfg)return json({status:"loading"});
   var list:Array=[];var defs:Class=cls("task.defs.TaskStateDef");
   for each(var t:Object in taskRows()){
    var state:String="other";if(t.state==defs["RECEIVE_ABLE"])state="available";else if(t.state==defs["RECEIVED"])state="active";else if(t.state==defs["COMMIT_ABLE"])state="reward";else if(t.state==defs["FAILED"])state="failed";
    list.push({id:t.id,state:state,name:t.cfg?t.cfg.name:"",cost:t.cfg?t.cfg.receiveDeductYuanbao:0,level:t.cfg?t.cfg.needLevel:0});
   }
   var p:Object=self.getPosition();var reward:Object=box("ItemIconBox");var joined:Boolean=model("TEAM") && model("TEAM").isJoined;
   var targetStatus:String="";
   var roofBlocker:String="";
   // The player can already be in the destination while a portal subcommand
   // still holds the cross-map completion event. Start the local stage from the actual scene.
   if(practiceMapTransfer && current==targetScene){
    practiceMapTransfer=false;
    clearCommand();
    commandState="ok";
   }
   if(entered && !engaged && !fightRequested && !self.isBattling){
    targetStatus=resolveTarget();
    if(practiceRoof && !roofContactSent && targetStatus=="ready"){
     roofBlocker=roofContactBlocker();
     if(roofBlocker=="")targetStatus="roof-ready";
    }
    if(practiceSearching){
     if(targetStatus=="ready")targetStatus="approach";
     else if(targetStatus=="waiting")targetStatus=practiceTargetConfig() ? "location" : "on-map";
    }
   }
   var walkable:Boolean=!self.state || self.state.getFlagByName("ACTION_CAN_WALK");
   return json({status:"ok",command:commandState,remaining:remaining(),activity:practiceActivity,tasks:list,level:self.level,battles:battles,engaged:engaged,targetStatus:targetStatus,targetNpc:targetNpc,roofBlocker:roofBlocker,busy:Boolean(self.isBattling || self.isInDungeon || self.isEscort || a.isFightLock),walkable:walkable,moving:a.globelInfo.sceneToId!=0 && a.globelInfo.sceneToId!=current,scene:current,x:p.x,y:p.y,village:String(cfg.name).indexOf("木叶村")==0,managerReady:!practice && nearManager(),uiBusy:Boolean(reward && reward.isShow),failed:failed,joined:joined,groupReady:groupTeamId!="",teamReady:joined && teamRequested && String(model("TEAM").id)==teamId && model("TEAM").members && model("TEAM").members.length==1 && !model("TEAM").allowAutoJoin,blockedReason:groupTeamId=="" && joined && (!teamRequested || String(model("TEAM").id)!=teamId || !model("TEAM").members || model("TEAM").members.length!=1)?"队伍状态发生变化，已停止":""});
  }
  private static var trustLoading:Boolean=false;private static var trustToken:String="";private static var trustStatus:String="pending";private static var trustMessage:String="";private static var trustCommand:Object;private static var trustDone:Function;
  private static function clearTrust():void{if(trustCommand && trustDone!=null){trustCommand.removeEventListener("finish",trustDone);trustCommand.removeEventListener("faild",trustDone);}trustCommand=null;trustDone=null;}
  private static function trustModel():Object{return app().getModel(cls("def.PluginDef")["AI"]);}
  private static function trustBlocked():Boolean{return app().selfInfo.isBattling || app().selfInfo.isInDungeon || app().selfInfo.isEscort || app().isFightLock || model("TEAM").isJoined;}
  private static function trustQuery(step:int):void {
   clearTrust();var c:Class=cls(step==0?"com.tencent.morefun.naruto.plugin.ai.cmd.GetSettingListCommand":"com.tencent.morefun.naruto.plugin.ai.cmd.QueryAIStartCommand");trustCommand=new c();
   trustDone=function(e:Object):void{
    var completed:Object=trustCommand;clearTrust();if(trustToken=="")return;try{
    if(e.type!="finish"){trustStatus="error";trustMessage="游戏拒绝进入托管，请检查托管卡和游戏内设置";return;}
    if(trustBlocked()){trustStatus="error";trustMessage="当前游戏状态不允许托管";return;}
    if(step==0){
     var setting:Object=completed.trusteeshipSettingRsp.setting;
     var m:Object=trustModel();var defs:Class=cls("ai.def.AISettingTypeDef");var enabled:Boolean=false;
     for each(var name:String in ["Award_online","Award_privilege","Award_baoju","Task_examRaid","Task_examTeam","Raids_idol","Task_dayTaskAward","Recruit_cardPackage","Recruit_beastBox","Recruit_narutoStone","Recruit_baojuBox","Raids_foison","Raids_treasure","Raids_dungeon1","Raids_dungeon2","Exchange_store","Exchange_BetShop","Exchange_black","Guild_luck","Guild_escort","Guild_money","Guild_chakra","Home_hello","Home_mission","Home_gift2","Home_tree","Home_watering","Other_autoSPA","Other_autoAI","Task_wakuang","Task_huoyueAward"]){var entry:Object=m.getSetting(defs[name]);if(entry && entry.enable)enabled=true;}
     if(!enabled){trustStatus="error";trustMessage="请先在游戏托管中设置需要执行的项目";return;}
     var store:Object=m.getSetting(defs["Exchange_store"]);
     if(store && store.enable){var types:Class=cls("rankingStore.def.StoreTypeDef");for each(var typeName:String in ["BEASTS","ARENA","GVG"]){var list:Object=store.getItemList(types[typeName]);if(list && list.length>0 && !cls("user.utils.UserUtils")["validateSecondPassword"]()){trustStatus="error";trustMessage="请先在游戏中完成二级密码验证后再进入托管";return;}}}

     if(setting.times<=0 && cls("bag.utils.BagUtils")["model"].getTotalItemNumById(10840007)<=0){trustStatus="error";trustMessage="没有托管卡，请先在游戏内领取";return;}
     trustQuery(1);return;
    }
    c=cls("ai.commands.StartAICommand");var start:Object=new c(cls("ai.def.AITypeDef")["TRUSTEESHIP"]);start.serverTime=completed.serverTime;start.call();hide("AIManageView");trustStatus="done";}catch(trustError:Error){trustStatus="error";trustMessage=trustError.toString();}
   };
   trustCommand.addEventListener("finish",trustDone);trustCommand.addEventListener("faild",trustDone);trustCommand.call();
  }
  private static function trustRun(action:String,token:String):String {
   if(action=="trustCancel"){if(token==trustToken){trustToken="";trustLoading=false;clearTrust();}return json({status:"stopped"});}
   if(action=="trustStart"){
    if(trustBlocked())return json({status:"blocked",message:"战斗、组队或押镖状态下无法进入托管"});
    trustToken=token;trustMessage="";trustStatus="pending";if(trustModel() && trustModel().isTrusteeshipping)trustStatus="done";else if(!lookup("com.tencent.morefun.naruto.plugin.ai.cmd.GetSettingListCommand")){trustLoading=true;var open:Class=cls("ai.commands.OpenAIViewCommand");new open().call();}else trustQuery(0);
   }
   if(token!=trustToken)return json({status:"stopped"});if(trustLoading && lookup("com.tencent.morefun.naruto.plugin.ai.cmd.GetSettingListCommand")){trustLoading=false;trustQuery(0);}return json({status:trustStatus,message:trustMessage});
  }
  public static function run(action:String,value:String,token:String):String {
   try {
    if(action.indexOf("trust")==0)return trustRun(action,token);
    var a:Object=app();var self:Object=a.selfInfo;var c:Class;var t:Object;var data:Object=cls("JSON")["parse"](value);var defs:Class=cls("task.defs.TaskStateDef");
    if(action=="stop"){if(token==session)stop();return json({status:"stopped"});}
    if(action=="start"){
     if(session!="" || cleanupPending || !self || self.isBattling || self.isInDungeon || self.isEscort)return json({status:"blocked",message:"请在未战斗的大地图中启动通缉任务"});
     var team:Object=model("TEAM");
     var groupMode:Boolean=data.soloTeam==="group";
     if(groupMode && !captainWithTeammates(team))return json({status:"blocked",message:"多人组队模式请提前组好队伍，并由队长启动"});
     if(!data.practice && !groupMode && team && team.isJoined)return json({status:"blocked",message:"单人通缉任务请先退出队伍"});
     var cfg:Object=cls("world.SceneConfig")["getSceneInfo"](a.globelInfo.sceneId);if(!cfg || cfg.type!=1)return json({status:"blocked"});
     session=token;failed="";battles=0;entered=false;engaged=false;targetTask=0;targetNpc=0;fightRequested=false;resolvedNpc=0;targetScene=0;movementOwned=false;rewardAllowed=false;clicked=new Dictionary(true);baselineReward=box("ItemIconBox");
     practice=data.practice===true;
     practiceActivity="";
     practiceSearching=false;
     practiceMapTransfer=false;
     practiceRoof=roofContactSent=false;
     if(practice)queryPractice(token);else setManager(null);
     groupTeamId=groupMode?String(team.id):"";
     if(!practice){c=lookup("com.tencent.morefun.naruto.plugin.ai.commands.StopAICommand");if(c)new c(cls("ai.def.AITypeDef")["WANTED"]).call();}
     battle=model("BATTLE");var keys:Class=cls("battle.def.BattleKeyDef");
     listener=function(e:Object):void {
      if(!entered)return;resolveTarget();var matching:Boolean=targetMatches();
      // PREWAR may arrive before all fight identity fields have been populated. Reject only at START.
      if(e.key==keys["PREWAR_START"] || e.key==keys["START"]){
       var requested:Boolean=!practice && fightRequested && !battle.isWatch && battle.type==cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_NPC"];
       if(!matching && !requested){if(e.key==keys["START"])failed="进入了其他战斗，通缉任务已停止（类型："+battle.type+"，战斗目标："+battle.id+"/"+battle.clientId+"，寻路目标："+targetNpc+"）";return;}
       battleOwned=true;engaged=true;autoRequested=false;speedRequested=false;
      }
      if(!ownBattle())return;if(e.key==keys["FAIL"])failed="通缉战斗请求失败，已停止";if(e.key==keys["END"]){battles++;rewardAllowed=true;if(!battle.isWin)failed="本次挑战战败，已停止";entered=false;}
     };battle.addEventListener("update",listener);c=cls("task.commands.RequestTaskListCommand");return issue(new c());
    }
    if(session=="" || token!=session)return json({status:"stopped"});
    if(groupTeamId!=""){
     var group:Object=model("TEAM");
     if(!captainWithTeammates(group) || String(group.id)!=groupTeamId)
      return json({status:"blocked",message:"多人通缉队伍或队长状态已变化，已停止"});
    }
    if(action=="state"){
     if(practice && practiceActivity!="open")return json({status:"ok",activity:practiceActivity});
     return snapshot();
    }
    if(self.isBattling || self.isInDungeon || self.isEscort)return json({status:"blocked"});
    if(practice && model("TEAM").isJoined)return json({status:"blocked",message:"追击任务请先退出队伍"});
    if(action=="prepareNavigation"){
     clearCommand();clearReady();entered=false;battleOwned=false;engaged=false;fightRequested=false;
     hide("WantedNpcDialog");hide("WantedNpcConfirm");
     c=cls("player.commands.StopCrossSceneCommand");new c().call();
     c=cls("player.commands.StopSelfMoveCommand");new c(true,true,true).call();
     commandState="ok";movementOwned=true;return json({status:"ok"});
    }
    if(action=="createTeam"){
     if(data.soloTeam!==true || groupTeamId!="" || model("TEAM").isJoined || teamRequested)return json({status:"blocked"});
     teamRequested=true;teamId="";exitSent=false;cleanupPending=false;
     teamWatcher=function(e:Object):void{watchTeam();};model("TEAM").addEventListener("update",teamWatcher);model("BATTLE").addEventListener("update",teamWatcher);
     c=cls("team.cmd.RequestCreateTeamCommand");return issue(new c("通缉任务",cls("serverProto.team.ProtoTeamType")["PROTO_TEAM_TYPE_NOMAL"],0));
    }
    if(action=="lockTeam"){
     watchTeam();if(!teamRequested || !model("TEAM").isJoined || String(model("TEAM").id)!=teamId)return json({status:"blocked"});
     c=cls("com.tencent.morefun.naruto.plugin.team.cmd.RequestUpdateTeamBaseInfoCommand");var update:Object=new c();update.allowAutoJoin=false;return issue(update);
    }
    if(action=="leaveTeam"){
     watchTeam();if(!model("TEAM").isJoined)return json({status:"ok"});if(!teamRequested || String(model("TEAM").id)!=teamId)return json({status:"blocked"});
     c=cls("team.cmd.RequestExitTeamCommand");return issue(new c());
    }
    if(action=="refresh"){c=cls("task.commands.RequestTaskListCommand");return issue(new c());}
    if(action=="formation"){if(!data.formation)return json({status:"ok"});c=cls("ninja.command.RequestSwitchFormationCommand");var cmd:Object=new c();cmd.reqIndex=int([0,1,2,5,6,7,3,4][int(data.formation)-1]);return issue(cmd,cmd.reqIndex);}
    if(action=="close"){hide("WantedNpcDialog");hide("WantedNpcConfirm");return json({status:"ok"});}
    if(action=="home"){hide("WantedNpcDialog");movementOwned=true;c=cls("player.commands.RequestGohomeCommand");return issue(new c());}
    t=task(int(data.id));if(!t || !t.cfg)return json({status:"missing"});
    if(action=="manager"){setManager(t);movementOwned=true;c=cls("task.commands.HrefEventCommand");return issue(new c("cgoto,"+managerScene+","+managerNpc));}
    if(action=="receive"){
     if(t.state!=defs["RECEIVE_ABLE"] || remaining()<=0 || t.cfg.receiveDeductYuanbao>0 || (practice && practiceActivity!="open"))return json({status:"blocked"});
     for each(var row:Object in taskRows())if(row.state==defs["RECEIVED"] || row.state==defs["COMMIT_ABLE"])return json({status:"blocked"});
     targetTask=t.id;hide("WantedNpcDialog");c=cls("task.commands.RequestReceiveTaskCommand");return issue(new c(t.id));
    }
    if(action=="reward"){if(t.state!=defs["COMMIT_ABLE"])return json({status:"blocked"});rewardAllowed=true;targetTask=t.id;c=cls("task.commands.RequestRewardTaskCommand");return issue(new c(t.id));}
    if(action=="contactPracticeRoof"){
     if(!practiceRoof || !entered || engaged || roofContactSent || t.id!=targetTask ||
      t.state!=defs["RECEIVED"])return json({status:"blocked"});
     if(roofContactBlocker()!="")return json({status:"waiting"});
     // BattleNpc contact does not complete its command. The battle listener or confirmation handles the outcome.
     clearCommand();commandState="ok";roofContactSent=true;practiceSearching=false;
     c=cls("npc.commands.ContactNpcCommand");
     new c(targetNpc,targetUsesListId).call();
     return json({status:"ok"});
    }
    if(action=="searchPractice" || action=="walkPractice"){
     if(!practiceSearching || t.id!=targetTask || t.state!=defs["RECEIVED"] || int(a.globelInfo.sceneId)!=targetScene)
      return json({status:"blocked"});
     if(action=="searchPractice"){
      c=cls("com.tencent.morefun.naruto.plugin.npc.commands.RequestNpcLocation");
      return issue(new c());
     }
     var targetCfg:Object=practiceTargetConfig();
     if(!targetCfg || int(targetCfg.id)<=0)return json({status:"missing",message:"当前地图没有找到对应追击忍者的坐标"});
     // GetNpcPosition falls back to the config's seekPoint when the NPC is not spawned.
     c=cls("player.commands.SelfMoveToNpcCommand");
     var useListId:Boolean=int(targetCfg.listId)==targetNpc;
     return issue(new c(useListId ? targetNpc : targetCfg.id,65,useListId,false));
    }
    if(action=="navigate"){
     if(t.state!=defs["RECEIVED"] || !t.cfg.conditions || !t.cfg.conditions.length)return json({status:"blocked"});
     var condition:Object=t.cfg.conditions[0];
     var link:String=String(condition.data);var parts:Array=link.split(",");
     // Practice tracker links open the activity panel. Its defeat condition carries the map and NPC IDs.
     var practiceMap:Boolean=practice && parts[0]=="openui" && (parts[1]=="48" || parts[1]=="38") && int(condition.type)==20;
     if(practiceMap){
      var destination:Array=String(condition.args).split(";");
      if(destination.length!=2 || !/^\d+$/.test(destination[0]) || !/^\d+$/.test(destination[1]))
       return json({status:"error",message:"追击任务的目标地图或忍者数据无效"});
      parts=["practiceMap",destination[0],destination[1]];
     }
     var practiceKill:Boolean=practice && parts[0]=="kill";
     if((parts[0]!="cgoto" && parts[0]!="goto" && !practiceKill && !practiceMap) || parts.length<3 || int(parts[1])<=0 || int(parts[2])<=0)return json({status:"error",message:"任务寻路目标格式未识别"});
     if(practiceKill)link=parts.slice(0,3).join(",");
     clearReady();readyRequested=false;targetTask=t.id;targetNpc=int(parts[2]);targetScene=int(parts[1]);resolvedNpc=0;fightRequested=false;entered=true;battleOwned=false;engaged=false;rewardAllowed=false;clicked=new Dictionary(true);hide("WantedNpcDialog");movementOwned=true;
     hide("WantedNpcConfirm");
     practiceSearching=practiceMap;
     // The disguised Naruto in Konoha East sits beyond a rope between walkable blocks.
     practiceRoof=practiceMap && targetScene==2015001 && (targetNpc==20990001 || targetNpc==20990016);
     roofContactSent=false;
     var targetStatus:String=resolveTarget();
     if(practiceMap && targetStatus==""){
      practiceMapTransfer=true;
      c=cls("player.commands.CrossSceneGotoNpcCommand");return issue(new c(targetScene,0));
     }
     if(targetStatus=="waiting"){commandState="waiting";return json({status:"waiting"});}
     if(practiceMap){
      practiceSearching=false;
      if(practiceRoof && roofContactBlocker()==""){commandState="ok";return json({status:"ok"});}
      c=cls("player.commands.SelfMoveToNpcCommand");
      if(practiceRoof)return issue(new c(targetNpc,ROOF_APPROACH_DISTANCE,targetUsesListId,false));
      return issue(new c(targetNpc,100,targetUsesListId,true));
     }
     c=cls("task.commands.HrefEventCommand");return issue(new c(link));
    }
    return json({status:"unsupported"});
   }catch(e:Error){return json({status:"error",message:e.toString()});}
  }
 }
}
