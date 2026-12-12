package {
 import flash.utils.getDefinitionByName;import flash.utils.getQualifiedClassName;import flash.utils.Dictionary;import flash.display.DisplayObject;import flash.display.DisplayObjectContainer;import flash.events.MouseEvent;import flash.events.Event;
 public class EasySurvival {
  private static const BASE:String="com.tencent.morefun.naruto.plugin.expeditionary.newExpedition.";
  private static var session:String="";private static var battle:Object;private static var listener:Function;private static var command:Object;private static var done:Function;private static var commandState:String="idle";
  private static var readyRequested:Boolean=false;private static var readyCommand:Object;private static var readyDone:Function;private static var entered:Boolean=false;private static var battleOwned:Boolean=false;private static var engaged:Boolean=false;private static var autoRequested:Boolean=false;private static var speedRequested:Boolean=false;private static var failed:String="";private static var completed:int=0;private static var awaitReward:Boolean=false;private static var rewardBaseline:Dictionary;private static var clicked:Dictionary=new Dictionary(true);
  private static function cls(n:String):Class {
   try{return getDefinitionByName(n) as Class;}catch(e:Error){}
   var plugin:String="";if(n.indexOf("com.tencent.morefun.naruto.plugin.battle.")==0)plugin="BATTLE";else if(n.indexOf("com.tencent.morefun.naruto.plugin.prewar.")==0)plugin="PREWAR";
   if(plugin!=""){var defs:Class=getDefinitionByName("def.PluginDef") as Class;var info:Object=app().getPluginInfo(defs[plugin]);if(info && info.domain.hasDefinition(n))return info.domain.getDefinition(n) as Class;}
   throw new Error("游戏模块未加载："+n);
  }
  private static function app():Object{return cls("base.ApplicationData")["singleton"];}
  private static function json(o:Object):String{return cls("JSON")["stringify"](o);}
  private static function model():Object {try{return cls(BASE+"model.ExpeditionModel")["getIns"]();}catch(e:Error){return null;}}
  private static function panel():Object {for each(var b:Object in cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"])if(getQualifiedClassName(b)==BASE+"view::ExpeditionaryMainView")return b;return null;}
  private static function ownBattle():Boolean{return entered && battleOwned && battle && !battle.isWatch && battle.type==cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_NEW_EXPEDITION"] && battle.clientId==1;}
  public static function install():void{}
  private static function clearCommand():void {if(command && done!=null){command.removeEventListener("finish",done);command.removeEventListener("faild",done);}command=null;done=null;}
  private static function issue(c:Object,selected:int=0):String {clearCommand();command=c;commandState="pending";done=function(e:Object):void{commandState=e.type=="finish"?"ok":"failed";
    if(commandState=="ok" && selected>0){
     var m:Object=model();var states:Class=cls("serverProto.expedition.ProtoNewExpeditionDifficultyState");
     for each(var d:Object in m.difficultyInfoList){if(d.state==states["PROTO_NEW_EXPEDITION_DIFFICULTY_SELECT"])d.state=states["PROTO_NEW_EXPEDITION_DIFFICULTY_OPEN"];if(d.difficulty==selected)d.state=states["PROTO_NEW_EXPEDITION_DIFFICULTY_SELECT"];}
     m.dispatchEvent(new Event("UPDATA_BAR_STATE"));
    }
    clearCommand();};command.addEventListener("finish",done);command.addEventListener("faild",done);command.call();return json({status:commandState});}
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
  private static function stop():void {clearReady();session="";awaitReward=false;rewardBaseline=null;entered=false;battleOwned=false;clearCommand();if(battle && listener!=null)battle.removeEventListener("update",listener);battle=null;listener=null;}
  private static function click(button:Object):Boolean {
   if(!button || !button.visible || !button.mouseEnabled || (("enabled" in button) && !button.enabled) || !button.willTrigger(MouseEvent.CLICK))return false;
   if(clicked[button])return true;
   clicked[button]=true;button.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));return true;
  }
  private static function maintain():void {
   if(!entered)return;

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

  private static function opponentNames(row:Object):Array {
   var names:Array=[];
   if(!row.rivalInfo || !row.rivalInfo.rivalNinjaList)return names;
   var config:Class=cls("user.data.NinjaInfoConfig");
   for each(var ninja:Object in row.rivalInfo.rivalNinjaList){
    if(!ninja || !ninja.ninjaId)continue;
    var cfg:Object=config["getNinjaCfgInfo"](ninja.ninjaId);
    if(cfg && cfg.name)names.push(String(cfg.name)+String(cfg.title || ""));
   }
   return names;
  }
  private static function snapshot(includeOpponents:Boolean=false):String {
   maintain();
   if(awaitReward){
    var windows:Array=[];for each(var rw:Object in cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"])windows.push(rw);
    for each(rw in windows)if(!rewardBaseline[rw] && getQualifiedClassName(rw)=="com.tencent.morefun.naruto.plugin.crew.module.bag.gift::CommGiftView"){rw.close();awaitReward=false;break;}
   }
   var m:Object=model();var p:Object=panel();var self:Object=app().selfInfo;
   var s:Object={status:"ok",ready:false,busy:Boolean(self.isBattling),command:commandState,completed:completed,failed:failed,closed:!p,rewardPending:awaitReward};
   if(!m || !m.expeditionInfo || !m.difficultyInfoList)return json(s);
   var info:Object=m.expeditionInfo;var stages:Array=[];var choices:Array=[];var current:int=1;var state:Class=cls("serverProto.expedition.ProtoNewExpeditionDifficultyState");
   for each(var d:Object in m.difficultyInfoList){choices.push({id:d.difficulty,locked:d.state==state["PROTO_NEW_EXPEDITION_DIFFICULTY_LOCK"]});if(d.state==state["PROTO_NEW_EXPEDITION_DIFFICULTY_SELECT"])current=d.difficulty;}
   for each(var row:Object in info.stageInfoAry){
    var stage:Object={id:row.stageId,rank:row.star,score:row.score,remaining:row.remainCount,open:row.openLevel<=self.level};
    if(includeOpponents && stage.open && stage.remaining>0)stage.opponents=opponentNames(row);
    stages.push(stage);
   }
   var claimable:Boolean=false;var bs:Class=cls("serverProto.expedition.ProtoNewExpeditionBoxState");for each(var box:Object in info.boxDataAry)if(box.state==bs["PROTO_NEW_EXPEDITION_BOX_STATE_CAN_TAKE"])claimable=true;
   s.ready=Boolean(p && p.isShow && p.content && p.content.mouseChildren);s.score=info.score;s.maxScore=info.maxScore;s.resets=info.remainResetCount;s.stages=stages;s.difficulty=current;s.choices=choices;s.claimable=claimable;s.carry=info.carryNinjaCount;s.dead=info.hasDeadNinjaCount;
   return json(s);
  }
  public static function run(action:String,value:int,token:String):String {
   try {
    var c:Class;var m:Object;var self:Object=app().selfInfo;
    if(action=="stop"){if(token==session)stop();return json({status:"stopped"});}
    if(action=="start"){
     if(session!="" || !self || self.isBattling || self.isInDungeon || self.teamId)return json({status:"blocked",message:"请先退出队伍，在未战斗的大地图中启动"});
     var scene:Object=cls("world.SceneConfig")["getSceneInfo"](app().globelInfo.sceneId);if(!scene || scene.type!=1)return json({status:"blocked"});
     session=token;failed="";completed=0;entered=false;battleOwned=false;commandState="idle";clicked=new Dictionary(true);
     battle=app().getModel(cls("def.ModelDef")["BATTLE"]);var keys:Class=cls("battle.def.BattleKeyDef");
     listener=function(e:Object):void{if(!entered || battle.type!=cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_NEW_EXPEDITION"] || battle.clientId!=1)return;if(e.key==keys["START"] || e.key==keys["PREWAR_START"]){battleOwned=true;autoRequested=false;speedRequested=false;}if(!battleOwned)return;if(e.key==keys["FAIL"])failed="战斗请求失败，已停止";if(e.key==keys["END"]){completed++;entered=false;if(!battle.isWin)failed="本次挑战战败，已停止";}};
     battle.addEventListener("update",listener);c=cls("expeditionary.command.OpenExpeditionaryCommand");new c().call();return json({status:"ok"});
    }
    if(session=="" || token!=session)return json({status:"stopped"});
    if(action=="state")return snapshot(value==1);
    if(self.isBattling || commandState=="pending")return json({status:"blocked"});
    m=model();if(!m || !m.expeditionInfo)return json({status:"loading"});
    if(action=="fight"){
     var selected:Object=null;for each(var row:Object in m.expeditionInfo.stageInfoAry)if(row.stageId==value)selected=row;
     if(!selected || selected.remainCount<=0 || selected.openLevel>self.level || m.expeditionInfo.score>=m.expeditionInfo.maxScore || m.expeditionInfo.carryNinjaCount<4 || m.expeditionInfo.hasDeadNinjaCount>=m.expeditionInfo.carryNinjaCount)return json({status:"blocked"});
     clearReady();readyRequested=false;entered=true;battleOwned=false;clicked=new Dictionary(true);m.stageId=value;c=cls("battle.command.RequestPveFightStartCommand");return issue(new c(cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_NEW_EXPEDITION"],0,0,0,1,0,0,value));
    }
    if(action=="unlock"){
     var item:Object=cls("bag.utils.BagUtils")["model"].getItemInfoByID(10190201);if(!item || item.num<=0)return json({status:"no-scroll"});c=cls("bag.command.UseItemCommand");return issue(new c(item.id,1,item.index));
    }
    if(action=="close"){var p:Object=panel();if(p)p.close();return json({status:"ok"});}
    c=cls(BASE+"cmd.RequestDataCommand");var cmd:Object;
    if(action=="reset"){if(m.expeditionInfo.remainResetCount<=0)return json({status:"blocked"});m.stageId=-2;cmd=new c(3);}
    else if(action=="claim"){rewardBaseline=new Dictionary(true);for each(var previous:Object in cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"])rewardBaseline[previous]=true;awaitReward=true;cmd=new c(4);cmd.isAkey=true;}
    else if(action=="select" || action=="refresh"){cmd=new c(1);cmd.difficulty=value;}
    else return json({status:"unsupported"});
    if(action=="select")return issue(cmd,value);
    return issue(cmd);
   }catch(e:Error){if(action=="start")stop();return json({status:"error",message:e.toString()});}
  }
 }
}
