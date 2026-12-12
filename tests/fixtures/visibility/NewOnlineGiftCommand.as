package com.tencent.morefun.naruto.plugin.welfare.commands {
    import flash.events.EventDispatcher;
    import flash.events.Event;
    import flash.external.ExternalInterface;
    import flash.utils.setTimeout;
    import flash.utils.getDefinitionByName;
    public class NewOnlineGiftCommand extends EventDispatcher {
        public var type:int;
        public var index:int;
        public var data:Object;
        private static var states:Array = [1, 2, 1];
        private static var claims:Array = [];
        public function NewOnlineGiftCommand(value:int) { type = value; }
        public static function inspect():String { return claims.join(","); }
        public static function install():void {
            ExternalInterface.addCallback("fixtureGiftClaims", inspect);
            ExternalInterface.addCallback("fixtureGiftHall", inspectHall);
        }
        private static function manager():Class {
            return getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.box.BoxManager") as Class;
        }
        public static function inspectHall(open:Boolean = false):Boolean {
            if (open) {
                states[0] = 1;
                manager()["openWelfare"]();
            }
            var boxes:Array = manager()["showingList"];
            return boxes.length > 0 && boxes[0].isShow;
        }
        public function call():void { setTimeout(complete, 20); }
        private function complete():void {
            if (type == 0) {
                data = { onlineTime: 3600, gift: [
                    { giftStats: states[0], needOnlineSec: 600 },
                    { giftStats: states[1], needOnlineSec: 1800 },
                    { giftStats: states[2], needOnlineSec: 3600 }
                ] };
            } else {
                if (index < 0 || index > 2 || states[index] != 1) { dispatchEvent(new Event("fixtureFail")); return; }
                states[index] = 2;
                claims.push(index);
                if (!inspectHall()) {
                    if (index == 0) manager()["openWelfare"]();
                    else setTimeout(manager()["openWelfare"], 120);
                }
            }
            dispatchEvent(new Event("fixtureFinish"));
            data = null; // Mirrors the command lifecycle: read data within its finish event.
        }
    }
}
