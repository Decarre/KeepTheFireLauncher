package task.commands {
    import flash.events.Event;
    import flash.events.EventDispatcher;
    public final class RequestTaskListCommand extends EventDispatcher {
        public function call():void { dispatchEvent(new Event("finish")); }
    }
}
