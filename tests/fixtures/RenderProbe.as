package {
    import flash.display.Sprite;
    import flash.events.Event;
    import flash.external.ExternalInterface;
    import flash.text.TextField;
    import flash.text.TextFormat;
    import flash.utils.getTimer;
    public class RenderProbe extends Sprite {
        private static var root:RenderProbe;
        private var tiles:Array = [];
        private var frames:int = 0;
        public static function install():void { ExternalInterface.addCallback("renderStats", stats); }
        public function RenderProbe() {
            root = this; stage.frameRate = 60;
            graphics.beginFill(0xe8edf2); graphics.drawRect(0,0,960,540); graphics.endFill();
            for (var i:int=0;i<240;i++) {
                var tile:Sprite = new Sprite();
                tile.graphics.beginFill(0x445566+i*17);tile.graphics.drawRect(0,0,52,28);tile.graphics.endFill();
                tile.x=(i%16)*60;tile.y=int(i/16)*34;addChild(tile);tiles.push(tile);
            }
            for (var j:int=0;j<30;j++) {
                var text:TextField = new TextField();text.defaultTextFormat=new TextFormat("Microsoft YaHei",16,0xffffff);
                text.text="火影忍者 流畅度测试 12345";text.width=250;text.height=26;text.x=(j%3)*310;text.y=int(j/3)*48;addChild(text);
            }
            addEventListener(Event.ENTER_FRAME, animate);
        }
        private function animate(event:Event):void {
            frames++;
            for(var i:int=0;i<tiles.length;i++){var tile:Sprite=tiles[i] as Sprite;tile.x=(i%16)*60+(frames%20);tile.alpha=0.6+(frames%20)*0.02;}
        }
        public static function stats():String { return '{"frames":'+(root?root.frames:0)+',"clock":'+getTimer()+'}'; }
    }
}
