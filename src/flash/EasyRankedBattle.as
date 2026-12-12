package {
 import flash.utils.getDefinitionByName;import flash.utils.getQualifiedClassName;import flash.utils.Dictionary;import flash.display.DisplayObject;import flash.display.DisplayObjectContainer;import flash.events.MouseEvent;
 public class EasyRankedBattle {
  private static const BASE:String="com.tencent.morefun.naruto.plugin.rankbattle.";
  private static var session:String="";private static var battle:Object;private static var listener:Function;private static var entered:Boolean=false;private static var owned:Boolean=false;private static var completed:int=0;private static var failed:String="";private static var beforeInfo:Object;private static var waiting:Boolean=false;private static var clicked:Dictionary=new Dictionary(true);
  private static function cls(n:String):Class{return getDefinitionByName(n) as Class;}
  private static function app():Object{return cls("base.ApplicationData")["singleton"];}
  private static function json(o:Object):String{return cls("JSON")["stringify"](o);}
  private static function model():Object {try{return cls(BASE+"model.RBModel")["getInstance"]();}catch(e:Error){return null;}}
  private static function panel():Object {for each(var box:Object in cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"])if(getQualifiedClassName(box)==BASE+"view::RankbattlePanelView")return box;return null;}
  private static function ownBattle():Boolean{return entered && owned && battle && !battle.isWatch && battle.type==cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_RANK_BATTLE"];}
  private static function click(b:Object):Boolean {if(!b || !b.visible || !b.mouseEnabled || (("enabled" in b) && !b.enabled) || !b.willTrigger(MouseEvent.CLICK))return false;if(clicked[b])return true;clicked[b]=true;b.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));return true;}
  private static function maintain():void {
   if(ownBattle()){
    var layer:Object=cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")["singleton"].findLayerByName("fightUI");
    var stack:Array=[layer];var seen:Dictionary=new Dictionary();var checked:int=0;
    while(stack.length>0 && checked++<700){
     var item:DisplayObject=stack.pop() as DisplayObject;if(!item || !item.visible || item.alpha<=0 || seen[item])continue;seen[item]=true;
     var name:String=getQualifiedClassName(item);var ui:Object=item;
     if(item.name=="quickBattle_btn")click(ui);
     if(name=="com.tencent.morefun.naruto.plugin.battle.view::FightOverView" && ui.view && ui.view.ui)stack.push(ui.view.ui);
     if(name=="ui.battle::FightWinUI" || name=="ui.battle::FightLoseUI"){if(!click(ui.defaultOkButton))click(ui.okButton);}
     var group:DisplayObjectContainer=item as DisplayObjectContainer;if(group)for(var i:int=0;i<group.numChildren;i++)stack.push(group.getChildAt(i));
    }
   }
   if(completed>0 && !app().selfInfo.isBattling){
    var windows:Array=[];for each(var box:Object in cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"])windows.push(box);
    for each(box in windows)if(getQualifiedClassName(box)==BASE+"view::BestRankView")box.close();
   }
  }
  private static function refresh():String {var m:Object=model();if(!m)return json({status:"loading"});beforeInfo=m.rankBattleInfo;waiting=true;var c:Class=cls(BASE+"command.GetRankBattleInfoCommand");new c().call();return json({status:"ok"});}
  private static function snapshot():String {
   maintain();var m:Object=model();var p:Object=panel();var s:Object={status:"ok",ready:false,fresh:false,busy:Boolean(app().selfInfo.isBattling),engaged:entered && owned,completed:completed,failed:failed,closed:!p};
   if(!m || !m.playerInfo || !m.rankBattleInfo)return json(s);
   if(waiting && m.rankBattleInfo!==beforeInfo)waiting=false;
   var rivals:Array=[];for each(var row:Object in m.rivalPlayers)rivals.push({rank:row.rank,power:row.combatPower});
   s.fresh=!waiting;s.ready=Boolean(p && p.isShow);s.remaining=m.playerInfo.leftTimes;s.rivals=rivals;return json(s);
  }
  public static function install():void{}
  public static function run(action:String,value:int,token:String):String {
   try {
    var c:Class;var m:Object;var self:Object=app().selfInfo;
    if(action=="stop"){if(token==session){session="";entered=false;waiting=false;beforeInfo=null;if(battle && listener!=null)battle.removeEventListener("update",listener);battle=null;listener=null;}return json({status:"stopped"});}
    if(action=="start"){
     if(session!="" || !self || self.isBattling || self.isInDungeon || self.teamId)return json({status:"blocked",message:"请退出组队，在未战斗的大地图中启动"});
     var scene:Object=cls("world.SceneConfig")["getSceneInfo"](app().globelInfo.sceneId);if(!scene || scene.type!=1)return json({status:"blocked"});
     session=token;completed=0;failed="";entered=false;owned=false;waiting=false;clicked=new Dictionary(true);battle=app().getModel(cls("def.ModelDef")["BATTLE"]);
     var keys:Class=cls("battle.def.BattleKeyDef");listener=function(e:Object):void {
      if(!entered || battle.type!=cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_RANK_BATTLE"] || battle.isWatch)return;
      if(e.key==keys["START"] || e.key==keys["PREWAR_START"])owned=true;
      if(!owned)return;if(e.key==keys["FAIL"])failed="排位战战斗异常，已停止";if(e.key==keys["END"]){completed++;entered=false;}
     };battle.addEventListener("update",listener);c=cls("rankbattle.command.OpenRankbattleCommand");new c().call();return json({status:"ok"});
    }
    if(session=="" || session!=token)return json({status:"stopped"});
    if(action=="state")return snapshot();
    if(self.isBattling)return json({status:"blocked"});
    if(action=="refresh")return refresh();
    if(action=="close"){c=cls("rankbattle.command.CloseRankbattleCommand");new c().call();return json({status:"ok"});}
    m=model();if(!m || !m.playerInfo)return json({status:"loading"});
    if(action=="fight"){
     if(waiting || m.playerInfo.leftTimes<=0)return json({status:"blocked"});
     var target:Object=null;for each(var rival:Object in m.rivalPlayers)if(rival.rank==value && rival.combatPower>0)target=rival;
     if(!target)return json({status:"blocked"});
     entered=true;owned=false;clicked=new Dictionary(true);c=cls(BASE+"command.ChallengeCommand");new c(value).call();return json({status:"ok"});
    }
    return json({status:"unsupported"});
   }catch(e:Error){return json({status:"error",message:e.toString()});}
  }
 }
}
