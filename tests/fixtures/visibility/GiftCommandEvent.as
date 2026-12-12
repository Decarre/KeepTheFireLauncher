package com.tencent.morefun.framework.base {
    import flash.events.Event;
    public class CommandEvent extends Event {
        public static const FINISH:String = "fixtureFinish";
        public static const FAILD:String = "fixtureFail";
        public function CommandEvent(type:String) { super(type); }
    }
}
