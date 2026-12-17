package {
    import easy.runtime.gameSetTimeout;
    import easy.runtime.gameClearTimeout;
    import easy.runtime.gameSetInterval;
    import easy.runtime.gameClearInterval;
    import easy.runtime.Session;
    import easy.runtime.ReconnectLog;
    import flash.utils.Dictionary;
    import easy.runtime.DesktopFeatures;
    import flash.utils.ByteArray;
    import easy.runtime.GameSecurity;
    import easy.runtime.sendGameRequest;
    import flash.display.Sprite;
    import flash.display.Stage;
    import flash.display.DisplayObject;
    import flash.display.BitmapData;
    import flash.geom.Matrix;
    import flash.geom.Rectangle;
    import flash.media.SoundMixer;
    import flash.media.SoundTransform;
    import flash.events.Event;
    import flash.events.MouseEvent;
    import flash.events.StatusEvent;
    import flash.external.ExtensionContext;
    import flash.filesystem.File;
    import flash.filesystem.FileMode;
    import flash.filesystem.FileStream;
    import flash.system.ApplicationDomain;
    import flash.text.TextField;
    import flash.text.TextFormat;
    import flash.utils.setTimeout;
    import flash.utils.getTimer;

    public final class EasyGame extends Sprite {
        // Keep the adapters in the parent domain for SWF imports at runtime.
        private static const SETTIMEOUT_ADAPTER:Function = gameSetTimeout;
        private static const CLEARTIMEOUT_ADAPTER:Function = gameClearTimeout;
        private static const SETINTERVAL_ADAPTER:Function = gameSetInterval;
        private static const CLEARINTERVAL_ADAPTER:Function = gameClearInterval;
        private static const SECURITY_ADAPTER:Class = GameSecurity;
        private static const SEND_ADAPTER:Function = sendGameRequest;
        private var hostStage:Stage;
        private var gameLayer:Sprite = new Sprite();
        private var bridge:ExtensionContext;
        private var session:Session;
        private var generation:uint;
        private var taskBridge:TaskController;
        private var previousQuality:String;
        private var previousRate:Number;
        private var previousSound:SoundTransform;

        private var currentEntry:Object;
        private var fpsStart:int;
        private var frames:uint;
        private function countFrame(event:Event):void {
            frames++;
            const now:int = getTimer();
            if (now - fpsStart < 1000) return;
            bridge.call("taskBridgeState", JSON.stringify({fps:Math.round(1000 * frames / (now - fpsStart))}));
            frames = 0;
            fpsStart = now;
        }

        private function applyDisplay(settings:Object):void {
            if (!previousSound) {
                previousQuality = hostStage.quality;
                previousRate = hostStage.frameRate;
                previousSound = SoundMixer.soundTransform;
            }
            if (!settings) return;
            if (["low","medium","high"].indexOf(settings.flashQuality) >= 0) hostStage.quality = settings.flashQuality;
            hostStage.frameRate = [24,30,45,60].indexOf(settings.gameFrameRate) >= 0 ? settings.gameFrameRate : previousRate;
            if (settings.showFPS === true) {
                if (!hasEventListener(Event.ENTER_FRAME)) {
                    fpsStart = getTimer();
                    frames = 0;
                    addEventListener(Event.ENTER_FRAME, countFrame);
                }
            } else removeEventListener(Event.ENTER_FRAME, countFrame);
            if (settings.audioVolume >= 0 && settings.audioVolume <= 100)
                SoundMixer.soundTransform = new SoundTransform(settings.muted === true ? 0 : settings.audioVolume / 100);
        }

        private function configureDisplay(settings:Object):Object {
            applyDisplay(settings);
            currentEntry.display = settings;
            return {quality:hostStage.quality.toLowerCase(), fps:hostStage.frameRate,
                volume:Math.round(SoundMixer.soundTransform.volume * 100)};
        }

        private var preview:BitmapData;
        private function renderPreview():void {
            try {
                if (!session || !stage || !stage.stageWidth || !stage.stageHeight) {
                    bridge.call("previewFrame");
                    return;
                }
                if (!preview) preview = new BitmapData(480,270,true,0xff000000);
                preview.fillRect(preview.rect,0xff000000);
                const layout:String = currentEntry && currentEntry.display ? currentEntry.display.pipLayout : "fill";
                const sx:Number = 480/stage.stageWidth, sy:Number = 270/stage.stageHeight;
                const scale:Number = layout == "fit" ? Math.min(sx,sy) : Math.max(sx,sy)*(layout == "focus" ? 1.12 : 1);
                const dx:Number = (480-stage.stageWidth*scale)/2, dy:Number = (270-stage.stageHeight*scale)/2;
                // Keep off-stage map sprites out of the letterbox margins.
                const clip:Rectangle = preview.rect.intersection(new Rectangle(dx,dy,stage.stageWidth*scale,stage.stageHeight*scale));
                preview.draw(stage,new Matrix(scale,0,0,scale,dx,dy),null,null,clip,true);
                bridge.call("previewFrame",preview);
            } catch (error:Error) { bridge.call("previewFrame"); }
        }

        private function clearTools():void {
            if (preview) { preview.dispose(); preview = null; }
            removeEventListener(Event.ENTER_FRAME, countFrame);
            if (taskBridge) taskBridge.stop();
            taskBridge = null;
            if (!previousSound) return;
            hostStage.quality = previousQuality;
            hostStage.frameRate = previousRate;
            SoundMixer.soundTransform = previousSound;
            previousSound = null;
        }
        private var pendingEntry:Object;
        private var priorFixture:ApplicationDomain;
        private var fixtureSession:Session;
        private var fixtureRoot:Object;
        private var fixtureCount:uint;

        public function EasyGame() {
            if (stage) init(null);
            else addEventListener(Event.ADDED_TO_STAGE, init);
        }

        private function init(event:Event):void {
            removeEventListener(Event.ADDED_TO_STAGE, init);
            hostStage = stage;
            hostStage.addEventListener(MouseEvent.MOUSE_DOWN, countInput, true, int.MAX_VALUE);
            hostStage.addEventListener(MouseEvent.CLICK, countInput, true, int.MAX_VALUE);
            stage.align = "TL";
            stage.scaleMode = "noScale";
            stage.color = 0x15171F;
            addChild(gameLayer);
            bridge = ExtensionContext.createExtensionContext("local.keepthefire.easyios.bridge", null);
            if (!bridge) {
                const errorLabel:TextField = new TextField();
                errorLabel.defaultTextFormat = new TextFormat("_sans", 20, 0xffb36d);
                errorLabel.width = 340;
                errorLabel.text = "无法建立 iOS 启动器";
                addChild(errorLabel);
                return;
            }
            ReconnectLog.init(function(data:Object):void {
                bridge.call("taskBridgeState", JSON.stringify(data));
            });
            DesktopFeatures.digest = function(bytes:ByteArray):String {
                return bridge.call("sha256",bytes) as String;
            };
            DesktopFeatures.notify = function(message:String):void {
                bridge.call("taskBridgeState", JSON.stringify({feature:message}));
            };
            bridge.addEventListener(StatusEvent.STATUS, receive);
            setTimeout(showLauncher, 400);
            setTimeout(showLauncher, 1250);
        }

        private function showLauncher():void {
            if (!session && !pendingEntry && bridge) bridge.call("show");
        }

        private function countInput(e:MouseEvent):void {
            if (session) session.noteInput(e.type == MouseEvent.CLICK);
        }

        private const retired:Dictionary = new Dictionary(true);
        private function checkOldRoot(event:Event):void {
            const node:DisplayObject = event.target as DisplayObject;
            if (!node || node.parent !== hostStage || !retired[node]) return;
            ReconnectLog.add("reattach", hostStage.numChildren);
            node.visible = false;
            setTimeout(function():void {
                try { if (node.parent === hostStage) hostStage.removeChild(node); }
                catch (error:Error) { ReconnectLog.add("remove_error",error.errorID); }
            },0);
        }

        private function snapshot(tag:String):void {
            ReconnectLog.add(tag,hostStage.numChildren,numChildren,gameLayer.numChildren,stage ? 1 : 0);
        }

        private function exitGame():void {
            pendingEntry = currentEntry = null;
            resetGame();
            showLauncher();
        }

        // The game can attach its scene directly to Stage and detach the AIR root.
        // This stage belongs to the game host. The launcher itself is native UIKit.
        private function resetGame():void {
            snapshot("before_exit");
            hostStage.addEventListener(Event.ADDED, checkOldRoot, true);
            for (var n:int=0; n<hostStage.numChildren; n++) {
                const rootNode:DisplayObject = hostStage.getChildAt(n);
                if (rootNode !== this) retired[rootNode] = true;
            }
            const old:Session = session;
            generation++;
            session = null;
            try { hostStage.focus = null; gameLayer.stopDrag(); } catch (ignored:Error) {}
            try { clearTools(); } catch (toolError:Error) { ReconnectLog.add("tools_error",toolError.errorID); taskBridge = null; }
            try { if (old) old.close(); } catch (closeError:Error) { ReconnectLog.add("close_error",closeError.errorID); }
            SoundMixer.stopAll();
            const stale:Array = [];
            var item:DisplayObject;
            for (var i:int = 0; i < hostStage.numChildren; ++i) {
                item = hostStage.getChildAt(i);
                if (item !== this) stale.push(item);
            }
            for each (item in stale) {
                try { if (item.parent === hostStage) hostStage.removeChild(item); }
                catch (removeError:Error) { ReconnectLog.add("remove_error",removeError.errorID); }
            }
            if (parent !== hostStage) hostStage.addChild(this);
            removeChildren();
            gameLayer = new Sprite();
            addChild(gameLayer);
            hostStage.mouseChildren = true;
            mouseEnabled = mouseChildren = true;
            hostStage.align = "TL";
            hostStage.scaleMode = "noScale";
            hostStage.color = 0x15171F;
            snapshot("after_exit");
            ReconnectLog.flush();
        }

        private function receive(event:StatusEvent):void {
            switch (event.code) {
                case "previewFrame": renderPreview(); break;
                case "taskBridge":
                    if (taskBridge) taskBridge.command(event.level);
                    break;
                case "entry":
                    acceptEntry();
                    break;
                case "workspace":
                    if (event.level == "ready" && pendingEntry) startGame();
                    break;
                case "reloadGame":
                    if (currentEntry && !pendingEntry) {
                        pendingEntry = currentEntry;
                        resetGame();
                        setTimeout(function():void { if (pendingEntry) startGame(); }, 250);
                    }
                    break;
                case "gameExit":
                    exitGame();
                    break;
                case "sidebar":
                    verifySidebar(event.level);
                    break;
            }
        }

        private function acceptEntry():void {
            if (pendingEntry || session) { ReconnectLog.add("entry_busy"); return; }
            ReconnectLog.next();
            const raw:Object = bridge.call("take");
            if (!(raw is String)) { ReconnectLog.add("no_entry"); return; }
            try {
                const game:Object = JSON.parse(String(raw));
                if (!Session.accepts(game)) {
                    ReconnectLog.add("invalid_entry");
                    update("OL 会话无法确认，请重新选区");
                    return;
                }
                pendingEntry = game;
                bridge.call("dock");
            } catch (error:Error) {
                pendingEntry = null;
                update("无法读取 OL 会话，请重新选区");
            }
        }

        private function startGame():void {
            const game:Object = pendingEntry;
            pendingEntry = null;
            try {
                snapshot("before_start");
                // Old timers may have attached a new overlay while the selector was open.
                if (hostStage.numChildren != 1 || stage !== hostStage || numChildren != 1 || gameLayer.numChildren) resetGame();
                currentEntry = game;
                session = new Session(gameLayer, update);
                taskBridge = new TaskController(session, function(state:Object):void {
                    bridge.call("taskBridgeState", JSON.stringify(state));
                }, configureDisplay);
                applyDisplay(game.display);
                session.start(game, game.fixture === true ? exerciseSession : null);
                const running:uint = ++generation;
                for each (var delay:int in [1000,5000,15000,35000,60000]) {
                    setTimeout(function():void {
                        if (session && generation == running) {
                            snapshot("stage");
                            session.sample();
                        }
                    },delay);
                }
                taskBridge.syncPlayers(function(hidden:Boolean):void {
                    if (!game.display) game.display = {};
                    game.display.mapPlayersHidden = hidden;
                });
            } catch (error:Error) {
                ReconnectLog.add("start_error",error.errorID);
                resetGame();
                update("OL 入口不兼容。错误 " + error.errorID);
                if (game.fixture === true)
                    writeSmoke("FAIL fixture exception " + error.errorID + ": " + (error.getStackTrace() || error.message));
            }
        }

        private function exerciseSession(domain:ApplicationDomain):void {
            if (priorFixture === domain || gameLayer.numChildren != 1) {
                writeSmoke("FAIL stale game session");
                return;
            }
            priorFixture = domain;
            fixtureSession = session;
            fixtureRoot = gameLayer.getChildAt(0);
            bridge.call("testSidebar");
        }

        private function verifySidebar(result:String):void {
            if (!fixtureSession) return;
            const intact:Boolean = result == "passed" && session === fixtureSession &&
                gameLayer.numChildren == 1 && gameLayer.getChildAt(0) === fixtureRoot;
            fixtureSession = null;
            fixtureRoot = null;
            if (!intact) {
                writeSmoke("FAIL game was replaced or resized incorrectly by the sidebar: " + result);
                return;
            }
            if (++fixtureCount == 3) {
                priorFixture = null;
                bridge.call("previewPanel");
                setTimeout(function():void { writeSmoke("PASS native sidebar layout and session continuity"); }, 850);
                return;
            }
            const thisHost:EasyGame = this;
            setTimeout(function():void {
                const previous:Sprite = gameLayer;
                const scene:Sprite = new Sprite();
                hostStage.addChild(scene);
                hostStage.removeChild(thisHost);
                exitGame();
                if (scene.parent || !thisHost.stage || previous.parent || previous.numChildren || gameLayer.numChildren) writeSmoke("FAIL game layer remained after explicit exit");
            }, 0);
        }

        private static function writeSmoke(message:String):void {
            const file:FileStream = new FileStream();
            file.open(File.applicationStorageDirectory.resolvePath("easy-game-result.txt"), FileMode.WRITE);
            file.writeUTFBytes(message + "\n");
            file.close();
        }

        private function update(message:String):void {
            if (bridge) bridge.call("status", message);
        }
    }
}
