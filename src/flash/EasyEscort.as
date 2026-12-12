package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.events.MouseEvent;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;
    import flash.utils.getTimer;
    import flash.utils.Dictionary;

    public class EasyEscort {
        private static var session:String = "";
        private static var command:Object;
        private static var onDone:Function;
        private static var outcome:String;
        private static var movement:Boolean;
        private static var battleOwned:Boolean;
        private static var battleIdleSince:int;
        private static var autoSent:Boolean;
        private static var closed:Dictionary;
        private static var existingExtra:Object;

        public static function install():void {}
        private static function cls(name:String):Class {
            try { return getDefinitionByName(name) as Class; } catch (error:Error) {}
            var appData:Object = app();
            var plugin:Object = appData.getPluginInfo(cls("def.PluginDef")["BATTLE"]);
            return plugin.domain.getDefinition(name) as Class;
        }
        private static function app():Object {
            return (getDefinitionByName("base.ApplicationData") as Class)["singleton"];
        }
        private static function model(key:String):Object { return app().getModel(cls("def.ModelDef")[key]); }
        private static function json(value:Object):String { return cls("JSON")["stringify"](value); }
        private static function tasks():Object { return model("TASK"); }
        private static function escortType():int { return cls("task.defs.TaskTypeDef")["ESCORT"]; }
        private static function taskState(key:String):int { return cls("task.defs.TaskStateDef")[key]; }
        private static function boxes():Class { return cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager"); }

        private static function hideEscortPanels():void {
            for each (var name:String in ["EscortTaskPanel", "EscortTaskSupportPanel"]) {
                if (boxes()["isShowingByName"](name)) boxes()["hideBoxByName"](name);
            }
        }

        private static function clearCommand():void {
            if (command && onDone != null) {
                command.removeEventListener("finish", onDone);
                command.removeEventListener("faild", onDone);
            }
            command = null;
            onDone = null;
        }

        private static function issue(next:Object, formation:int = -1):String {
            clearCommand();
            outcome = "pending";
            command = next;
            onDone = function(event:Object):void {
                var ok:Boolean = event.type == "finish" && (!("ecode" in next) || !next.ecode) &&
                    (!("errorCode" in next) || !next.errorCode);
                if (ok && formation >= 0) {
                    var ninja:Object = model("NINJA_SELF");
                    var selected:Object = ninja && ninja.getFormation(0);
                    if (selected) selected.formationIndex = formation;
                }
                outcome = ok ? "ok" : "failed";
                clearCommand();
            };
            next.addEventListener("finish", onDone);
            next.addEventListener("faild", onDone);
            next.call();
            return json({status:outcome});
        }

        private static function findTask(id:int):Object {
            for each (var task:Object in tasks().getTaskInfosByType(escortType())) if (task.id == id) return task;
            return null;
        }

        private static function isOpen():Boolean {
            var hub:Object = model("ACTIVITY_HUB");
            return hub && hub.isDoingByActivityId(cls("hud.data.ActivityHubIdDef")["ESCORT_TASK"]);
        }

        private static function panelOpen():Boolean {
            return boxes()["isShowingByName"]("EscortTaskPanel");
        }

        private static function inGuildBase():Boolean {
            var info:Object = app().globelInfo;
            var scene:int = int(info.sceneId);
            if (scene <= 0 || (info.sceneToId && int(info.sceneToId) != scene)) return false;
            var config:Class = cls("world.SceneConfig");
            return Boolean(config["getSceneInfo"](scene)) && config["isGuild"](scene);
        }

        private static function closeResult():Boolean {
            var layerClass:Class = cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
            var stack:Array = [layerClass["singleton"].findLayerByName("fightUI")];
            var found:Boolean = false;
            for (var inspected:int = 0; stack.length && inspected < 600; inspected++) {
                var item:DisplayObject = stack.pop() as DisplayObject;
                if (!item || !item.visible || item.alpha <= 0) continue;
                var name:String = getQualifiedClassName(item);
                if (name == "com.tencent.morefun.naruto.plugin.battle.view::FightOverView") {
                    var result:Object = item;
                    if (result.view && result.view.ui) stack.push(result.view.ui);
                }
                if (name == "ui.battle::FightWinUI" || name == "ui.battle::FightLoseUI") {
                    found = true;
                    var view:Object = item;
                    var button:Object = "defaultOkButton" in view ? view.defaultOkButton : null;
                    if ((!button || !button.visible || !button.mouseEnabled) && "okButton" in view) button = view.okButton;
                    if (button && button.visible && button.mouseEnabled && !closed[button]) {
                        closed[button] = true;
                        button.dispatchEvent(new MouseEvent(MouseEvent.CLICK, true));
                    }
                }
                var container:DisplayObjectContainer = item as DisplayObjectContainer;
                if (container) {
                    for (var i:int = 0; i < container.numChildren; i++) stack.push(container.getChildAt(i));
                }
            }
            return found;
        }

        private static function battleState(travelling:Boolean):String {
            var self:Object = app().selfInfo;
            if (!travelling) return self.isBattling ? "other" : "";
            var battle:Object = model("BATTLE");
            var type:Class = cls("serverProto.fight.FightStartType");
            if (self.isBattling) {
                if (!battle || int(battle.type) <= 0) return "loading";
                if (battle.isWatch || (battle.type != type["FIGHT_START_TYPE_SCENE_ESCORT"] &&
                    battle.type != type["FIGHT_START_TYPE_REAL_PLAYER_ROB"])) return "other";
                battleOwned = true;
                battleIdleSince = -1;
            }
            if (!battleOwned) return "";
            var results:Boolean = closeResult();
            if (!self.isBattling && !results) {
                if (battleIdleSince < 0) battleIdleSince = getTimer();
                if (getTimer() - battleIdleSince < 1500) return "escort";
                battleOwned = autoSent = false;
                closed = new Dictionary(true);
                return "";
            }
            battleIdleSince = -1;
            if (self.isBattling && !results && !autoSent) {
                var battleClass:Class = cls("com.tencent.morefun.naruto.plugin.battle.data.BattleData");
                var data:Object = battleClass["singleton"];
                if (data.fightState == battleClass["FIGHT_STATE_FIGHTING"]) {
                    autoSent = true;
                    var types:Class = cls("com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup");
                    if (types["isEnableAutoType"](battle.type) && !types["getAutoStatus"](battle.type)) {
                        var auto:Class = cls("com.tencent.morefun.naruto.plugin.battle.command.RequestAutoFightCommand");
                        new auto().call();
                    }
                }
            }
            return "escort";
        }

        private static function settleReward(id:int):Boolean {
            var manager:Class = boxes();
            var pending:Boolean = false;
            var windows:Array = manager["showingList"].concat(manager["waitingList"] || []);
            for each (var popup:Object in windows) {
                var name:String = getQualifiedClassName(popup);
                if (name == "com.tencent.morefun.naruto.plugin.task.views::TaskCommitPanel") {
                    var task:Object = popup.getTaskInfo();
                    if (!task || task.id != id || task.type != escortType()) continue;
                    pending = true;
                    if (popup.isShow) popup.close();
                } else if (name == "com.tencent.morefun.naruto.plugin.RSModel.modules.popup.system::ItemIconBox" &&
                    popup !== existingExtra && popup.content && popup.content.txt &&
                    String(popup.content.txt.text).indexOf("恭喜你获得额外物品奖励") == 0) {
                    pending = true;
                    if (popup.isShow) popup.AI__clickBtn();
                }
            }
            return pending;
        }

        private static function state(travelling:Boolean, rewardId:int):String {
            var self:Object = app().selfInfo;
            var scene:int = int(app().globelInfo.sceneId);
            var config:Object = cls("world.SceneConfig")["getSceneInfo"](scene);
            var position:Object = self.getPosition();
            var rows:Array = [];
            for each (var task:Object in tasks().getTaskInfosByType(escortType())) {
                if (!task.cfg) continue;
                rows.push({id:task.id, state:task.state, grade:task.cfg.hard, cost:task.cfg.receiveDeductYuanbao,
                    level:task.cfg.needLevel, money:task.cfg.rewardMoney, name:task.cfg.name});
            }
            return json({status:"ok", command:outcome, tasks:rows, remaining:tasks().escortRemainderNum,
                free:tasks().escortFreeAcceptRemainderNum, refreshes:tasks().escortRefreshNum, level:self.level,
                open:isOpen(), inGuild:inGuildBase(), panelOpen:panelOpen(), battle:battleState(travelling), scene:scene,
                rewardDialogs:rewardId > 0 && outcome == "ok" && !self.isBattling && settleReward(rewardId),
                village:config && String(config.name).indexOf("木叶村") == 0,
                position:scene + ":" + int(position.x) + ":" + int(position.y),
                walkable:(!self.state || self.state.getFlagByName("ACTION_CAN_WALK")) &&
                    (!app().globelInfo.sceneToId || app().globelInfo.sceneToId == scene)});
        }

        private static function stopMovement():void {
            if (!movement || app().selfInfo.isBattling) return;
            var type:Class = cls("player.commands.StopCrossSceneCommand");
            new type().call();
            type = cls("player.commands.StopSelfMoveCommand");
            new type(true, true, true).call();
            movement = false;
        }

        public static function run(action:String, value:String, token:String):String {
            try {
                var type:Class;
                if (action == "stop") {
                    if (session == token && session != "") {
                        session = "";
                        clearCommand();
                        stopMovement();
                    }
                    return json({status:"stopped"});
                }
                var data:Object = cls("JSON")["parse"](value);
                var self:Object = app().selfInfo;
                if (action == "start") {
                    if (!self || self.isBattling || self.isInDungeon || session != "") return json({status:"blocked",message:"请在未战斗的地图上启动押镖"});
                    var team:Object = model("TEAM");
                    if (team && team.isJoined && !team.isCaptain) return json({status:"blocked", message:"组队时请由队长启动押镖"});
                    session = token;
                    movement = battleOwned = autoSent = false;
                    battleIdleSince = -1;
                    closed = new Dictionary(true);
                    existingExtra = null;
                } else if (session == "" || session != token) {
                    return json({status:"stopped"});
                }
                if (action == "state") return state(Boolean(data.travelling), data.settlingReward ? int(data.id) : 0);
                if (self.isBattling || self.isInDungeon) return json({status:"blocked"});
                if (action == "start" || action == "list") {
                    type = cls("task.commands.RequestTaskListCommand");
                    return issue(new type());
                }
                if (action == "formation") {
                    type = cls("ninja.command.RequestSwitchFormationCommand");
                    var formation:Object = new type();
                    formation.reqIndex = [0, 1, 2, 5, 6, 7, 3, 4][int(data.formation) - 1];
                    return issue(formation, formation.reqIndex);
                }
                if (action == "enterGuild") {
                    if (inGuildBase()) { outcome = "ok"; return json({status:"ok"}); }
                    if (!cls("guild.GuildUtils")["hasGuild"]()) {
                        return json({status:"blocked", message:"角色尚未加入组织，无法进入组织基地接镖"});
                    }
                    hideEscortPanels();
                    type = cls("player.commands.StopSelfMoveCommand");
                    new type(true, true, true).call();
                    var requestType:Class = cls("serverProto.guild.ProtoGuildSceneRequestType");
                    type = cls("guide.command.RequestEnterOrQuitGuildBaseCommand");
                    return issue(new type(requestType["PROTO_GUILD_SCENE_REQUEST_TYPE_ENTER"]));
                }
                if (action == "openPanel") {
                    if (!inGuildBase()) return json({status:"blocked", message:"尚未进入组织基地，无法接镖"});
                    type = cls("task.commands.OpenEscortTaskPanelCommand");
                    return issue(new type());
                }
                if (action == "refresh") {
                    if (!inGuildBase() || tasks().escortRefreshNum <= 0 || !panelOpen() || !isOpen()) return json({status:"blocked"});
                    type = cls("task.commands.RequestRefreshTaskCommand");
                    return issue(new type(escortType()));
                }
                if (action == "home") {
                    hideEscortPanels();
                    stopMovement();
                    type = cls("player.commands.RequestGohomeCommand");
                    movement = true;
                    return issue(new type());
                }
                var task:Object = findTask(int(data.id));
                if (!task || !task.cfg) return json({status:"missing"});
                if (action == "receive") {
                    if (!inGuildBase()) return json({status:"blocked", message:"已离开组织基地，无法接镖"});
                    var eligible:Boolean = task.cfg.hard == 5 ? tasks().escortFreeAcceptRemainderNum > 0 :
                        Boolean(data.coins) && (task.cfg.hard == 3 || task.cfg.hard == 4) &&
                        task.cfg.rewardMoney > 0 && task.cfg.receiveDeductYuanbao == 0;
                    if (!eligible || task.state != taskState("RECEIVE_ABLE") || tasks().escortRemainderNum <= 0 ||
                        self.level < task.cfg.needLevel || !isOpen() || !panelOpen()) return json({status:"blocked"});
                    for each (var existing:Object in tasks().getTaskInfosByType(escortType())) {
                        if (existing.state == taskState("RECEIVED") || existing.state == taskState("COMMIT_ABLE")) return json({status:"blocked"});
                    }
                    type = cls("task.commands.RequestReceiveTaskCommand");
                    return issue(new type(task.id));
                }
                if (action == "reward" && task.state == taskState("COMMIT_ABLE")) {
                    hideEscortPanels();
                    existingExtra = boxes()["getBoxByName"]("ItemIconBox");
                    type = cls("task.commands.RequestRewardTaskCommand");
                    return issue(new type(task.id));
                }
                if (action == "navigate" && task.state == taskState("RECEIVED") &&
                    task.cfg.conditions && task.cfg.conditions.length > 0) {
                    var link:String = String(task.cfg.conditions[0].data);
                    if (!link || link == "null" || link == "undefined") return json({status:"error", message:"押镖任务缺少游戏寻路目标"});
                    hideEscortPanels();
                    cls("task.datas.TaskTrackPanelDoingData")["href"] = link;
                    type = cls("task.commands.HrefEventCommand");
                    movement = true;
                    return issue(new type(link));
                }
                return json({status:"blocked"});
            } catch (error:Error) {
                return json({status:"error", message:"押镖组件调用失败（" + error.errorID + "）"});
            }
        }
    }
}
