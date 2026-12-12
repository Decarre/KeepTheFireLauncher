package com.tencent.morefun.naruto.plugin.hud.view.userinfo {
    import flash.display.Sprite;
    import flash.events.MouseEvent;

    public class UserInfoView extends Sprite {
        private var button:Sprite;
        private var opens:int;

        public function UserInfoView() {
            super();
            var skin:Sprite = new Sprite();
            button = new Sprite();
            button.name = "combatChange_mc";
            button.visible = false;
            button.addEventListener(MouseEvent.CLICK, function(event:MouseEvent):void { opens++; });
            skin.addChild(button);
            addChild(skin);
        }

        public function clickCombatChange():int {
            if (button.visible) button.dispatchEvent(new MouseEvent(MouseEvent.CLICK));
            return opens;
        }
    }
}
