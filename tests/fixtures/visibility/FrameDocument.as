package fixture {
    import flash.display.MovieClip;
    import flash.utils.getDefinitionByName;
    public class FrameDocument extends MovieClip {
        public function FrameDocument() {
            super();
            var layout:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
            addChild(layout["singleton"]["stage"]);
        }
    }
}
