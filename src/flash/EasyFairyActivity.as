package {
    import flash.utils.getDefinitionByName;

    // Uses the same official socket messages and entrance commands as the game UI.
    // No timer lives in Flash; the host schedules using its unaccelerated wall clock.
    public class EasyFairyActivity {
        public static function install():void {} // Definitions only; no work until the feature is enabled.
        private static var token:String = "";
        private static var result:String = '{"status":"unsupported"}';
        private static var schema:Object;
        private static var schemaKind:String = "";
        private static var callback:Function;
        private static var protocol:uint;
        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function make(name:String):Object { var c:Class = cls(name); return new c(); }
        private static function app():Object { var c:Class = cls("base.ApplicationData"); return c["singleton"]; }
        private static function local(kind:String):Object {
            var a:Object = app();
            var scene:Class = cls("world.SceneConfig");
            var id:int = int(a.globelInfo.sceneId);
            var moving:int = int(a.globelInfo.sceneToId);
            var method:String = kind == "arena" ? "isPvpBattleFieldArena" : "isPvpBattleField";
            var self:Object = a.selfInfo;
            if (!self) throw new Error("Player not ready");
            var busy:Boolean = Boolean(a.isFightLock) || Boolean(self.isBattling) || Boolean(self.isInDungeon) || Boolean(self.isEscort);
            if (self.teamId && String(self.teamId) != "0") busy = true;
            if (moving && moving != id) busy = true;
            // Never change the player's state flags or force a team/battle exit.
            if (!self.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") || !self.state.getFlagByName("ACTION_CAN_TRANSPORT")) busy = true;
            return {entered:Boolean(scene[method](id)), busy:busy};
        }
        private static function num(value:Object):Number {
            if (value == null) return 0;
            if (value is Number || value is int || value is uint) return Number(value);
            return Number(value.toNumber());
        }
        private static function snapshot(kind:String):String {
            var l:Object = local(kind);
            return '{"status":"ok","state":{"phase":' + int(schema.status) + ',"player":' + int(schema.playerState) +
                ',"camp":' + int(schema.fieldState) + ',"auto":' + Boolean(schema.autoPoll) + ',"now":' + num(schema.now) +
                ',"open":' + num(schema.nextOpenTime) + ',"enterEnd":' + num(schema.enterEndTime) +
                ',"signupPresent":' + (schema.signUpTime != null) + ',"reconnectTimes":' + int(schema.reconnectTimes) +
                ',"reconnectTooLate":' + Boolean(schema.reconnectTooLate) + ',"entered":' + l.entered + ',"busy":' + l.busy + '}}';
        }
        private static function clearListener():void {
            if (callback != null) {
                var util:Class = cls("base.ProtocalUtil");
                util["instance"].removeMessage(protocol, callback);
                callback = null;
            }
        }
        private static function allowedTime(kind:String, signup:Boolean):Boolean {
            var d:Date = new Date(new Date().time + 8 * 3600000);
            var day:int = d.dayUTC;
            if (kind == "arena" ? day != 6 : (day != 0 && day != 2)) return false;
            var minute:Number = d.hoursUTC * 60 + d.minutesUTC + d.secondsUTC / 60;
            var start:int = kind == "arena" ? 930 : 1170;
            return minute >= start && minute < start + (signup ? 10 : 35);
        }
        public static function run(kind:String, action:String, id:String):String {
            if (kind != "battlefield" && kind != "arena") return '{"status":"error"}';
            if (action == "state") return id == token ? result : '{"status":"unsupported"}';
            if (id == token) return result;
            if (action != "query" && action != "signup" && action != "auto" && action != "enter") return '{"status":"error"}';
            try {
                var l:Object = local(kind);
                if (l.entered) return '{"status":"entered"}';
                if (!allowedTime(kind, action == "signup")) return '{"status":"closed"}';
                if (action != "query") {
                    if (!schema || schemaKind != kind) return '{"status":"error"}';
                    if (action == "signup" && (schema.status != 1 || schema.playerState != 0 || num(schema.nextOpenTime) <= num(schema.now))) return '{"status":"error"}';
                    if (action == "auto" && (schema.status != 1 || schema.playerState != 1 || schema.autoPoll)) return '{"status":"error"}';
                    if (action == "enter" && (schema.status != 2 || schema.playerState != 1 || schema.signUpTime != null ||
                        schema.fieldState != 0 || schema.reconnectTimes > 0 || schema.reconnectTooLate ||
                        num(schema.enterEndTime) <= num(schema.now) || l.busy)) return '{"status":"blocked"}';
                }
                clearListener();
                token = id;
                result = '{"status":"pending"}';
                if (action == "enter") {
                    var prefix:String = kind == "arena" ? "pvpBattlefieldArena.command." : "pvpBattlefield.command.";
                    var name:String = kind == "arena" ? "PvpBattlefieldArenaCivilViewCmd" : "PvpBattlefieldCivilViewCmd";
                    var enter:Object = make(prefix + (schema.isCross ? "OpenCross" : "Open") + name);
                    enter.call(); // The normal UI also loads the plugin/opens its battlefield HUD here.
                    schema = null;
                    return result = '{"status":"ok"}'; // Host must verify actual scene arrival separately.
                }
                var arena:Boolean = kind == "arena";
                var defs:Class = cls("def.ProtocolCmdDef");
                var base:String = arena ? "serverProto.battleRoyal2." : "serverProto.battleRoyale.";
                var royal:String = arena ? "BattleRoyal2" : "BattleRoyale";
                var stem:String = arena ? "CMD_BATTLE_ROYALE2_" : "CMD_BATTLE_ROYALE_";
                var req:Object;
                var response:Class;
                if (action == "query") {
                    protocol = defs[stem + "GET_SCHEMA"];
                    req = make("serverProto.inc.EmptyMessage");
                    response = cls(base + "ProtoGet" + royal + "SchemaResp");
                    schema = null;
                } else if (action == "signup") {
                    protocol = defs[stem + "SIGN_UP"];
                    req = make(base + "Proto" + royal + "SignUpReq");
                    response = cls(base + "Proto" + royal + "SignUpResp");
                } else {
                    protocol = defs[stem + "AUTO_POLL"];
                    req = make(base + "Proto" + royal + "AutoPollReq");
                    response = cls(base + "Proto" + royal + "AutoPollResp");
                }
                var util:Class = cls("base.ProtocalUtil");
                callback = function(packet:Object):void {
                    if (token != id) return;
                    callback = null; // ProtocalUtil removes this one-shot listener before calling us.
                    try {
                        var message:Object = packet.serverMessage;
                        if (packet.error || !message || !message.ret || message.ret.code != 0) {
                            result = '{"status":"error"}'; schema = null; return;
                        }
                        if (action == "query") { schema = message; schemaKind = kind; result = snapshot(kind); }
                        else { schema = null; result = '{"status":"ok"}'; }
                    } catch (error:Error) { schema = null; result = '{"status":"error"}'; }
                };
                // errorType=2 returns SocketProtocol on both success and failure, without a popup.
                util["instance"].sendMessageAndRsp(protocol, req, response, callback, null, false, 2);
                return result;
            } catch (error:Error) {
                schema = null;
                try { clearListener(); } catch (ignore:Error) {}
                return result = '{"status":"unsupported"}';
            }
        }
    }
}
