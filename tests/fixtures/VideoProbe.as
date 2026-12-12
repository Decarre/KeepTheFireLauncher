package {
    import flash.display.Sprite;
    import flash.external.ExternalInterface;
    import flash.utils.getDefinitionByName;
    public class VideoProbe extends Sprite {
        private static var root:Sprite;
        private static var stream:Object;
        private static var video:Object;
        private static var status:String = "idle";
        private static var render:String = "unknown";
        public function VideoProbe() { super(); root = this; }
        public static function install():void {
            ExternalInterface.addCallback("videoPlay", play);
            ExternalInterface.addCallback("videoState", state);
        }
        public static function play(url:String):void {
            if (stream) stream.close();
            if (video) root.removeChild(video);
            var connectionClass:Class = getDefinitionByName("flash.net.NetConnection") as Class;
            var streamClass:Class = getDefinitionByName("flash.net.NetStream") as Class;
            var videoClass:Class = getDefinitionByName("flash.media.Video") as Class;
            var connection:Object = new connectionClass(); connection.connect(null);
            stream = new streamClass(connection);
            stream.client = {onMetaData:function(data:Object):void {}, onPlayStatus:function(data:Object):void {}};
            stream.addEventListener("netStatus", function(event:Object):void { status = event.info.code; });
            video = new videoClass(640, 360);
            video.addEventListener("renderState", function(event:Object):void { render = event.status; });
            root.addChild(video); video.attachNetStream(stream); stream.play(url);
        }
        public static function state():String {
            if (!stream) return '{"status":"idle"}';
            return '{"status":"' + status + '","render":"' + render + '","time":' + stream.time + ',"decoded":' + stream.decodedFrames + ',"loaded":' + stream.bytesLoaded + '}';
        }
    }
}
