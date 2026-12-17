package easy.runtime {
    import flash.display.Sprite;
    import flash.events.Event;
    import flash.events.IOErrorEvent;
    import flash.events.SecurityErrorEvent;
    import flash.events.ErrorEvent;
    import flash.events.UncaughtErrorEvent;
    import flash.filesystem.File;
    import flash.filesystem.FileMode;
    import flash.filesystem.FileStream;
    import flash.net.URLRequest;
    import flash.system.ApplicationDomain;
    import flash.system.LoaderContext;
    import flash.utils.ByteArray;
    import flash.utils.clearTimeout;
    import flash.utils.getTimer;
    import flash.utils.setTimeout;

    public final class Session {
        private static var current:Session;
        private const loaders:Vector.<GameLoader> = new <GameLoader>[];
        private const requests:Vector.<GameURLLoader> = new <GameURLLoader>[];
        private const sockets:Vector.<GameSocket> = new <GameSocket>[];
        private const child:ApplicationDomain = new ApplicationDomain(ApplicationDomain.currentDomain);
        private var parent:Sprite;
        private var report:Function;
        private var timer:uint;
        private var phase:String = "下载游戏入口";
        private var connected:Boolean;

        private const identityKey:Object = {};
        internal static function get identity():Object { return current ? current.identityKey : null; }
        internal static function get domain():ApplicationDomain { return current ? current.child : null; }
        internal static function trackLoader(loader:GameLoader):void {
            if (current && current.loaders.indexOf(loader) < 0) current.loaders.push(loader);
        }
        private var lastAssetError:String = "";
        private var failedAssets:int;
        private var exceptionCount:int;
        public function sample():void {
            var online:int, ageMs:int = -1;
            for each (var socket:GameSocket in sockets) {
                if (socket.secondary || !socket.connected) continue;
                online++;
                if (socket.lastTraffic >= 0) ageMs = getTimer()-socket.lastTraffic;
            }
            ReconnectLog.add("network",online,ageMs,requests.length,failedAssets);
        }
        private var downs:uint, clicks:uint;
        public function noteInput(clicked:Boolean):void {
            if (clicked) clicks++; else downs++;
        }
        public function diagnostics():String {
            var primary:int, secondary:int, pending:int, oldest:int;
            var last:int = -1, other:int = -1;
            for each (var socket:GameSocket in sockets) {
                if (!socket.connected) continue;
                if (socket.secondary) { secondary++; other = Math.max(other,socket.lastTraffic); }
                else { primary++; last = Math.max(last,socket.lastTraffic); }
            }
            for each (var request:GameURLLoader in requests) if (request.loadingAsset) {
                pending++;
                oldest = Math.max(oldest, getTimer() - request.started);
            }
            return "主连接 " + primary + age(last) + " · 附加连接 " + secondary + age(other) +
                "\n静态资源加载中 " + pending + " · 最长等待 " + int(oldest/1000) + " 秒 · 失败 " + failedAssets + lastAssetError +
                "\n本次进场 · 按下 " + downs + " · 点击 " + clicks + " · 运行异常 " + exceptionCount;
        }
        private static function age(time:int):String {
            return time < 0 ? "" : "（" + int((getTimer()-time)/1000) + " 秒前收到数据）";
        }
        internal static function resourceFailure(code:int):void {
            if (current) current.lastAssetError = " · 最近错误 " + code;
            if (current && ++current.failedAssets <= 3) ReconnectLog.add("asset_error",code);
        }
        internal static function trackRequest(request:GameURLLoader):void {
            if (current && current.requests.indexOf(request) < 0) current.requests.push(request);
        }
        internal static function finishRequest(request:GameURLLoader):void {
            if (!current) return;
            var index:int = current.requests.indexOf(request);
            if (index >= 0) current.requests.splice(index, 1);
        }
        internal static function hasZoneSocket():Boolean {
            if (!current) return false;
            for each (var socket:GameSocket in current.sockets)
                if (!socket.secondary && socket.connected) return true;
            return false;
        }
        internal static function connectionRejected(socket:GameSocket):void {
            if (!current) return;
            if (current.sockets.indexOf(socket) < 0) current.sockets.push(socket);
            current.report((socket.secondary ? "跨服" : "区服") + "连接被本机阻止，地址或端口未通过校验");
        }
        internal static function remoteClosed(socket:GameSocket):void {
            const active:Boolean = current && current.sockets.indexOf(socket) >= 0;
            ReconnectLog.add("remote_close",int(socket.secondary),socket.lastTraffic < 0 ? -1 : getTimer()-socket.lastTraffic,int(active));
        }
        internal static function socketState(socket:GameSocket, success:Boolean, code:int):void {
            if (!current || current.sockets.indexOf(socket) < 0) return;
            ReconnectLog.add(success ? "connected" : "socket_error",int(socket.secondary),code);
            if (socket.secondary) {
                current.report(success ? "跨服网络连接已建立" : "跨服网络连接失败（" + code + "）");
                return;
            }
            if (success) current.connected = true;
            if (success && current.timer) { clearTimeout(current.timer); current.timer = 0; }
            current.report(success ? "已连接区服" : "区服连接中断（" + code + "），可返回续火后重试");
        }
        internal static function trackSocket(socket:GameSocket):void {
            if (!current) return;
            if (current.sockets.indexOf(socket) < 0) current.sockets.push(socket);
            ReconnectLog.add("connecting",int(socket.secondary));
            if (socket.secondary) current.report("正在建立跨服网络连接");
        }

        public static function accepts(entry:Object):Boolean {
            if (!entry || !/^\d{5,12}$/.test(String(entry.qq)) || !/^\d{1,8}$/.test(String(entry.zone))) return false;
            if (entry.fixture === true) return File.applicationDirectory.resolvePath("fixture.bin").exists;
            return Resources.ENTRY.test(String(entry.asset)) && entry.parameters &&
                entry.parameters.zone_id === entry.zone && entry.parameters.ip === "zone.huoying.qq.com" &&
                entry.cookies && entry.cookies.access_token is String && entry.cookies.openid is String &&
                entry.cookies.access_token.length > 0 && entry.cookies.openid.length > 0;
        }

        public function Session(layer:Sprite, notify:Function) {
            parent = layer;
            report = notify;
        }

        public function get zoneOnline():Boolean { return current === this && hasZoneSocket(); }

        public function get readyForTasks():Boolean {
            if (current !== this) return false;
            if (Browser.ticket.fixture === true && child.hasDefinition("base.ApplicationData")) return true;
            for each (var socket:GameSocket in sockets) if (socket.connected) return true;
            return false;
        }

        internal static function currentGameClass(name:String):Class {
            return current.resolveGameClass(name);
        }

        public function resolveGameClass(name:String):Class {
            if (current !== this) throw new Error("Inactive game");
            if (child.hasDefinition(name)) return child.getDefinition(name) as Class;
            for each (var loader:GameLoader in loaders) {
                var scope:ApplicationDomain;
                try { scope = loader.contentLoaderInfo.applicationDomain; }
                catch (error:Error) { continue; }
                if (scope && scope.hasDefinition(name)) return scope.getDefinition(name) as Class;
            }
            throw new Error("Missing game class: " + name);
        }

        public function start(entry:Object, onFixture:Function = null):void {
            if (current || !accepts(entry)) throw new ArgumentError("Invalid OL session");
            current = this;
            Browser.ticket = entry;
            DesktopFeatures.begin(entry);
            Purchases.begin(entry);
            Resources.directory = entry.asset ? String(entry.asset).replace(/entry\.swf$/, "") : null;
            const loader:GameLoader = new GameLoader();
            const context:LoaderContext = new LoaderContext(false, child);
            if (entry.parameters) context.parameters = entry.parameters;
            loader.uncaughtErrorEvents.addEventListener(UncaughtErrorEvent.UNCAUGHT_ERROR, uncaught);
            loader.contentLoaderInfo.addEventListener(Event.INIT, function(event:Event):void {
                if (current !== thisSession || entry.fixture === true || connected) return;
                ReconnectLog.add("init");
                phase = "初始化游戏与资源";
                report("正在初始化游戏与资源");
            });
            loader.contentLoaderInfo.addEventListener(IOErrorEvent.IO_ERROR, failed);
            loader.contentLoaderInfo.addEventListener(SecurityErrorEvent.SECURITY_ERROR, failed);
            loader.contentLoaderInfo.addEventListener(Event.COMPLETE, function(event:Event):void {
                if (current !== thisSession) return;
                ReconnectLog.add("loaded");
                if (entry.fixture === true) {
                    const proof:String = Object(loader.content).prove();
                    const pass:Boolean = proof === "passed" &&
                        loader.contentLoaderInfo.applicationDomain === child && validFixtureResources();
                    if (pass && onFixture != null) {
                        const denied:GameSocket = new GameSocket();
                        denied.connect("127.0.0.1", 443);
                        denied.addEventListener(SecurityErrorEvent.SECURITY_ERROR, function(e:SecurityErrorEvent):void {
                            if (current !== thisSession) return;
                            if (denied.connected || e.text != "Unexpected OL game server") {
                                fixtureResult("FAIL invalid destination accepted");
                                return;
                            }
                            Object(loader.content).proveModelDomains(function(valid:Boolean):void {
                                if (current !== thisSession) return;
                                if (valid) Object(loader.content).proveInteraction(function(pass:Boolean):void {
                                    if (current !== thisSession) return;
                                    if (pass) onFixture(child);
                                    else fixtureResult("FAIL child click after re-entry");
                                });
                                else fixtureResult("FAIL model movies reused a class or ignored their requested domain");
                            });
                        });
                    } else fixtureResult("FAIL wrong fixture context " + proof);
                    return;
                }
                if (!connected) {
                    phase = "等待区服连接";
                    report("已载入游戏入口，正在加载核心资源");
                }
            });
            const thisSession:Session = this;
            parent.addChild(loader);
            report("正在加载 OL 入口");
            if (entry.fixture === true) {
                var stream:FileStream = new FileStream();
                var bytes:ByteArray = new ByteArray();
                stream.open(File.applicationDirectory.resolvePath("fixture.bin"), FileMode.READ);
                stream.readBytes(bytes);
                stream.close();
                loader.loadBytes(bytes, context);
            } else {
                timer = setTimeout(function():void {
                    if (current === thisSession && !connected) report(phase + "超时，可返回续火后重试");
                }, 35000);
                loader.load(new URLRequest(entry.asset), context);
            }
        }

        private static function validFixtureResources():Boolean {
            const saved:String = Resources.directory;
            const directory:String = "https://res.huoying.qq.com/NarutoBeta11.42Build302/";
            Resources.directory = directory;
            var valid:Boolean;
            try {
                valid = GameSocket.permitted("zone.huoying.qq.com", 443, false) &&
                    !GameSocket.permitted("test.huoying.qq.com", 443, false) &&
                    GameSocket.permitted("test.huoying.qq.com", 443, true) &&
                    !GameSocket.permitted("test.huoying.qq.com.invalid", 443, true) &&
                    !GameSocket.permitted("1.2.3.4", 443, false) &&
                    GameSocket.permitted("1.2.3.4", 443, true) &&
                    !GameSocket.permitted("127.0.0.1", 443, true) &&
                    !GameSocket.permitted("169.254.169.254", 80, true) &&
                    !GameSocket.permitted("10.0.0.1", 443, true) &&
                    !GameSocket.permitted("192.168.1.1", 443, true) &&
                    !GameSocket.permitted("172.16.0.1", 443, true) &&
                    !GameSocket.permitted("100.64.0.1", 443, true) &&
                    !GameSocket.permitted("0177.0.0.1", 443, true) &&
                    !GameSocket.permitted("1.2.3.256", 443, true) &&
                    !GameSocket.permitted("test.huoying.qq.com", 65536, true) &&
                    Resources.request(new URLRequest("app:/resource.cfg")).url == directory + "resource.cfg" &&
                    Resources.request(new URLRequest("NarutoBeta11.42Build301/flash/core/LoginConfig.xml")).url ==
                        "https://res.huoying.qq.com/NarutoBeta11.42Build301/flash/core/LoginConfig.xml" &&
                    validReportRequests();
            } finally { Resources.directory = saved; }
            return valid;
        }

        private static function validReportRequests():Boolean {
            const url:String = "https://report.huoying.qq.com/fcgi-bin/oss_report.fcgi?sample=1";
            const post:URLRequest = new URLRequest(url);
            post.method = "POST";
            post.data = "fixture=1";
            if (Resources.networkRequest(post) !== post || post.url != url || post.method != "POST" ||
                post.data !== "fixture=1" || post.manageCookies || post.authenticate || post.followRedirects) return false;
            if (Resources.networkRequest(new URLRequest("http://ied-tqosweb.qq.com:8001")).url !=
                "https://ied-tqosweb.qq.com:8001") return false;
            try { Resources.request(new URLRequest(url)); return false; } catch (blocked:SecurityError) {}
            for each (var invalid:String in ["https://report.huoying.qq.com.invalid/fcgi-bin/a",
                "https://report.huoying.qq.com/fcgi-bin/../a", "https://ied-tqosweb.qq.com:8002/",
                "https://ied-tqosweb.qq.com:8001@invalid.example/"]) {
                try { Resources.networkRequest(new URLRequest(invalid)); return false; }
                catch (denied:SecurityError) {}
            }
            return true;
        }

        private function failed(event:Event):void {
            if (current !== this) return;
            if (timer) { clearTimeout(timer); timer = 0; }
            const error:ErrorEvent = event as ErrorEvent;
            ReconnectLog.add("load_error",error ? error.errorID : 0);
            report("OL 入口加载失败（" + (error ? error.errorID : 0) + "），可返回续火后重试");
            if (Browser.ticket.fixture === true) fixtureResult("FAIL AS3 fixture could not load");
        }

        private function uncaught(event:UncaughtErrorEvent):void {
            if (current !== this) return;
            if (timer) { clearTimeout(timer); timer = 0; }
            if (event.error is SecurityErrorEvent && SecurityErrorEvent(event.error).text == "Unexpected OL game server") return;
            const error:Error = event.error as Error;
            if (++exceptionCount <= 5) ReconnectLog.add("uncaught",error ? error.errorID : 0);
            if (Browser.ticket.fixture === true) fixtureResult("FAIL unstaged exception " + (error ? error.errorID : 0));
            else report(phase + "失败（" + (error ? error.errorID : 0) + "），可返回续火后重试");
        }

        public function close():void {
            if (current !== this) return;
            sample();
            ReconnectLog.add("closing",sockets.length,loaders.length,requests.length);
            current = null;
            SessionTimers.clear();
            if (timer) { clearTimeout(timer); timer = 0; }
            Purchases.clear();
            DesktopFeatures.clear();
            Browser.clear();
            Resources.directory = null;
            for each (var socket:GameSocket in sockets) {
                try { socket.close(); } catch (error:Error) {}
            }
            // Tear down dependent movies before unloading the entry that owns them.
            for (var i:int = loaders.length - 1; i >= 0; --i) loaders[i].release();
            sockets.length = 0;
            for each (var request:GameURLLoader in requests) {
                try { request.close(); } catch (error:Error) {}
            }
            requests.length = 0;
            loaders.length = 0;
            if (parent.numChildren) parent.removeChildren();
        }

        private static function fixtureResult(result:String):void {
            const stream:FileStream = new FileStream();
            stream.open(File.applicationStorageDirectory.resolvePath("easy-game-result.txt"), FileMode.WRITE);
            stream.writeUTFBytes(result + "\n");
            stream.close();
        }
    }
}
