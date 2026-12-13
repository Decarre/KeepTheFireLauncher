// Launcher-only adapter. No network, URLs, timers or arbitrary method names.
import flash.external.ExternalInterface;
import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.text.TextField;
import flash.system.ApplicationDomain;

@:keep class EasyBoss {
 static function __init__() {
  if (ExternalInterface.available) ExternalInterface.addCallback("easyBossActivity", run);
 }

 static function lookup(name:String):Dynamic {
  var d=ApplicationDomain.currentDomain;
  return d.hasDefinition(name) ? d.getDefinition(name) : null;
 }

 // Inspect only the active activity HUD. Never export stage text.
 static function attempts(root:DisplayObject):Int {
  var todo:Array<DisplayObject>=[root];
  var result=-1;
  var visited=0;
  while (todo.length>0 && visited++<12000) {
   var node=todo.pop();
   if(node==null || !node.visible || node.alpha<=0) continue;
   var field=untyped __as__(node,TextField);
   if(field!=null) {
    var text:String=field.text;
    if(text!=null && text.indexOf("剩余攻击次数")>=0 && text.length<30) {
     var compact:String=untyped text.split(" ").join("");
     for(i in 0...3) if(compact.indexOf(i+"/2")>=0) {
      if(result!=-1 && result!=i) return -1;
      result=i;
     }
    }
   }
   var parent:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(parent!=null) for(i in 0...parent.numChildren) todo.push(parent.getChildAt(i));
  }
  return result;
 }

 static function run(kind:String,action:String):String {
  if(kind!="beast" && kind!="fox") return "invalid";
  try {
   var appClass=lookup("base.ApplicationData");
   var scenes=lookup("world.SceneConfig");
   if(appClass==null || scenes==null) return "loading";
   var app:Dynamic=appClass.singleton;
   var self:Dynamic=app.selfInfo;
   var id:Int=app.globelInfo.sceneId;
   var dest:Int=app.globelInfo.sceneToId;
   if(id<=0 || (dest!=0 && dest!=id)) return "moving";
   var name:String=scenes.getSceneInfo(id).name;
   var beast=kind=="beast";
   var inside=beast ? (name.indexOf("抓捕")>=0 && (name.indexOf("万蛇")>=0 || name.indexOf("蛞蝓")>=0 ||
    name.indexOf("蛤蟆")>=0 || name.indexOf("巨蛇")>=0 || name.indexOf("通灵兽")>=0)) : name=="九尾入侵";
   if(inside && !beast) {
    var wb=lookup("worldBoss.model.WBModel");
    if(wb==null) return "missing";
    var phase:Int=wb.getInstance().state;
    if(phase!=1 && phase!=2) return "closed";
   }
   if(inside) {
    if(action=="count" && beast) {
     var layer=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
     if(layer!=null) return "count:"+attempts(layer.singleton.stage);
    }
    return "inside:"+id;
   }
   if(action=="count") return "unknown";
   if(self.isBattling || self.isInDungeon || self.isEscort || app.isFightLock) return "busy";
   var entry=lookup(beast?"guildBeast.command.RequestEnterGuildBeastDungeonCommand":"worldBoss.command.GoIntoWorldBossMapCommand");
   if(beast) {
    if(!untyped __in__("guildBeastOpenFlag",app)) return "unknown";
    if(!app.guildBeastOpenFlag) return "closed";
   } else {
    var model=lookup("worldBoss.model.WBModel");
    if(model==null) return "missing";
    var state:Int=model.getInstance().state;
    if(state!=1 && state!=2) {
     if(action=="query") {
      var query=lookup("worldBoss.command.GetWorldBossStatusCommand");
      if(query!=null) { var q:Dynamic=untyped __new__(query); q.call(); }
     }
     return "closed";
    }
   }
   if(entry==null) return "missing";
   if(action=="state" || action=="query") return "open";
   if(action!="enter" || !self.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") ||
      !self.state.getFlagByName("ACTION_CAN_TRANSPORT")) return "busy";
   var cmd:Dynamic=untyped __new__(entry);
   cmd.call();
   return "sent";
  } catch(e:Dynamic) { return "unknown"; }
 }
}
