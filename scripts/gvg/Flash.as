package flash.utils {
    public function setTimeout(handler:Function, delay:Number):uint { return 0; }
    public function getDefinitionByName(name:String):Object { return null; }
}
package flash.external {
    public class ExternalInterface {
        public static function addCallback(name:String, handler:Function):void {}
    }
}
