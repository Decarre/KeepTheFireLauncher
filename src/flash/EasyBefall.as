package {
 import flash.utils.getDefinitionByName;import flash.utils.getQualifiedClassName;import flash.utils.Dictionary;import flash.display.DisplayObject;import flash.display.DisplayObjectContainer;import flash.events.MouseEvent;import flash.utils.getTimer;
 public class EasyBefall {
  private static const BASE:String="com.tencent.morefun.naruto.plugin.befallDungeon.";
  private static var session:String="";private static var config:Object;private static var battle:Object;private static var listener:Function;private static var command:Object;private static var done:Function;private static var commandState:String="idle";
  private static var entered:Boolean=false;private static var battleOwned:Boolean=false;private static var engaged:Boolean=false;private static var autoRequested:Boolean=false;private static var speedRequested:Boolean=false;private static var failed:String="";private static var clicked:Dictionary=new Dictionary(true);
  private static var readyRequested:Boolean=false;private static var readyCommand:Object;private static var readyDone:Function;
  private static var loading:Boolean=false;private static var dungeons:Object;private static var selected:Object;private static var level:Object;private static var rewardSeen:Boolean=false;private static var rewardDone:Boolean=false;private static var rewardBox:Object;private static var scoreBox:Object;private static var boxDispatcher:Object;private static var boxListener:Function;private static var rewardClosedAt:int=0;private static var closingPanel:Object;
  private static function lookup(n:String):Class {try{return getDefinitionByName(n) as Class;}catch(e:Error){}var plugin:String="";if(n.indexOf("com.tencent.morefun.naruto.plugin.battle.")==0)plugin="BATTLE";else if(n.indexOf("com.tencent.morefun.naruto.plugin.prewar.")==0)plugin="PREWAR";else if(n.indexOf(BASE)==0)plugin="BEFALL_DUNGEON";if(plugin!="")try{var defs:Class=getDefinitionByName("def.PluginDef") as Class;var info:Object=app().getPluginInfo(defs[plugin]);if(info && info.domain.hasDefinition(n))return info.domain.getDefinition(n) as Class;}catch(missing:Error){}return null;}
  private static function cls(n:String):Class {var c:Class=lookup(n);if(!c)throw new Error("游戏类未加载："+n);return c;}
  private static function app():Object{return cls("base.ApplicationData")["singleton"];}
  private static function model(k:String):Object{return app().getModel(cls("def.ModelDef")[k]);}
  private static function json(o:Object):String{return cls("JSON")["stringify"](o);}
  private static function ownBattle():Boolean{return entered && battleOwned && battle && !battle.isWatch && battle.type==cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_BEFALL_DUNGEON"];}
  public static function install():void{}
  private static function clearCommand():void {if(command && done!=null){command.removeEventListener("finish",done);command.removeEventListener("faild",done);}command=null;done=null;}
  private static function currentFormation():Object {
   var m:Object=model("NINJA_SELF");
   if(!m || !("getFormation" in m))return null;
   return m.getFormation(0);
  }
  private static function issue(c:Object,list:Boolean=false,formationIndex:int=-1):String {clearCommand();command=c;commandState="pending";
   var previousIndex:int=-1;var formationState:Object;
   if(formationIndex>=0){formationState=currentFormation();if(formationState){previousIndex=int(formationState.formationIndex);formationState.formationIndex=formationIndex;}}
   done=function(e:Object):void{if(formationIndex>=0){var current:Object=currentFormation();if(current){if(e.type=="finish" && (!("errorCode" in command) || !command.errorCode) && (!("ecode" in command) || !command.ecode))current.formationIndex=formationIndex;else if(previousIndex>=0)current.formationIndex=previousIndex;}}commandState=e.type=="finish" && (!("ecode" in command) || command.ecode==0)?"ok":"failed";if(list && commandState=="ok")dungeons=command.dungeons;clearCommand();};command.addEventListener("finish",done);command.addEventListener("faild",done);try{command.call();}catch(switchError:Error){if(formationIndex>=0 && previousIndex>=0){var old:Object=currentFormation();if(old)old.formationIndex=previousIndex;}clearCommand();throw switchError;}return json({status:commandState});}
  private static function stop():void {session="";entered=false;clearReady();clearCommand();if(battle && listener!=null)battle.removeEventListener("update",listener);if(boxDispatcher && boxListener!=null)boxDispatcher.removeEventListener("boxShow",boxListener);battle=null;listener=null;boxDispatcher=null;boxListener=null;rewardBox=null;scoreBox=null;}
  private static function query():String {var c:Class=lookup(BASE+"command.BefallDungeonQueryCommand");if(!c)return json({status:"pending"});loading=false;return issue(new c(),true);}
  private static function select():void {selected=null;level=null;if(!dungeons || !dungeons.length)return;selected=dungeons[0];var now:Number=Number(app().curServerTime);if(now<selected.beginTime || now>selected.endTime){selected=null;return;}for each(var row:Object in selected.levels)if(row.unlocked && app().selfInfo.level>=row.level && (!level || row.type>level.type))level=row;}
  private static function remember(box:Object):void {if(!entered || !box)return;var n:String=getQualifiedClassName(box);if(n==BASE+"view.window::BefallDungeonAwardPanel"){rewardBox=box;rewardSeen=true;engaged=true;}if(n==BASE+"view.window::BefallDungeonScorePanel")scoreBox=box;}
  private static function rewards():void {if(!entered)return;var windows:Array=[];for each(var b:Object in cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"])windows.push(b);for each(b in windows)remember(b);if(rewardBox && rewardBox.isShow && !rewardBox.isDestroy && rewardBox.content && rewardBox.content.content_mc)click(rewardBox.content.content_mc.ok_btn);if(scoreBox && scoreBox.isShow && !scoreBox.isDestroy && scoreBox.content && scoreBox.content.content_mc)click(scoreBox.content.content_mc.ok_btn);if(rewardSeen && rewardBox && !rewardBox.isShow && !rewardBox.stage && (!scoreBox || (!scoreBox.isShow && !scoreBox.stage)) && !app().selfInfo.isBattling){if(!rewardClosedAt)rewardClosedAt=getTimer();if(getTimer()-rewardClosedAt>=1000)rewardDone=true;}else rewardClosedAt=0;}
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
   readyDone=function(e:Object):void{if(e.type=="finish")player.status=status["READY"];else failed="生存演习开战失败，已停止";clearReady();};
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
   // Battle results use the original fight UI.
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
   // Survival explicitly disables the normal prewar countdown; acknowledge our own fight once.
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


  public static function run(action:String,value:String,token:String):String {
   try {
    var self:Object=app().selfInfo;var c:Class;
    if(action=="stop"){if(token==session)stop();return json({status:"stopped"});}
    if(action=="start"){
     if(session!="" || !self || self.isBattling || self.isInDungeon || self.isEscort)return json({status:"blocked"});
     var team:Object=model("TEAM");
     if(team && team.isJoined && !team.isCaptain)return json({status:"blocked",message:"组队时请由队长启动强者降临"});
     var scene:Object=cls("world.SceneConfig")["getSceneInfo"](app().globelInfo.sceneId);if(!scene || scene.type!=1)return json({status:"blocked"});
     config=cls("JSON")["parse"](value);session=token;failed="";entered=false;engaged=false;rewardDone=false;loading=true;dungeons=null;selected=null;level=null;closingPanel=null;commandState="pending";battle=model("BATTLE");var keys:Class=cls("battle.def.BattleKeyDef");
     listener=function(e:Object):void {if(!entered || battle.type!=cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_BEFALL_DUNGEON"])return;if(e.key==keys["PREWAR_START"] || e.key==keys["START"]){battleOwned=true;engaged=true;autoRequested=false;speedRequested=false;}if(!battleOwned)return;if(e.key==keys["FAIL"])failed="战斗请求失败，已停止";if(e.key==keys["END"] && !battle.isWin)failed="本次挑战战败，已停止";};battle.addEventListener("update",listener);
     boxDispatcher=cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["dispathcer"];boxListener=function(e:Object):void {remember(e.box);};boxDispatcher.addEventListener("boxShow",boxListener);
     c=cls("befallDungeon.command.OpenBefallDungeonCommand");new c().call();return json({status:"ok"});
    }
    if(session=="" || token!=session)return json({status:"stopped"});
    if(action=="state"){
     if(loading)query();maintain();rewards();select();
     var remain:int=0;var reason:String="";if(selected)remain=selected.remainCount;if(level && self.strength<level.strength)reason="体力不足，已停止（不会自动补充体力）";
     var unavailable:String="";if(commandState=="ok" && !selected)unavailable="强者降临当前未开放";
     return json({status:"ok",loadingPlugin:loading,command:commandState,today:remain,week:remain,guildTimes:selected?selected.guild_extend_times:0,available:level!=null,blockedReason:reason,unavailableReason:unavailable,difficulty:level?level.type:0,engaged:engaged,rewardDone:rewardDone,panelClosed:!closingPanel || (!closingPanel.isShow && !closingPanel.stage),failed:failed});
    }
    if(action=="list"){entered=false;rewardSeen=false;rewardDone=false;rewardBox=null;scoreBox=null;rewardClosedAt=0;return query();}
    if(action=="closePanel"){
     if(self.isBattling)return json({status:"blocked"});var windows:Array=[];for each(var b:Object in cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"])windows.push(b);for each(b in windows)if(getQualifiedClassName(b)==BASE+"view.window::BefallDungeonChallengeWindow"){closingPanel=b;b.close();return json({status:(!b.isShow && !b.stage)?"ok":"pending"});}return json({status:"ok"});
    }
    if(self.isBattling)return json({status:"blocked"});
    team=model("TEAM");
    if(team && team.isJoined && !team.isCaptain)return json({status:"blocked",message:"组队时只有队长可以发起强者降临"});
    if(action=="formation"){if(!config.formation)return json({status:"ok"});c=cls("ninja.command.RequestSwitchFormationCommand");var cmd:Object=new c();cmd.reqIndex=int([0,1,2,5,6,7,3,4][int(config.formation)-1]);return issue(cmd,false,cmd.reqIndex);}
    if(action=="enter"){
     select();if(!selected || !level || selected.remainCount<=0 || self.strength<level.strength)return json({status:"blocked"});
     clearReady();readyRequested=false;entered=true;battleOwned=false;engaged=false;clicked=new Dictionary(true);rewardSeen=false;rewardDone=false;rewardBox=null;scoreBox=null;rewardClosedAt=0;c=cls(BASE+"command.RequestChallengeCommand");new c(selected.id,level.type).call();return json({status:"pending"});
    }
    return json({status:"unsupported"});
   }catch(e:Error){return json({status:"error",message:e.toString()});}
  }
 }
}
