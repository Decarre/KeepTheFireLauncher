package easy.runtime {
    import flash.utils.setTimeout;
    import flash.utils.clearTimeout;
    import flash.utils.setInterval;
    import flash.utils.clearInterval;

    // Only timers imported by the child SWFs are scoped. The AIR host keeps its own timers.
    internal final class SessionTimers {
        private static var active:Object = {};
        internal static function schedule(fn:Function,delay:Number,args:Array,repeat:Boolean):uint {
            const owner:Object = Session.identity;
            if (!owner) return 0;
            var id:uint;
            const invoke:Function = function():void {
                if (owner !== Session.identity || active[id] !== invoke) return;
                if (!repeat) delete active[id];
                fn.apply(null,args);
            };
            id = repeat ? setInterval(invoke,delay) : setTimeout(invoke,delay);
            active[id] = invoke;
            return id;
        }
        internal static function cancel(id:uint):void {
            if (!active.hasOwnProperty(id)) return;
            delete active[id];
            clearInterval(id);
            clearTimeout(id);
        }
        internal static function clear():void {
            const old:Object = active;
            active = {};
            for (var key:String in old) {
                clearInterval(uint(key));
                clearTimeout(uint(key));
            }
        }
    }
}
