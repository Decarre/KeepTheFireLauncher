package fixture {
    import flash.events.Event;
    public class GiftPopupEvent extends Event {
        public var box:Object;
        public function GiftPopupEvent(value:Object) {
            super("boxShow");
            box = value;
        }
    }
}
