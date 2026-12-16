package {
    import flash.display.Loader;
    import flash.display.Sprite;
    import flash.events.Event;
    import flash.events.IOErrorEvent;
    import flash.events.SecurityErrorEvent;
    import flash.filesystem.File;
    import flash.filesystem.FileMode;
    import flash.filesystem.FileStream;
    import flash.system.ApplicationDomain;
    import flash.system.LoaderContext;
    import flash.utils.ByteArray;

    public final class RuntimeProbe extends Sprite {
        private const loader:Loader = new Loader();

        public function RuntimeProbe() {
            const encoded:String = "__FIXTURE_HEX__";
            const bytes:ByteArray = new ByteArray();
            for (var index:uint = 0; index < encoded.length; index += 2) {
                bytes.writeByte(parseInt(encoded.substr(index, 2), 16));
            }
            bytes.position = 0;
            loader.contentLoaderInfo.addEventListener(Event.COMPLETE, complete);
            loader.contentLoaderInfo.addEventListener(IOErrorEvent.IO_ERROR, failed);
            loader.contentLoaderInfo.addEventListener(SecurityErrorEvent.SECURITY_ERROR, failed);
            const child:ApplicationDomain = new ApplicationDomain(ApplicationDomain.currentDomain);
            const context:LoaderContext = new LoaderContext(false, child);
            // The only bytecode loaded here is the local synthetic fixture compiled by build.sh.
            context.allowLoadBytesCodeExecution = true;
            try {
                loader.loadBytes(bytes, context);
            } catch (error:Error) {
                write("FAIL loadBytes " + error.errorID + " " + error.message);
            }
        }

        private function complete(event:Event):void {
            try {
                const result:String = Object(loader.content).prove();
                if (result != "fixture-ran-in-child-domain" ||
                    loader.contentLoaderInfo.applicationDomain == ApplicationDomain.currentDomain) {
                    write("FAIL fixture or domain mismatch");
                    return;
                }
                write("PASS " + result);
            } catch (error:Error) {
                write("FAIL invoke " + error.errorID + " " + error.message);
            }
        }

        private function failed(event:Event):void {
            write("FAIL " + event.toString());
        }

        private function write(result:String):void {
            var stream:FileStream = new FileStream();
            stream.open(File.applicationStorageDirectory.resolvePath("easy-runtime-result.txt"), FileMode.WRITE);
            stream.writeUTFBytes(result + "\n");
            stream.close();
        }
    }
}
