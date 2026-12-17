package easy.runtime {
    import flash.errors.IOError;
    import flash.utils.setTimeout;
    import flash.utils.clearTimeout;
    import flash.events.Event;
    import flash.events.ProgressEvent;
    import flash.utils.getTimer;
    import flash.events.ErrorEvent;
    import flash.events.IOErrorEvent;
    import flash.events.SecurityErrorEvent;
    import flash.net.Socket;
    public class GameSocket extends Socket {
        public function GameSocket(host:String = null, port:int = 0) {
            super();
            addEventListener(Event.CONNECT, didConnect);
            addEventListener(Event.CLOSE, remoteClosed, false, 1000);
            addEventListener(ProgressEvent.SOCKET_DATA, onTraffic, false, 1000);
            addEventListener(IOErrorEvent.IO_ERROR, failed);
            addEventListener(SecurityErrorEvent.SECURITY_ERROR, failed);
            if (host) connect(host, port);
        }
        private const owner:Object = Session.identity;
        internal var secondary:Boolean;
        internal var lastTraffic:int = -1;
        private function onTraffic(event:ProgressEvent):void { lastTraffic = getTimer(); }
        private var rejection:uint;

        // The game can supply a numeric destination for its second connection.
        // Accept canonical unicast IPv4 only, never local or special-use networks.
        private static function publicIPv4(host:String):Boolean {
            if (!/^(?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){3}$/.test(host)) return false;
            const parts:Array = host.split(".");
            for each (var part:String in parts) if (int(part) > 255) return false;
            const a:int = int(parts[0]), b:int = int(parts[1]), c:int = int(parts[2]);
            if (a == 0 || a == 10 || a == 127 || a >= 224) return false;
            if (a == 100 && b >= 64 && b <= 127 || a == 169 && b == 254 ||
                a == 172 && b >= 16 && b <= 31) return false;
            if (a == 192 && (b == 168 || b == 0 && (c == 0 || c == 2) || b == 88 && c == 99)) return false;
            if (a == 198 && (b == 18 || b == 19 || b == 51 && c == 100)) return false;
            return !(a == 203 && b == 0 && c == 113);
        }

        internal static function permitted(host:String, port:int, inGame:Boolean):Boolean {
            if (!host || port < 1 || port > 65535 || /[^a-zA-Z0-9.-]/.test(host)) return false;
            if (/^zone\.huoying\.qq\.com\.?$/i.test(host)) return true;
            if (inGame && publicIPv4(host)) return true;
            return inGame && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.huoying\.qq\.com\.?$/i.test(host);
        }
        override public function connect(host:String, port:int):void {
            if (!owner || owner !== Session.identity) return;
            cancelRejection();
            if (connected) throw new IOError("Socket already connected");
            lastTraffic = -1;
            secondary = Session.hasZoneSocket();
            if (!permitted(host, port, secondary)) {
                Session.connectionRejected(this);
                // Give the caller time to register its normal connection error handler.
                rejection = setTimeout(rejectConnection, 0);
                return;
            }
            Session.trackSocket(this);
            try { super.connect(host, port); }
            catch (error:Error) {
                Session.socketState(this, false, error.errorID);
                throw error;
            }
        }
        private function rejectConnection():void {
            rejection = 0;
            dispatchEvent(new SecurityErrorEvent(SecurityErrorEvent.SECURITY_ERROR, false, false,
                "Unexpected OL game server"));
        }
        private function cancelRejection():void {
            if (rejection) clearTimeout(rejection);
            rejection = 0;
        }
        override public function close():void {
            if (rejection) { cancelRejection(); return; }
            super.close();
        }
        private function remoteClosed(event:Event):void {
            Session.remoteClosed(this);
        }
        private function didConnect(event:Event):void { Session.socketState(this, true, 0); }
        private function failed(event:ErrorEvent):void {
            if (event.text != "Unexpected OL game server") Session.socketState(this, false, event.errorID);
        }
    }
}
