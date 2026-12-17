package {
    import easy.runtime.Session;
    import easy.runtime.ReconnectLog;
    import easy.runtime.DesktopFeatures;
    import flash.events.DataEvent;
    import flash.utils.clearInterval;
    import flash.utils.setInterval;

    public final class TaskController {
        private var shop:EasyShop;
        private var shopToken:String;
        private var session:Session;
        private var report:Function;
        private var configure:Function;
        private var runners:Object = {};
        private var active:Object;
        private var fairy:EasyFairyActivity;
        private var gvg:EasyGvg;
        private var boss:EasyBoss;
        private const classes:Object = {Arena:EasyArena, DoubleArena:EasyDoubleArena, Wanted:EasyWanted,
            Survival:EasySurvival, NinjaQuiz:EasyNinjaQuiz, RankedBattle:EasyRankedBattle,
            SealedNinja:EasySealedNinja, TeamDungeon:EasyTeamDungeon, Befall:EasyBefall, Escort:EasyEscort};

        public function TaskController(game:Session, notify:Function, display:Function) {
            session = game;
            report = notify;
            configure = display;
        }

        private var preference:Function;
        private var initialTimer:uint;
        private var attempts:int;
        public function syncPlayers(onChange:Function):void {
            preference = onChange;
            if (!DesktopFeatures.mapHidden) return;
            initialTimer = setInterval(function():void {
                if (++attempts >= 90) cancelSync();
                try {
                    if (!session.readyForTasks) return;
                    const data:Object = session.resolveGameClass("base.ApplicationData")["singleton"];
                    if (!data.selfInfo || data.selfInfo.isBattling) return;
                    const player:Object = data.getModel("player.PlayerModel");
                    if (!player || !("otherPlayersBodyVisible" in player)) return;
                    if (!DesktopFeatures.mapActive && attempts < 8) return;
                    if (!DesktopFeatures.mapActive) player.otherPlayersBodyVisible = false;
                    cancelSync();
                    report({mapHidden:true, advanced:DesktopFeatures.mapActive});
                } catch (ignored:Error) {}
            },1000);
        }
        private function cancelSync():void {
            if (initialTimer) clearInterval(initialTimer);
            initialTimer = 0;
        }

        public function command(raw:String):void {
            var request:Object;
            var result:Object;
            try {
                request = JSON.parse(raw);
                if (!request || !(request.args is Array)) return;
                if (request.kind === "ClearReconnectLog") {
                    ReconnectLog.clear();
                    report({id:request.id,result:{status:"ok"}});
                    return;
                }
                if (request.kind === "Diagnostics") {
                    session.sample();
                    report({id:request.id, result:{status:"ok", message:session.diagnostics()}});
                    return;
                }
                if (request.kind === "Display") {
                    const actual:Object = configure(request.args[0]);
                    report({id:request.id, result:{status:"ok",actual:actual}});
                    return;
                }
                if (request.kind === "Players") {
                    if (!session.readyForTasks) throw new Error("请先进入主城");
                    const application:Class = session.resolveGameClass("base.ApplicationData");
                    const data:Object = application["singleton"];
                    if (!data.selfInfo || data.selfInfo.isBattling) throw new Error("请在非战斗地图操作");
                    const player:Object = data.getModel("player.PlayerModel");
                    if (!player || !("otherPlayersBodyVisible" in player)) throw new Error("地图玩家尚未就绪");
                    if (request.args.length) {
                        const hide:Boolean = request.args[0] === true;
                        if (DesktopFeatures.mapActive) {
                            if (!player.hasEventListener("easyMapPlayerIsolation")) throw new Error("地图组件正在加载，请稍后再试");
                            const change:DataEvent = new DataEvent("easyMapPlayerIsolation",false,false,[hide,false,""].join(","));
                            player.dispatchEvent(change);
                            if (change.data != "ok") throw new Error("当前地图暂时无法切换玩家显示");
                        } else player.otherPlayersBodyVisible = !hide;
                        DesktopFeatures.mapHidden = hide;
                        preference(hide);
                        cancelSync();
                    }
                    report({id:request.id, result:{status:"ok", advanced:DesktopFeatures.mapActive,
                        hidden:DesktopFeatures.mapActive ? DesktopFeatures.mapHidden : !player.otherPlayersBodyVisible}});
                    return;
                }
                if (request.kind === "Fairy" || request.kind === "Gvg" || request.kind === "Boss") {
                    if (!session.zoneOnline) throw new Error("正在等待主区服连接");
                    var params:Array = request.args;
                    if (request.kind === "Fairy") {
                        if (!fairy) fairy = new EasyFairyActivity(session.resolveGameClass);
                        result = JSON.parse(fairy.run(params[0],params[1],params[2]));
                    } else if (request.kind === "Gvg") {
                        if (!gvg) gvg = new EasyGvg(session.resolveGameClass);
                        result = {status:"ok",value:gvg.run(params[0],params[1],params[2])};
                    } else {
                        if (!boss) boss = new EasyBoss(session.resolveGameClass);
                        result = {status:"ok",value:boss.run(params)};
                    }
                    report({id:request.id,result:result});
                    return;
                }
                if (request.kind === "Purchases") {
                    result = easy.runtime.Purchases.settings(request.args[0],request.args[1],request.args[2]);
                    report({id:request.id,result:result});
                    return;
                }
                if (request.kind === "Shop") {
                    if (!easy.runtime.Purchases.matches(request.args[3])) throw new Error("当前角色已变化，采购已停止");
                    var action:String = request.args[0];
                    var token:String = request.args[2];
                    if (["start","poll","cancel","resume"].indexOf(action)<0 || !token) throw new Error("无效采购请求");
                    if (action != "cancel" && !session.zoneOnline) throw new Error("请检查区服连接");
                    if (!shop) shop = new EasyShop(session.resolveGameClass);
                    result = JSON.parse(shop.run(action,request.args[1],token));
                    if (action == "start" && result.status != "busy") shopToken = token;
                    report({id:request.id,result:result});
                    return;
                }
                if (request.kind === "Ready") {
                    if (!session.readyForTasks) throw new Error("尚未连接区服，请进入主城后再试");
                    const app:Class = session.resolveGameClass("base.ApplicationData");
                    if (!app["singleton"] || !app["singleton"].selfInfo)
                        throw new Error("角色正在加载，请进入主城后再试");
                    report({id:request.id, result:{status:"ok"}});
                    return;
                }
                if (!classes.hasOwnProperty(request.kind)) throw new Error("未知的日常任务");
                var args:Array = request.args;
                var kind:String = request.kind;
                var stopping:Boolean = args[0] == "stop" || args[0] == "trustCancel";
                if (!session.readyForTasks && !stopping) throw new Error("请先进入主城并确认区服连接");
                if (!runners[kind]) {
                    var factory:Class = classes[kind];
                    runners[kind] = new factory(session.resolveGameClass);
                }
                if (!stopping) active = request;
                result = JSON.parse(runners[kind].run.apply(null, args));
                if (stopping) active = null;
            } catch (error:Error) {
                result = {status:"error", message:error.message};
            }
            if (request) report({id:request.id, result:result});
        }

        public function stop():void {
            try { if (shop && shopToken) shop.run("cancel","",shopToken); } catch (ignored:Error) {}
            shop = null; shopToken = null;
            cancelSync();
            if (!active) return;
            var args:Array = active.args.concat();
            args[0] = String(args[0]).indexOf("trust") == 0 ? "trustCancel" : "stop";
            try { runners[active.kind].run.apply(null, args); } catch (error:Error) {}
            active = null;
        }
    }
}
