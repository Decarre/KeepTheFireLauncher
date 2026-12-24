package com.tencent.morefun.naruto.plugin.ui.box {
 import flash.events.EventDispatcher;
 import flash.external.ExternalInterface;
 import flash.utils.getDefinitionByName;
 public class BoxManager {
  public static var dispathcer:EventDispatcher=new EventDispatcher();
  public static var showingList:Array=[];
  public static function install():void {ExternalInterface.addCallback("mockPanel",op);}
  public static function op(show:Boolean):Boolean {
   var cls:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ninja.view.NinjaSystemWindow") as Class;
   var e:Class=getDefinitionByName("fixture.PanelEvent") as Class;
   var box:Object=showingList.length?showingList[0]:new cls();
   showingList=show?[box]:[];
   dispathcer.dispatchEvent(new e(show?"boxShow":"boxHide",box));
   return true;
  }
 }
}
