package easy.runtime {
    import flash.net.SharedObject;
    import flash.utils.setTimeout;

    // Only fixed event names and numeric counters. Never serialize an entry or an error object.
    public final class ReconnectLog {
        private static var rows:Array = [];
        private static var store:SharedObject;
        private static var publish:Function;
        private static var pending:Boolean;
        private static var epoch:uint;
        public static function init(callback:Function):void {
            publish = callback;
            try {
                store = SharedObject.getLocal("easy_reconnect_v1");
                if (store.data.rows is Array) rows = store.data.rows.slice(-120);
            } catch (ignored:Error) {}
            add("boot");
        }
        public static function next():void { epoch++; add("entry"); }
        public static function add(event:String, a:int=0, b:int=0, c:int=0, d:int=0):void {
            rows.push([new Date().time,epoch,event,a,b,c,d]);
            if (rows.length > 120) rows.shift();
            if (!pending) {
                pending = true;
                setTimeout(flush, 250);
            }
        }
        public static function clear():void { rows = []; flush(); }
        public static function flush():void {
            pending = false;
            var saved:Boolean = false;
            try {
                if (store) {
                    store.data.rows = rows.concat();
                    saved = store.flush() == "flushed";
                }
            } catch (ignored:Error) {}
            try { if (publish != null) publish({reconnect:rows,saved:saved}); }
            catch (unavailable:Error) {}
        }
    }
}
