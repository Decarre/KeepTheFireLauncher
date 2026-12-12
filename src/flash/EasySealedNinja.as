package {
 import flash.utils.getDefinitionByName;
 import flash.utils.getQualifiedClassName;
 import flash.display.DisplayObject;
 import flash.display.DisplayObjectContainer;
 import flash.events.MouseEvent;
 public class EasySealedNinja {
  private static var session:String="";
  private static var battle:Object;
  private static var listener:Function;
  private static var target:int=0;
  private static var targetScene:int=0;
  private static var count:int=0;
  private static var autoRequested:Boolean=false;
  private static var speedRequested:Boolean=false;
  private static var confirmed:Boolean=false;
  private static var command:Object;
  private static var commandDone:Function;
  private static var commandState:String="idle";
  private static function cls(n:String):Class{return getDefinitionByName(n) as Class;}
  private static function app():Object{return cls("base.ApplicationData")["singleton"];}
  private static function teamed():Boolean {var t:Object=app().getModel(cls("def.ModelDef")["TEAM"]);if(!t || !t.isJoined)return false;var self:Object=app().selfInfo;return !t.getCaptain().equal(self.uin,self.role,self.svrId);}
  private static function model():Object {return app().getModel("npc.NpcModel");}
  private static function json(o:Object):String{return cls("JSON")["stringify"](o);}
  public static function install():void {}
  private static function clearCommand():void {
   if(command && commandDone!=null){command.removeEventListener("finish",commandDone);command.removeEventListener("faild",commandDone);}
   command=null;commandDone=null;
  }
  private static function stop():void {
   session="";target=0;clearCommand();
   if(battle && listener!=null)battle.removeEventListener("update",listener);
   battle=null;listener=null;
   var c:Class=cls("player.commands.StopCrossSceneCommand");new c().call();
   c=cls("player.commands.StopSelfMoveCommand");new c().call();
  }
  private static function issue(c:Object,formationIndex:int=-1):String {
   clearCommand();command=c;commandState="pending";
   commandDone=function(e:Object):void {
    var ok:Boolean=e.type=="finish";
    if(ok && formationIndex>=0){
     ok=(!("ecode" in c) || !c.ecode) && (!("errorCode" in c) || !c.errorCode);
     if(ok){
      var ninja:Object=app().getModel(cls("def.ModelDef")["NINJA_SELF"]);
      var current:Object=ninja?ninja.getFormation(0):null;
      if(current)current.formationIndex=formationIndex;
     }
    }
    commandState=ok?"ok":"failed";clearCommand();
   };
   command.addEventListener("finish",commandDone);command.addEventListener("faild",commandDone);
   try{command.call();}catch(e:Error){clearCommand();throw e;}
   return json({status:commandState});
  }
  private static function resultButton(root:DisplayObject):Object {
   var stack:Array=[root];var checked:int=0;
   while(stack.length>0 && checked++<600){
    var item:DisplayObject=stack.pop() as DisplayObject;
    if(!item || !item.visible || item.alpha<=0)continue;
    var name:String=getQualifiedClassName(item);
    if(name=="com.tencent.morefun.naruto.plugin.battle.view::FightOverView"){
     // Native FightOverView deliberately reports numChildren=0; use its public view/ui getters.
     var wrapper:Object=item;var result:Object=wrapper.view;
     if(result && result.ui)stack.push(result.ui);
     continue;
    }
    if(name=="ui.battle::FightWinUI" || name=="ui.battle::FightLoseUI"){
     var ui:Object=item;
     for each(var key:String in ["defaultOkButton","okButton"]){
      var button:Object=ui[key];
      if(button && button.visible && button.mouseEnabled && button.hasEventListener(MouseEvent.CLICK))return button;
     }
    }
    var group:DisplayObjectContainer=item as DisplayObjectContainer;
    if(group)for(var i:int=0;i<group.numChildren;i++)stack.push(group.getChildAt(i));
   }
   return null;
  }
  private static function maintainBattle():void {
   if(session=="" || !target || !battle || (int(battle.id)!=target && int(battle.clientId)!=target))return;
   var ft:Class=cls("serverProto.fight.FightStartType");
   if(battle.type!=ft["FIGHT_START_TYPE_NPC"] || battle.isWatch)return;
   var layers:Class=cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
   var layer:DisplayObject=layers["singleton"].findLayerByName("fightUI") as DisplayObject;
   var button:Object=resultButton(layer);
   if(button){
    if(!confirmed){confirmed=true;button.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));}
    return;
   }
   var data:Object=cls("com.tencent.morefun.naruto.plugin.battle.data.BattleData")["singleton"];
   var bd:Class=cls("com.tencent.morefun.naruto.plugin.battle.data.BattleData");
   if(data.fightState!=bd["FIGHT_STATE_FIGHTING"])return;
   var types:Class=cls("com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup");var c:Class;
   if(!autoRequested && types["isEnableAutoType"](battle.type)){
    autoRequested=true;
    if(!types["getAutoStatus"](battle.type)){
     c=cls("com.tencent.morefun.naruto.plugin.battle.command.RequestAutoFightCommand");new c().call();
    }
   }
   if(!speedRequested && types["isEnableSpeedType"](battle.type)){
    speedRequested=true;
    if(!data.isSpeedUp){
     c=cls("com.tencent.morefun.naruto.plugin.battle.command.SendSpeedMessageCommand");new c(1).call();
    }
   }
  }
  public static function run(action:String, scene:int, id:int, token:String):String {
   try {
    var a:Object=app();var self:Object=a.selfInfo;var current:int=a.globelInfo.sceneId;
    var cfg:Class=cls("world.SceneConfig");var c:Class;
    if(action=="stop"){if(token==session)stop();return json({status:"stopped"});}
    if(action=="start"){
     if(session!="")return json({status:"busy"});
     if(self.isBattling || self.isInDungeon || self.isEscort || teamed() || cfg["getSceneInfo"](current).type!=1)return json({status:"blocked"});
     count=0;session=token;target=0;commandState="idle";
     battle=a.getModel(cls("def.ModelDef")["BATTLE"]);
     var key:Class=cls("battle.def.BattleKeyDef");
     listener=function(e:Object):void {
      if(!target || (int(battle.id)!=target && int(battle.clientId)!=target))return;
      if(e.key==key["END"]){count++;target=0;commandState="ok";}
      else if(e.key==key["FAIL"]){target=0;commandState="failed";}
     };
     battle.addEventListener("update",listener);
     return json({status:"ok"});
    }
    if(action!="state" && (token!=session || session==""))return json({status:"stopped"});
    var busy:Boolean=self.isBattling || self.isInDungeon || self.isEscort || teamed() || a.isFightLock;
    var moving:Boolean=a.globelInfo.sceneToId!=0 && a.globelInfo.sceneToId!=current;
    if(action=="state") {
     if(token==session && session!="")maintainBattle();
     if(!cfg["getSceneInfo"](current))return json({status:"loading"});
     var rows:Array=[];var m:Object=model();
     if(!m)return json({status:"loading"});
     if(scene==current)for each(var npc:Object in m.npcs){var nc:Object=npc.getCfg();if(nc.name=="被封印的忍者" && !npc.isDestroyed && npc.alpha>0)rows.push({id:nc.id,x:npc.x,y:npc.y});}
     var p:Object=self.getPosition();
     return json({status:"ok",scene:current,moving:moving,busy:busy,battling:self.isBattling,count:count,target:target,command:commandState,npcs:rows,x:p.x,y:p.y,village:String(cfg["getSceneInfo"](current).name).indexOf("木叶村")==0,allowed:cfg["getSceneInfo"](current).type==1});
    }
    if(action=="cancelMove"){clearCommand();target=0;c=cls("player.commands.StopSelfMoveCommand");new c().call();return json({status:"ok"});}
    if(action=="query"){c=cls("com.tencent.morefun.naruto.plugin.npc.commands.RequestNpcLocation");return issue(new c());}
    if(action=="formation"){
     if(busy || moving || scene<1 || scene>8 || commandState!="idle")return json({status:"blocked"});
     c=cls("ninja.command.RequestSwitchFormationCommand");
     var formation:Object=new c();
     formation.reqIndex=[0,1,2,5,6,7,3,4][scene-1];
     return issue(formation,formation.reqIndex);
    }
    if(busy || moving || !self.state.getFlagByName("ACTION_CAN_WALK"))return json({status:"blocked"});
    if(action=="home"){c=cls("player.commands.RequestGohomeCommand");return issue(new c());}
    if(action=="move"){
     if(scene==current)return json({status:"ok"});
     c=cls("world.command.FindCrossScenePathCommand");var route:Object=new c(current,scene);route.call();
     if(!route.scenePath || route.scenePath.length==0 || cfg["getSceneInfo"](scene).type!=1)return json({status:"blocked"});
     c=cls("player.commands.CrossSceneGotoNpcCommand");return issue(new c(scene,0));
    }
    var selected:Object=model().getNpc(id);
    if(!selected || selected.getCfg().name!="被封印的忍者" || selected.isDestroyed || selected.alpha<=0)return json({status:"gone"});
    if(action=="approach") {c=cls("player.commands.SelfMoveToNpcCommand");return issue(new c(id,50,false,false));}
    if(action=="fight") {
     var pos:Object=self.getPosition();var dx:Number=pos.x-selected.x;var dy:Number=pos.y-selected.y;
     if(dx*dx+dy*dy>10000 || !self.state.getFlagByName("ACTION_CAN_PVE"))return json({status:"blocked"});
     target=id;targetScene=current;autoRequested=false;speedRequested=false;confirmed=false;
     c=cls("battle.command.RequestPveFightStartCommand");var ft:Class=cls("serverProto.fight.FightStartType");return issue(new c(ft["FIGHT_START_TYPE_NPC"],id,0,0,id));
    }
    return json({status:"unsupported"});
   }catch(e:Error){return json({status:"error",message:e.toString()});}
  }
 }
}
