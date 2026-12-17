package easy.runtime {
    import flash.events.Event;
    import flash.events.IOErrorEvent;
    import flash.events.SecurityErrorEvent;
    import flash.net.URLLoader;
    import flash.net.URLRequest;
    import flash.utils.getTimer;

    public class GameURLLoader extends URLLoader {
        private const owner:Object = Session.identity;
        private var downloading:Boolean;
        internal var loadingAsset:Boolean;
        internal var started:int;

        public function GameURLLoader(request:URLRequest = null) {
            super();
            addEventListener(Event.COMPLETE, stopped);
            addEventListener(IOErrorEvent.IO_ERROR, stopped);
            addEventListener(SecurityErrorEvent.SECURITY_ERROR, stopped);
            if (request) load(request);
        }

        public override function load(request:URLRequest):void {
            if (!owner || owner !== Session.identity) return;
            if (downloading) close();
            request = Resources.networkRequest(request);
            loadingAsset = request.method == "GET" && request.url.indexOf("https://res.huoying.qq.com/") == 0;
            started = getTimer();
            super.load(request);
            downloading = true;
            Session.trackRequest(this);
        }

        public override function close():void {
            const wasDownloading:Boolean = downloading;
            stopped(null);
            if (wasDownloading) super.close();
        }

        private function stopped(event:Event):void {
            if (event && owner !== Session.identity) { event.stopImmediatePropagation(); return; }
            if (loadingAsset && event is IOErrorEvent) Session.resourceFailure(IOErrorEvent(event).errorID);
            loadingAsset = false;
            downloading = false;
            Session.finishRequest(this);
        }
    }
}
