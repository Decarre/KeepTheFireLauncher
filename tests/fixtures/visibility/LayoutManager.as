package com.tencent.morefun.naruto.plugin.ui.layer {
    import flash.display.Sprite;
    import flash.utils.getDefinitionByName;
    public class LayoutManager {
        public static var singleton:LayoutManager = new LayoutManager();
        public var stage:Sprite;
        public function LayoutManager() {
            var sprite:Class = getDefinitionByName("flash.display.Sprite") as Class;
            stage = new sprite();
        }
    }
}
