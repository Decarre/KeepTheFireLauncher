package easy.runtime {
    public final class Browser {
        internal static var ticket:Object;
        private static var callbacks:Object = {};

        public static function get available():Boolean { return ticket != null; }
        public static function get objectID():String { return "entry"; }
        public static var marshallExceptions:Boolean;

        public static function addCallback(name:String, callback:Function):void {
            callbacks[name] = callback;
        }

        public static function call(name:String, ...arguments):* {
            if (!ticket) return null;
            const key:String = String(arguments[0]);
            switch (name) {
                case "easyReportMerchantPreference": Purchases.preference(arguments[0] === true,arguments[1]); return null;
                case "easyReportMerchantPurchase": Purchases.receipt(arguments[0]); return null;
                case "easyReadNinjaPins": return DesktopFeatures.read(int(arguments[0]));
                case "easySetNinjaPin": return DesktopFeatures.setPin(int(arguments[0]),uint(arguments[1]),arguments[2] === true);
                case "getUin": return ticket.qq;
                case "getCookie": return ticket.cookies && ticket.cookies.hasOwnProperty(key) ? ticket.cookies[key] : "";
                case "getUrlParam": return ticket.page && ticket.page.hasOwnProperty(key) ? ticket.page[key] : null;
                case "window.navigator.userAgent.toLowerCase": return String(ticket.userAgent).toLowerCase();
            }
            return null;
        }

        internal static function clear():void {
            ticket = null;
            callbacks = {};
        }
    }
}
