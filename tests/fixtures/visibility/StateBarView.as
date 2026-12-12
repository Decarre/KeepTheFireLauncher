package com.tencent.morefun.naruto.plugin.hud.view.stateBar {
    import flash.display.Sprite;
    import flash.display.MovieClip;
    import flash.utils.getDefinitionByName;
    import base.ApplicationData;
    public class StateBarView extends Sprite {
        private var eye:MovieClip;
        public function StateBarView() {
            super();
            var symbol:Class = getDefinitionByName("fixture.VisibilityEye") as Class;
            eye = new symbol(); eye.name = "otherPlayerVisibleBtn"; addChild(eye);
        }
        public function updatePlayerVisBtn(visible:Boolean):void {
            eye.gotoAndStop(visible ? "show" : "hide");
            ApplicationData.singleton.hudVisible = visible;
            ApplicationData.singleton.hudSets++;
        }
        public function get label():String { return eye.currentLabel; }
    }
}
