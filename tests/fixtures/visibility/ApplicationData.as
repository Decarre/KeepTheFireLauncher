package base {
    import flash.display.Sprite;
    import flash.external.ExternalInterface;
    import flash.utils.getDefinitionByName;
    public class ApplicationData {
        public static var singleton:ApplicationData = new ApplicationData();
        public var player:Object = { selfPlayer: null, otherPlayersBodyVisible: true };
        public var selfuin:uint = 12345678;
        public var hudVisible:Boolean = true;
        public var sets:int = 0;
        public var hudSets:int = 0;
        private static var userInfoView:Object;
        public function getModel(name:String):Object { return name == "player.PlayerModel" ? player : null; }
        public static function install():void {
            var gifts:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.welfare.commands.NewOnlineGiftCommand") as Class;
            gifts["install"]();
            ExternalInterface.addCallback("fixtureRead", inspect);
            ExternalInterface.addCallback("fixtureEnter", enter);
            ExternalInterface.addCallback("fixtureManual", manual);
            ExternalInterface.addCallback("fixtureReset", reset);
            ExternalInterface.addCallback("fixtureHudReady", hudReady);
            ExternalInterface.addCallback("fixtureCombatChangeClick", combatChangeClick);
            ExternalInterface.addCallback("fixturePotionCount", potionCount);
        }
        public static function potionCount(count:int):void {
            var bag:Class = getDefinitionByName("bag.utils.BagUtils") as Class;
            bag["gain"](count);
        }
        public static function inspect():String {
            return '{"visible":' + singleton.player.otherPlayersBodyVisible + ',"hud":' + singleton.hudVisible + ',"sets":' + singleton.sets + ',"hudSets":' + singleton.hudSets + '}';
        }
        public static function enter():void { singleton.player.selfPlayer = {}; }
        public static function manual(visible:Boolean):void { singleton.player.otherPlayersBodyVisible = visible; singleton.hudVisible = visible; }
        public static function reset():void { singleton.player = {selfPlayer: {}, otherPlayersBodyVisible: true}; singleton.hudVisible = true; }
        public static function combatChangeClick():int { return userInfoView.clickCombatChange(); }
        public static function hudReady():String {
            var step:String = "layout class";
            try {
            var layout:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
            step = "view class";
            var view:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.hud.view.stateBar.StateBarView") as Class;
            step = "layout instance";
            var stage:Object = layout["singleton"].stage;
            step = "view instance";
            while (stage.numChildren) stage.removeChildAt(0);
            stage.addChild(new view());
            var userInfo:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.hud.view.userinfo.UserInfoView") as Class;
            userInfoView = new userInfo();
            var layer:Sprite = new Sprite();
            layer.addChild(userInfoView);
            stage.addChild(layer);
            return "ready";
            } catch (error:Error) { return step + ": " + error.toString(); }
        }
    }
}
