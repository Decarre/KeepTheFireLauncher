package com.tencent.morefun.naruto.plugin.ui.box {
    import flash.events.EventDispatcher;
    import flash.utils.getDefinitionByName;
    public class BoxManager {
        public static var dispathcer:EventDispatcher = new EventDispatcher();
        public static var showingList:Array = [];
        public static function openWelfare():void {
            var panel:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.welfare.views.WelfareHallPanel") as Class;
            var box:Object = new panel();
            showingList = [box];
            var type:Class = getDefinitionByName("fixture.GiftPopupEvent") as Class;
            dispathcer.dispatchEvent(new type(box));
        }
    }
}
