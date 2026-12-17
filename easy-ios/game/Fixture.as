package {
    import task.defs.TaskTypeDef;
    import com.tencent.morefun.naruto.plugin.ui.box.BoxManager;
    import world.SceneConfig;
    import base.ApplicationData;
    import def.ModelDef;
    import task.commands.RequestTaskListCommand;
    import flash.display.Loader;
    import flash.display.Sprite;
    import flash.external.ExternalInterface;
    import flash.events.Event;
    import flash.events.MouseEvent;
    import flash.utils.setTimeout;
    import flash.utils.setInterval;
    import flash.utils.clearInterval;
    import flash.events.IOErrorEvent;
    import flash.events.SecurityErrorEvent;
    import flash.filesystem.File;
    import flash.filesystem.FileMode;
    import flash.filesystem.FileStream;
    import flash.system.ApplicationDomain;
    import flash.system.LoaderContext;
    import flash.utils.ByteArray;
    import flash.net.URLRequest;
    import flash.net.sendToURL;
    import flash.system.Security;

    public final class Fixture extends Sprite {
        // Minimal models are linked only into the synthetic simulator movie.
        private const models:Array = [ApplicationData, ModelDef, RequestTaskListCommand, TaskTypeDef, BoxManager, SceneConfig];
        public function Fixture() {
            if (stage) attach(null);
            else addEventListener(Event.ADDED_TO_STAGE, attach);
        }

        private function attach(event:Event):void {
            removeEventListener(Event.ADDED_TO_STAGE, attach);
            stage.addEventListener(Event.RESIZE, paint, false, 0, true);
            paint(null);
        }

        private function paint(event:Event):void {
            graphics.clear();
            graphics.beginFill(0x30495A);
            graphics.drawRect(0, 0, stage.stageWidth, stage.stageHeight);
            graphics.endFill();
            graphics.lineStyle(5, 0xA6D7CE);
            graphics.drawRect(5, 5, Math.max(0, stage.stageWidth - 10), Math.max(0, stage.stageHeight - 10));
        }

        // Exercise a real child display object on every re-entry, without invoking live game actions.
        public function proveInteraction(done:Function):void {
            const icon:Sprite = new Sprite();
            icon.graphics.beginFill(0xffffff);
            icon.graphics.drawRect(0,0,18,18);
            icon.graphics.endFill();
            addChild(icon);
            var clicked:int;
            icon.addEventListener(MouseEvent.CLICK,function(event:MouseEvent):void { clicked++; });
            var repeat:uint = setInterval(function():void {
                clearInterval(repeat);
                icon.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));
                setTimeout(function():void {
                    if (icon.parent) icon.parent.removeChild(icon);
                    done(clicked == 1 && stage != null);
                },0);
            },1);
        }

        public function proveModelDomains(done:Function):void {
            const requested:ApplicationDomain = new ApplicationDomain(ApplicationDomain.currentDomain);
            loadModel("a", new LoaderContext(false, requested), function(first:Loader):void {
                if (!first || first.contentLoaderInfo.applicationDomain !== requested ||
                    Object(first.content).variant !== "a") { done(false); return; }
                loadModel("b", null, function(second:Loader):void {
                    if (!second || second.contentLoaderInfo.applicationDomain === requested ||
                        Object(second.content).variant !== "b") { done(false); return; }
                    loadModel("a", null, function(third:Loader):void {
                        if (!third || third.contentLoaderInfo.applicationDomain === requested ||
                            third.contentLoaderInfo.applicationDomain === second.contentLoaderInfo.applicationDomain ||
                            Object(third.content).variant !== "a") { done(false); return; }
                        third.unloadAndStop(false);
                        repeatMovie(third, 0, done);
                    });
                });
            });
        }

        private function repeatMovie(loader:Loader, count:int, done:Function):void {
            const next:String = count % 2 ? "a" : "b";
            loadModel(next, null, function(movie:Loader):void {
                if (!movie || Object(movie.content).variant !== next) { done(false); return; }
                if (count == 5) { done(true); return; }
                movie.unload();
                repeatMovie(movie, count + 1, done);
            }, loader);
        }

        private function loadModel(variant:String, context:LoaderContext, done:Function, reuse:Loader = null):void {
            const input:FileStream = new FileStream();
            const bytes:ByteArray = new ByteArray();
            input.open(File.applicationDirectory.resolvePath("fixture-model-" + variant + ".bin"), FileMode.READ);
            input.readBytes(bytes);
            input.close();
            const loader:Loader = reuse || new Loader();
            const finish:Function = function(event:Event):void {
                loader.contentLoaderInfo.removeEventListener(Event.COMPLETE, finish);
                loader.contentLoaderInfo.removeEventListener(IOErrorEvent.IO_ERROR, finish);
                loader.contentLoaderInfo.removeEventListener(SecurityErrorEvent.SECURITY_ERROR, finish);
                done(event.type == Event.COMPLETE ? loader : null);
            };
            loader.contentLoaderInfo.addEventListener(Event.COMPLETE, finish);
            loader.contentLoaderInfo.addEventListener(IOErrorEvent.IO_ERROR, finish);
            loader.contentLoaderInfo.addEventListener(SecurityErrorEvent.SECURITY_ERROR, finish);
            loader.loadBytes(bytes, context);
        }

        public function prove():String {
            if (!ApplicationDomain.currentDomain.hasDefinition("EasyNinjaPins")) return "missing pin helper";
            const list:Array = ExternalInterface.call("easyReadNinjaPins", 0) as Array;
            if (!list) return "missing pin storage";
            if (list.indexOf(77) >= 0) ExternalInterface.call("easySetNinjaPin",0,77,false);
            if (!ExternalInterface.call("easySetNinjaPin",0,77,true) ||
                ExternalInterface.call("easyReadNinjaPins",0).indexOf(77) < 0 ||
                !ExternalInterface.call("easySetNinjaPin",0,77,false)) return "failed pin toggle";
            Security.allowDomain("game.huoying.qq.com");
            // Exercise the adapter without ever contacting a real reporting server.
            try {
                sendToURL(new URLRequest("https://ied-tqosweb.qq.com.invalid:8001/"));
                return "unexpected reporting origin accepted";
            } catch (blocked:SecurityError) {}
            return ExternalInterface.available && ExternalInterface.call("getUin") == "12345678" ?
                "passed" : "missing session adapter";
        }
    }
}
