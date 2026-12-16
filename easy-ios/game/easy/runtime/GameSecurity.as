package easy.runtime {
    import flash.system.Security;

    public final class GameSecurity {
        public static const APPLICATION:String = Security.APPLICATION;
        public static const REMOTE:String = Security.REMOTE;
        public static const LOCAL_TRUSTED:String = Security.LOCAL_TRUSTED;
        public static const LOCAL_WITH_FILE:String = Security.LOCAL_WITH_FILE;
        public static const LOCAL_WITH_NETWORK:String = Security.LOCAL_WITH_NETWORK;

        public static function get sandboxType():String { return Security.sandboxType; }
        public static function get exactSettings():Boolean { return Security.exactSettings; }
        public static function set exactSettings(value:Boolean):void {
            if (sandboxType != APPLICATION) Security.exactSettings = value;
        }
        public static function allowDomain(...domains):void {
            if (sandboxType != APPLICATION) Security.allowDomain.apply(null, domains);
        }
        public static function allowInsecureDomain(...domains):void {
            if (sandboxType != APPLICATION) Security.allowInsecureDomain.apply(null, domains);
        }
        public static function loadPolicyFile(url:String):void {
            if (sandboxType != APPLICATION) Security.loadPolicyFile(url);
        }
        public static function showSettings(panel:String = "default"):void { Security.showSettings(panel); }
    }
}
