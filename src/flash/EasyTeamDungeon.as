package {
 import flash.utils.getDefinitionByName;
 import flash.utils.getQualifiedClassName;
 import flash.utils.getTimer;
 import flash.utils.Dictionary;
 import flash.display.DisplayObject;
 import flash.display.DisplayObjectContainer;
 import flash.events.MouseEvent;
 public class EasyTeamDungeon {
  private static var session:String="";
  private static var command:Object;
  private static var done:Function;
  private static var commandState:String="idle";
  private static var battle:Object;
  private static var listener:Function;
  private static var config:Object;
  private static var selected:Object;
  private static var entered:Boolean=false;
  private static var battleOwned:Boolean=false;
  private static var engaged:Boolean=false;
  private static var rewardSeen:Boolean=false;
  private static var rewardDone:Boolean=false;
  private static var rewardClicked:Boolean=false;
  private static var failed:String="";
  private static var boxDispatcher:Object;
  private static var boxListener:Function;
  private static var rewardBox:Object;
  private static var closingPanel:Object;
  private static var autoRequested:Boolean=false;
  private static var speedRequested:Boolean=false;
  private static var clicked:Dictionary=new Dictionary(true);
  private static var loadingPlugin:Boolean=false;
  private static function lookup(n:String):Class {
   try {return getDefinitionByName(n) as Class;}catch(e:Error){}
   // DungeonConfig loads its logic with curDomain=false. Parent-domain code
   // cannot see those classes through getDefinitionByName, even after loading.
   var plugin:String="";
   if(n.indexOf("com.tencent.morefun.naruto.plugin.dungeon.")==0)plugin="DUNGEON";
   else if(n.indexOf("com.tencent.morefun.naruto.plugin.battle.")==0)plugin="BATTLE";
   else if(n.indexOf("com.tencent.morefun.naruto.plugin.prewar.")==0)plugin="PREWAR";
   if(plugin!="")try {
    var defs:Class=getDefinitionByName("def.PluginDef") as Class;
    var info:Object=app().getPluginInfo(defs[plugin]);
    if(info && info.domain && info.domain.hasDefinition(n))return info.domain.getDefinition(n) as Class;
   }catch(missing:Error){}
   return null;
  }
  private static function cls(n:String):Class {
   var c:Class=lookup(n);if(!c)throw new Error("游戏类尚未加载："+n);return c;
  }
  private static function app():Object {return cls("base.ApplicationData")["singleton"];}
  private static function model(key:String):Object {return app().getModel(cls("def.ModelDef")[key]);}
  private static function json(o:Object):String {return cls("JSON")["stringify"](o);}
  public static function install():void {}
  private static function abundance():Boolean {return config && config.task=="abundance";}
  private static function teamClosed(value:String):Boolean {
   var ids:Class=lookup("hud.data.ActivityHubIdDef");
   var defs:Class=cls("def.ModelDef");
   if(ids && "TEAM_DUNGEON" in ids && "ACTIVITY_HUB" in defs){
    var hub:Object=app().getModel(defs["ACTIVITY_HUB"]);
    if(hub && "isDoingByActivityId" in hub)return !hub.isDoingByActivityId(ids["TEAM_DUNGEON"]);
   }
   return cls("JSON")["parse"](value).fallbackActivityClosed===true;
  }
  private static var friendCommand:Object;
  private static var friendTeamKey:String="";
  private static var friendStatus:String="unknown";
  private static var friendDeadline:int;
  private static function clearFriendCheck():void {
   if(friendCommand){
    friendCommand.removeEventListener("finish",onFriends);
    friendCommand.removeEventListener("faild",onFriends);
   }
   friendCommand=null;
  }
  private static function playerKey(player:Object):String {
   return player.uin+":"+player.roleId+":"+player.svrId;
  }
  private static function teammateKeys():Array {
   var team:Object=model("TEAM");
   var keys:Array=[];
   if(team && team.isJoined && team.isCaptain && team.members){
    for each(var member:Object in team.members)if(!member.isCaptain)keys.push(playerKey(member));
   }
   return keys.sort();
  }
  private static function onFriends(event:Object):void {
   var friends:Array=event.type=="finish"?friendCommand.friendInfoList as Array:null;
   clearFriendCheck();
   if(!friends){friendStatus="unknown";return;}
   var keys:Array=friendTeamKey.split(",");
   friendStatus="ineligible";
   for each(var friend:Object in friends){
    if(friend.playerKey && friend.friendDegreeLevel>=5 && keys.indexOf(playerKey(friend.playerKey))>=0){
     friendStatus="eligible";return;
    }
   }
  }
  private static function friendshipStatus(remaining:int):String {
   if(remaining<=0)return "ineligible";
   var key:String=teammateKeys().join(",");
   if(!key){clearFriendCheck();friendTeamKey="";return "ineligible";}
   if(key==friendTeamKey){
    if(friendStatus=="pending" && getTimer()>=friendDeadline){clearFriendCheck();friendStatus="unknown";}
    return friendStatus;
   }
   clearFriendCheck();
   friendTeamKey=key;
   friendStatus="unknown";
   var c:Class=lookup("friend.command.RequestFriendListCommand");
   if(!c)return friendStatus;
   friendCommand=new c(true);
   friendStatus="pending";
   friendDeadline=getTimer()+5000;
   friendCommand.addEventListener("finish",onFriends);
   friendCommand.addEventListener("faild",onFriends);
   try{friendCommand.call();}catch(error:Error){clearFriendCheck();friendStatus="unknown";}
   return friendStatus;
  }
  private static function clearCommand():void {
   if(command && done!=null){command.removeEventListener("finish",done);command.removeEventListener("faild",done);}
   command=null;done=null;
  }
  private static function currentFormation():Object {
   var m:Object=model("NINJA_SELF");
   if(!m || !("getFormation" in m))return null;
   return m.getFormation(0);
  }
  private static function issue(c:Object,formationIndex:int=-1):String {
   clearCommand();command=c;commandState="pending";
   var previousIndex:int=-1;var formationState:Object;
   if(formationIndex>=0){formationState=currentFormation();if(formationState){previousIndex=int(formationState.formationIndex);formationState.formationIndex=formationIndex;}}
   done=function(e:Object):void {if(formationIndex>=0){var current:Object=currentFormation();if(current){if(e.type=="finish" && (!("errorCode" in command) || !command.errorCode) && (!("ecode" in command) || !command.ecode))current.formationIndex=formationIndex;else if(previousIndex>=0)current.formationIndex=previousIndex;}}commandState=e.type=="finish" && (!("errorCode" in command) || !command.errorCode) ? "ok":"failed";clearCommand();};
   command.addEventListener("finish",done);command.addEventListener("faild",done);try{command.call();}catch(switchError:Error){if(formationIndex>=0 && previousIndex>=0){var old:Object=currentFormation();if(old)old.formationIndex=previousIndex;}clearCommand();throw switchError;}return json({status:commandState});
  }
  private static function stop():void {
   session="";entered=false;battleOwned=false;loadingPlugin=false;clearCommand();
   clearFriendCheck();friendTeamKey="";
   if(battle && listener!=null)battle.removeEventListener("update",listener);
   if(boxDispatcher && boxListener!=null)boxDispatcher.removeEventListener("boxShow",boxListener);
   boxDispatcher=null;boxListener=null;rewardBox=null;closingPanel=null;
   battle=null;listener=null;
  }
  private static function ownBattle():Boolean {
   return entered && battleOwned && dungeonBattleType();
  }
  private static function dungeonBattleType():Boolean {
   if(!battle || battle.isWatch)return false;
   var t:Class=cls("serverProto.fight.FightStartType");
   if(abundance())return selected && battle.type==t["FIGHT_START_TYPE_DUNGEON_SPECIAL"] && (int(battle.id)==int(selected.id) || int(battle.clientId)==int(selected.id));
   return battle.type==t["FIGHT_START_TYPE_NEW_TEAM_DUNGEON"] || battle.type==t["FIGHT_START_TYPE_NEW_TEAM_DUNGEON_APPEND"];
  }
  private static function click(button:Object):Boolean {
   if(!button || !button.visible || !button.mouseEnabled || (("enabled" in button) && !button.enabled) || !button.willTrigger(MouseEvent.CLICK))return false;
   if(clicked[button])return true;
   clicked[button]=true;button.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));return true;
  }
  private static function maintain():void {
   if(!entered)return;
   maintainReward();
   var layers:Class=cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
   var layer:DisplayObject=layers["singleton"].findLayerByName("fightUI") as DisplayObject;
   // Battle results live in fightUI; dungeon rewards are separate managed boxes.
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
   // The game starts each round after its own countdown. Do not acknowledge prewar.
   if(data.fightState!=bd["FIGHT_STATE_FIGHTING"])return;
   var types:Class=cls("com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup");
   if(!autoRequested && types["isEnableAutoType"](battle.type)){
    autoRequested=true;if(!types["getAutoStatus"](battle.type)){c=cls("com.tencent.morefun.naruto.plugin.battle.command.RequestAutoFightCommand");new c().call();}
   }
   if(!speedRequested && types["isEnableSpeedType"](battle.type)){
    speedRequested=true;if(!data.isSpeedUp){c=cls("com.tencent.morefun.naruto.plugin.battle.command.SendSpeedMessageCommand");new c(1).call();}
   }
  }
  private static function rememberReward(box:Object):void {
   if(!entered || !battleOwned || !box)return;
   var expected:String="com.tencent.morefun.naruto.plugin.dungeon.view.reward::TeamNewDungeonRewardPanel";
   if(abundance())expected="com.tencent.morefun.naruto.plugin.dungeon.view.reward::SimpleDungeonRewardsWindow";
   if(getQualifiedClassName(box)!=expected)return;
   rewardBox=box;rewardSeen=true;engaged=true;
  }
  private static function maintainReward():void {
   var manager:Class=cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
   for each(var box:Object in manager["showingList"])rememberReward(box);
   if(!rewardBox)return;
   if(rewardBox.isShow && !rewardBox.isDestroy){
    var content:Object=rewardBox.content;
    if(content && !rewardClicked){if(abundance())rewardClicked=click(content.returnBtn);else rewardClicked=click(content.backBtn);}
   }else if(!rewardBox.stage && !app().selfInfo.isBattling && (!abundance() || !app().selfInfo.isInDungeon)){
    // Also handles the game's countdown or a manual return between host polls.
    rewardDone=true;
   }
  }
  private static function selectDungeon():Object {
   if(abundance()){
    var dm:Object=model("DUNGEON");if(!dm)return null;
    var inner:Object=dm.getInnerModel(cls("dungeon.def.DungeonTypeDef")["FOISON"]);
    if(inner)for each(var rowInfo:Object in inner.dungeons){if(rowInfo.cfg && rowInfo.cfg.name=="赏金试炼")return rowInfo;}
    return null;
   }
   var m:Object=model("DUNGEON_TEAM");if(!m || !m.infos)return null;
   for each(var group:Object in m.infos)for each(var info:Object in group.teamNewDungeonInfoAry){
    if(!info || !info.conf || info.difficultyType!=config.difficulty || info.state==0)continue;
    var row:Object=cls("cfgData.CFGDataLibs")["getRowData"](cls("cfgData.CFGDataEnum")["ENUM_TeamNewDungeonConfigCFG"],info.conf.clientId);
    if(row && row.dungeonName==config.dungeon)return info;
   }
   return null;
  }
  private static function loadList():void {
   var c:Class;
   // This command belongs to DungeonPlugin, not the always-loaded include movie.
   c=lookup("com.tencent.morefun.naruto.plugin.dungeon.command.GetTeamNewDungeonListCommand");
   if(!c)return;
   loadingPlugin=false;requestList();
  }
  private static function requestList():String {
   var c:Class;
   if(abundance()){c=cls("dungeon.command.RequestDungeonListCommand");return issue(new c(cls("serverProto.dungeon.ProtoGetDungeonListType")["PROTO_GET_DUNGEON_LIST_TYPE_FOISON"]));}
   c=cls("com.tencent.morefun.naruto.plugin.dungeon.command.GetTeamNewDungeonListCommand");return issue(new c());
  }
  private static function abundanceBlocked():String {
   if(!selected)return "";
   var cost:Number=Number(selected.needPower);if(cost<=0)cost=10;
   if(app().selfInfo.strength<cost)return "体力不足，已停止（不会自动补充体力）";
   return "";
  }
  public static function run(action:String, value:String, token:String):String {
   try {
    var a:Object=app();var self:Object=a.selfInfo;var c:Class;
    if(action=="stop"){if(token==session)stop();return json({status:"stopped"});}
    if(action=="start"){
     if(session!="")return json({status:"busy"});
     var team:Object=model("TEAM");
     if(self.isBattling || self.isInDungeon || self.isEscort || a.isFightLock)return json({status:"blocked",message:"请在未战斗的大地图中启动"});
     var requested:Object=cls("JSON")["parse"](value);
     if(requested.task!="abundance" && teamClosed(value))return json({status:"closed"});
     if(team && team.isJoined){
      if(requested.task=="abundance")return json({status:"blocked",message:"请先退出队伍再挑战丰饶之间"});
      if(!team.isCaptain)return json({status:"blocked",message:"组队时请由队长启动组队副本"});
     }
     var scene:Object=cls("world.SceneConfig")["getSceneInfo"](a.globelInfo.sceneId);
     if(!scene || scene.type!=1)return json({status:"blocked"});
     config=requested;session=token;failed="";entered=false;engaged=false;rewardDone=false;clicked=new Dictionary(true);
     battle=model("BATTLE");var keys:Class=cls("battle.def.BattleKeyDef");
     listener=function(e:Object):void {
      if(!entered || !dungeonBattleType())return;
      if(e.key==keys["PREWAR_START"] || e.key==keys["START"]){battleOwned=true;engaged=true;autoRequested=false;speedRequested=false;}
      if(!battleOwned)return;
      if(e.key==keys["FAIL"])failed="战斗请求失败，已停止";
      if(e.key==keys["END"] && !battle.isWin)failed="本次挑战战败，已停止";
     };
     battle.addEventListener("update",listener);
     boxDispatcher=cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["dispathcer"];
     boxListener=function(e:Object):void {rememberReward(e.box);};
     boxDispatcher.addEventListener("boxShow",boxListener);
     commandState="pending";loadingPlugin=true;
     c=cls("dungeon.command.StartDungeonPlugin");new c().call();
     return json({status:"ok"});
    }
    if(session=="" || token!=session)return json({status:"stopped"});
    if(action=="state"){
     if(loadingPlugin)loadList();
     maintain();
     var m:Object=model("DUNGEON_TEAM");selected=selectDungeon();
     if(abundance()){
      var remain:int=0;var available:Boolean=false;var cd:Number=0;
      if(selected){remain=Math.max(0,selected.passUpperCount-selected.passCount);available=selected.unlocked && self.level>=selected.levelsUnlock[0];cd=selected.cdtime;}
      return json({status:"ok",loadingPlugin:loadingPlugin,command:commandState,today:remain,week:remain,available:available,cooldown:cd,blockedReason:abundanceBlocked(),engaged:engaged,rewardDone:rewardDone,panelClosed:closingPanel==null || (!closingPanel.isShow && !closingPanel.stage),failed:failed});
     }
     var friendship:int=m && "remainsByFrand" in m?m.remainsByFrand:0;
     return json({status:"ok",loadingPlugin:loadingPlugin,command:commandState,today:m?m.todayRemains:0,week:m?m.weekRemains:0,friendship:friendship,friendStatus:commandState=="ok"?friendshipStatus(friendship):"pending",available:selected!=null,engaged:engaged,rewardSeen:rewardSeen,rewardClicked:rewardClicked,rewardDone:rewardDone,panelClosed:closingPanel==null || (!closingPanel.isShow && !closingPanel.stage),failed:failed});
    }
    if(!abundance() && (action=="list" || action=="formation" || action=="enter") && teamClosed(value))return json({status:"closed"});
    if(action=="list") {entered=false;rewardDone=false;rewardBox=null;clearFriendCheck();friendTeamKey="";return requestList();}
    if(action=="closePanel"){
     if(self.isBattling || self.isInDungeon)return json({status:"blocked"});
     var boxes:Class=cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
     for each(var box:Object in boxes["showingList"].concat()){
      var closeName:String="com.tencent.morefun.naruto.plugin.dungeon.view.teamNewDungeon::TeamNewDungeonPanel";
      if(abundance())closeName="com.tencent.morefun.naruto.plugin.dungeon.view.specialDungeon::DailySpecialDungeonWindow";
      if(getQualifiedClassName(box)==closeName){
       closingPanel=box;box.close();
       return json({status:(!box.isShow && !box.stage)?"ok":"pending"});
      }
     }
     return json({status:"ok"});
    }
    if(self.isBattling || self.isEscort)return json({status:"blocked"});
    team=model("TEAM");
    if(team && team.isJoined){
     if(abundance())return json({status:"blocked",message:"请先退出队伍再挑战丰饶之间"});
     if(!team.isCaptain)return json({status:"blocked",message:"组队时只有队长可以发起组队副本"});
    }
    if(action=="formation") {c=cls("ninja.command.RequestSwitchFormationCommand");var cmd:Object=new c();cmd.reqIndex=int([0,1,2,5,6,7,3,4][int(config.formation)-1]);return issue(cmd,cmd.reqIndex);}
    if(action=="enter"){
     selected=selectDungeon();m=model("DUNGEON_TEAM");
     if(abundance()){
      if(!selected || !selected.unlocked || self.level<selected.levelsUnlock[0] || selected.passCount>=selected.passUpperCount || selected.cdtime>0 || abundanceBlocked()!="")return json({status:"blocked",message:abundanceBlocked()});
     }else{
      if(!selected || !m)return json({status:"blocked"});
      if(m.todayRemains<=0 && (!("remainsByFrand" in m) || friendshipStatus(m.remainsByFrand)!="eligible"))
       return json({status:"blocked",message:"当前队伍没有已确认可用的组队副本奖励次数"});
     }
     entered=true;battleOwned=false;engaged=false;rewardSeen=false;rewardDone=false;rewardClicked=false;rewardBox=null;autoRequested=false;speedRequested=false;
     if(abundance()){
      c=cls("dungeon.command.RequestBeginDungeonCommand");return issue(new c(selected.id,cls("dungeon.def.DungeonTypeDef")["FOISON"],cls("serverProto.dungeon.ProtoDungeonDifficultyType")["PROTO_DUNGEON_DIFFICULTY_TYPE_EASY"]));
     }
     c=cls("dungeon.command.TeamNewDungeonFightCommand");new c(selected.dungeonId,selected.difficultyType).call();return json({status:"pending"});
    }
    return json({status:"unsupported"});
   } catch(e:Error){return json({status:"error",message:e.toString()});}
  }
 }
}
