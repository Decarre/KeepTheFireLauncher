package {
 import flash.display.DisplayObjectContainer;
 import flash.text.TextField;
 import flash.text.TextFormat;
 import flash.filters.GlowFilter;
 import flash.events.Event;
 import flash.utils.Dictionary;
 import flash.utils.getDefinitionByName;
 import flash.utils.setTimeout;
 import flash.utils.clearTimeout;
 public class EasyAssistLevels {
  private static var states:Dictionary = new Dictionary(true);
  private static var details:Dictionary = new Dictionary(true);
  private static var queue:Array = [];
  private static var busy:Boolean = false;
  private static var scheduled:Boolean = false;
  public static function install():void {}
  public static function update(view:Object, data:Object):void {
   try {
    var host:DisplayObjectContainer = view as DisplayObjectContainer;
    if (!host) return;
    var level:TextField = host.getChildByName("easyAssistLevel") as TextField;
    var progress:TextField = host.getChildByName("easyAssistProgress") as TextField;
    if (!level) {
     level = label("easyAssistLevel", 79, 17, 32, 23, 18);
     progress = label("easyAssistProgress", 61, 102, 50, 20, 12);
     host.addChild(level);
     host.addChild(progress);
    }
    var previous:Object = states[host];
    if (previous && previous.data === data) {
     paint(host, data);
     return;
    }
    var state:Object = {host:host, data:data, queued:false};
    states[host] = state;
    host.addEventListener(Event.ADDED_TO_STAGE, onAdded, false, 0, true);
    host.addEventListener(Event.REMOVED_FROM_STAGE, onRemoved, false, 0, true);
    paint(host, data);
    enqueue(state);
   } catch (error:Error) {}
  }
  private static function infoFor(data:Object):Object {
   if (!data || !data.unlockFlag || !data.propInfo) return null;
   var info:Object = data.propInfo;
   if (info.nodeList && info.nodeList.length > 0) return info;
   var cached:Object = details[data];
   if (cached && cached.lvl == info.lvl) return cached;
   return info;
  }
  private static function paint(host:DisplayObjectContainer, data:Object):void {
    var level:TextField = host.getChildByName("easyAssistLevel") as TextField;
    var progress:TextField = host.getChildByName("easyAssistProgress") as TextField;
    level.text = "";
    progress.text = "";
    var info:Object = infoFor(data);
    if (!info) return;
    level.text = String(info.lvl);
    var nodes:Array = info.nodeList as Array;
    if (!nodes || nodes.length == 0) return;
    var active:int = 0;
    for each (var node:Object in nodes) {
     if (node && node.lightenFlag) active++;
    }
    progress.text = String(active) + "/" + String(nodes.length);
  }
  private static function onAdded(event:Event):void {
   var state:Object = states[event.currentTarget];
   if (state) enqueue(state);
  }
  private static function onRemoved(event:Event):void {
   var host:DisplayObjectContainer = event.currentTarget as DisplayObjectContainer;
   queue = queue.filter(function(item:Object, index:int, list:Array):Boolean {return item.host !== host;});
   var state:Object = states[host];
   if (state) state.queued = false;
  }
  private static function enqueue(state:Object):void {
   var info:Object = infoFor(state.data);
   if (!state.host.stage || state.queued || !info || (info.nodeList && info.nodeList.length > 0)) return;
   state.queued = true;
   queue.push(state);
   schedule();
  }
  private static function schedule():void {
   if (busy || scheduled || queue.length == 0) return;
   scheduled = true;
   setTimeout(pump, 100);
  }
  private static function pump():void {
   scheduled = false;
   if (busy) return;
   var state:Object;
   while (queue.length > 0) {
    state = queue.shift();
    if (states[state.host] === state && state.host.stage) break;
    state = null;
   }
   if (!state) return;
   busy = true;
   try {
    var type:Class = getDefinitionByName("ninjaAid.commands.QueryNinjaAidCommand") as Class;
    var command:Object = new type();
    command.ninjaId = state.data.ninjaId;
    var completed:Boolean = false;
    var timeout:uint = 0;
    var done:Function = function(event:Event):void {
     if (completed) return;
     completed = true;
     clearTimeout(timeout);
     command.removeEventListener("finish", done);
     command.removeEventListener("faild", done);
     try {
      if (event && event.type == "finish" && states[state.host] === state && state.host.stage && command.rsp) {
       for each (var ninja:Object in command.rsp.ninjaList) {
        if (ninja.ninjaId == state.data.ninjaId && ninja.propInfo && ninja.propInfo.lvl == state.data.propInfo.lvl) {
         details[state.data] = ninja.propInfo;
         paint(state.host, state.data);
         break;
        }
       }
      }
     } catch (error:Error) {}
     busy = false;
     schedule();
    };
    command.addEventListener("finish", done);
    command.addEventListener("faild", done);
    timeout = setTimeout(function():void {done(null);}, 8000);
    command.call();
   } catch (error:Error) {
    if (done != null) {done(null);return;}
    busy = false;
    schedule();
   }
  }
  private static function label(name:String, x:Number, y:Number, width:Number, height:Number, size:int):TextField {
   var text:TextField = new TextField();
   text.name = name;
   text.x = x;
   text.y = y;
   text.width = width;
   text.height = height;
   text.mouseEnabled = false;
   text.selectable = false;
   text.defaultTextFormat = new TextFormat("Arial", size, 0xFFE477, true, true, null, null, null, "right");
   text.filters = [new GlowFilter(0x000000, 1, 3, 3, 8)];
   return text;
  }
 }
}
