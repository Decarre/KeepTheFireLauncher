package easy.runtime {
    import flash.display.Loader;
    import flash.events.Event;
    import flash.events.IOErrorEvent;
    import flash.events.SecurityErrorEvent;
    import flash.net.URLLoaderDataFormat;
    import flash.net.URLRequest;
    import flash.system.ApplicationDomain;
    import flash.system.LoaderContext;
    import flash.utils.ByteArray;

    public class GameLoader extends Loader {
        private const owner:Object = Session.identity;
        private var download:GameURLLoader;

        public override function load(request:URLRequest, context:LoaderContext = null):void {
            if (!owner || owner !== Session.identity) return;
            stopDownload();
            request = Resources.request(request);
            if (!/\.swf(?:[?#]|$)/i.test(request.url)) {
                super.load(request, context);
                return;
            }
            download = new GameURLLoader();
            download.dataFormat = URLLoaderDataFormat.BINARY;
            download.addEventListener(IOErrorEvent.IO_ERROR, forward);
            download.addEventListener(SecurityErrorEvent.SECURITY_ERROR, forward);
            download.addEventListener(Event.COMPLETE, function(event:Event):void {
                if (owner !== Session.identity || event.currentTarget !== download) return;
                var bytes:ByteArray = ByteArray(download.data);
                stopDownload();
                try { loadBytes(bytes, context); }
                catch (error:Error) {
                    contentLoaderInfo.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, "", error.errorID));
                }
            });
            Session.trackLoader(this);
            download.load(request);
        }

        public override function loadBytes(bytes:ByteArray, context:LoaderContext = null):void {
            if (!owner || owner !== Session.identity) return;
            const isMovie:Boolean = bytes.length >= 3 && (bytes[0] == 67 || bytes[0] == 70 || bytes[0] == 90) &&
                bytes[1] == 87 && bytes[2] == 83;
            if (isMovie) {
                if (!Session.domain) throw new SecurityError("No active OL session");
                // Shared game libraries specify a domain. Independent movies
                // need sibling domains so identical exported classes stay distinct.
                const domain:ApplicationDomain = context && context.applicationDomain && context.applicationDomain !== ApplicationDomain.currentDomain ?
                    context.applicationDomain : new ApplicationDomain(Session.domain);
                const scoped:LoaderContext = new LoaderContext(context && context.checkPolicyFile, domain);
                if (context) {
                    scoped.parameters = context.parameters;
                    scoped.imageDecodingPolicy = context.imageDecodingPolicy;
                    scoped.requestedContentParent = context.requestedContentParent;
                }
                scoped.allowLoadBytesCodeExecution = true;
                Session.trackLoader(this);
                super.loadBytes(SwfImports.adapt(bytes), scoped);
            } else super.loadBytes(bytes, context);
        }

        private function forward(event:Event):void {
            if (owner !== Session.identity || event.currentTarget !== download) return;
            stopDownload();
            contentLoaderInfo.dispatchEvent(event.clone());
        }

        private function stopDownload():void {
            if (!download) return;
            const old:GameURLLoader = download;
            download = null;
            try { old.close(); } catch (error:Error) {}
        }

        internal function release():void {
            stopDownload();
            try { unloadAndStop(true); } catch (error:Error) {}
        }
    }
}
