package bag.utils {
    public class BagUtils {
        private static var listener:Function;
        public static var model:Object = {
            items: [{id:10200009, num:4}],
            addEventListener: function(type:String, callback:Function):void { listener = callback; },
            removeEventListener: function(type:String, callback:Function):void { listener = null; }
        };
        public static function gain(count:int):void {
            model.items = [{id:10200009, num:count}];
            if (listener != null) listener({key:"itemsUpdate", newValue:model.items});
        }
    }
}
