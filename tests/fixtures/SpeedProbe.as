package {
    import flash.external.ExternalInterface;
    import flash.utils.getTimer;
    import flash.utils.Timer;
    import flash.events.TimerEvent;
    public class SpeedProbe {
        private static var timer:Timer;
        private static var ticks:int=0;
        public static function install():void {
            ExternalInterface.addCallback("speedProbeClock", clock);
            ExternalInterface.addCallback("speedProbeEvents", events);
            timer=new Timer(100);timer.addEventListener(TimerEvent.TIMER,onTimer);timer.start();
        }
        private static function onTimer(event:TimerEvent):void { ticks++; }
        public static function events():int { return ticks; }
        public static function clock():int { return getTimer(); }
    }
}
