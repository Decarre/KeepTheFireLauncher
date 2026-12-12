package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.events.MouseEvent;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;
    import flash.utils.getTimer;

    public class EasyDoubleArena {
        private static const VIEW:String = "com.tencent.morefun.naruto.plugin.doubleArena.view";
        private static const GIFT:String = "com.tencent.morefun.naruto.plugin.crew.module.bag.gift::CommGiftView";
        private static const REQUEUE_DELAY:int = 1500;
        private static const WIN_BOX_LOCKED:int = 0;
        private static const WIN_BOX_CLAIMABLE:int = 1;
        private static const KILL_BOX_THRESHOLDS:Array = [10, 20, 40, 70];
        private static var token:String = "";
        private static var phase:String;
        private static var failure:String;
        private static var battle:Object;
        private static var fightType:int;
        private static var lastEntry:Object;
        private static var matchObserved:Boolean;
        private static var matchedTeamObserved:Boolean;
        private static var matchedAt:int;
        private static var requeueAt:int;
        private static var returnAt:int;
        private static var autoRequested:Boolean;
        private static var resultButton:Object;
        private static var completed:int;
        private static var claimed:int;
        private static var pendingWinCount:int;
        private static var pendingKillData:Object;
        private static var rewardAt:int;
        private static var closingPopup:Object;
        private static var formationIndex:int;
        private static var previousFormationIndex:int;
        private static var formationCommand:Object;
        private static var formationConfirmed:Boolean;
        private static var requireKillBoxes:Boolean;
        private static var teamMode:String;

        public static function install():void {}
        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function app():Object { return cls("base.ApplicationData")["singleton"]; }
        private static function model(key:String):Object { return app().getModel(cls("def.ModelDef")[key]); }
        private static function arena():Object { return app().getModel(cls("def.PluginDef")["DOUBLE_ARENA"]); }
        private static function json(data:Object):String { return cls("JSON")["stringify"](data); }
        private static function windows():Array {
            return cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"].concat();
        }
        private static function panel():Object {
            for each (var box:Object in windows())
                if (box.isShow && getQualifiedClassName(box) == VIEW + "::DoubleArenaPanel") return box;
            return null;
        }
        private static function find(root:DisplayObject, name:String, byClass:Boolean = false):Object {
            if (!root || !root.visible) return null;
            if ((byClass ? getQualifiedClassName(root) : root.name) == name) return root;
            var group:DisplayObjectContainer = root as DisplayObjectContainer;
            if (group) for (var i:int = 0; i < group.numChildren; i++) {
                var found:Object = find(group.getChildAt(i), name, byClass);
                if (found) return found;
            }
            return null;
        }
        private static function canClick(button:Object):Boolean {
            return button && button.visible && button.mouseEnabled && (!("enabled" in button) || button.enabled);
        }
        private static function click(button:Object):Boolean {
            if (!canClick(button)) return false;
            button.dispatchEvent(new MouseEvent(MouseEvent.CLICK, true));
            return true;
        }
        private static function teamReady():Boolean {
            var team:Object = model("TEAM");
            return team && team.isJoined && team.members && team.members.length == 2 && team.isCaptain;
        }
        private static function clearFormationCommand():void {
            if (!formationCommand) return;
            formationCommand.removeEventListener("finish", onFormationReply);
            formationCommand.removeEventListener("faild", onFormationReply);
            formationCommand = null;
        }
        private static function currentFormation():Object {
            var ninja:Object = model("NINJA_SELF");
            return ninja ? ninja.getFormation(0) : null;
        }
        private static function restoreFormation():void {
            var current:Object = currentFormation();
            if (current && previousFormationIndex >= 0 && current.formationIndex == formationIndex)
                current.formationIndex = previousFormationIndex;
        }
        private static function onFormationReply(event:Object):void {
            var command:Object = formationCommand;
            clearFormationCommand();
            if (event.type != "finish" || ("errorCode" in command && command.errorCode) || ("ecode" in command && command.ecode)) {
                restoreFormation();
                failure = "羁绊对决出战编队切换失败，已停止";
                return;
            }
            var current:Object = currentFormation();
            if (current) current.formationIndex = formationIndex;
            formationConfirmed = true;
        }
        private static function switchFormation():void {
            var switchClass:Class = cls("ninja.command.RequestSwitchFormationCommand");
            formationCommand = new switchClass();
            formationCommand.reqIndex = formationIndex;
            formationCommand.addEventListener("finish", onFormationReply);
            formationCommand.addEventListener("faild", onFormationReply);
            var current:Object = currentFormation();
            previousFormationIndex = current ? int(current.formationIndex) : -1;
            if (current) current.formationIndex = formationIndex;
            phase = "formation";
            formationCommand.call();
        }
        private static function openArena():void {
            phase = "opening";
            var open:Class = cls("doubleArena.command.ShowDoubleArenaCommand");
            new open(true).call();
        }
        private static function dismissPopup():Boolean {
            if (closingPopup && closingPopup.isShow) return true;
            closingPopup = null;
            var boxes:Array = windows();
            for (var i:int = boxes.length - 1; i >= 0; i--) {
                var box:Object = boxes[i];
                if (!box.isShow) continue;
                var name:String = getQualifiedClassName(box);
                if (name == VIEW + "::SelMemberPanel") {
                    failure = teamMode == "auto" ? "游戏要求手动选择队友，自动匹配已停止" :
                        "请选择好两人队伍，再由队长启动羁绊对决";
                    return true;
                }
                var rewardPopup:Boolean = phase == "reward" && name == GIFT;
                if (rewardPopup && !pendingWinCount && !pendingKillData) return true;
                if (name != VIEW + ".ladder::LadderResultSuccessBox" &&
                    name != VIEW + ".ladder::LadderResultFailureBox" &&
                    name != VIEW + ".ladder::LadderMonthBox" &&
                    !rewardPopup) continue;
                closingPopup = box;
                box.close();
                return true;
            }
            return false;
        }
        private static function waitingForBattle():Boolean {
            return phase == "matching" || phase == "waitingCaptain" || phase == "requeue";
        }
        private static function onBattle(event:Object):void {
            var keys:Class = cls("battle.def.BattleKeyDef");
            if (waitingForBattle() && (event.key == keys["START"] || event.key == keys["PREWAR_START"])) {
                if (battle.type == fightType && !battle.isWatch) {
                    matchedTeamObserved = true;
                    phase = "battle";
                }
                else if (event.key == keys["START"]) failure = "进入了其他战斗，羁绊对决已停止";
            }
            if (battle.type != fightType || battle.isWatch || (phase != "battle" && !waitingForBattle())) return;
            if (event.key == keys["FAIL"]) failure = "羁绊对决战斗异常，已停止";
            if (event.key == keys["END"]) {
                completed++;
                phase = "returning";
                returnAt = getTimer() + 1500;
            }
        }
        private static function maintainBattle():void {
            if (battle.type != fightType || battle.isWatch) return;
            var layout:Object = cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")["singleton"];
            var layer:DisplayObject = layout.findLayerByName("fightUI") as DisplayObject;
            var over:Object = find(layer, "com.tencent.morefun.naruto.plugin.battle.view::FightOverView", true);
            if (over && over.view && over.view.ui) {
                var ui:Object = over.view.ui;
                var button:Object = "defaultOkButton" in ui ? ui.defaultOkButton : null;
                if (!button || !button.visible) button = "okButton" in ui ? ui.okButton : null;
                if (button !== resultButton && click(button)) resultButton = button;
                return;
            }
            if (phase != "battle" || autoRequested) return;
            var data:Class = cls("com.tencent.morefun.naruto.plugin.battle.data.BattleData");
            if (data["singleton"].fightState != data["FIGHT_STATE_FIGHTING"]) return;
            var types:Class = cls("com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup");
            if (!types["isEnableAutoType"](fightType)) return;
            autoRequested = true;
            if (!types["getAutoStatus"](fightType)) {
                var auto:Class = cls("com.tencent.morefun.naruto.plugin.battle.command.RequestAutoFightCommand");
                new auto().call();
            }
        }
        private static function killBoxReady(kill:Object):Boolean {
            return kill && !kill.hasTakeAll && kill.hasKillNinja >= kill.needKillNinja;
        }
        private static function totalForRemainingKillBoxes(kill:Object):int {
            if (kill.hasTakeAll) return 0;
            var tier:int = KILL_BOX_THRESHOLDS.indexOf(kill.needKillNinja);
            if (tier < 0) return -1;
            var total:int = 0;
            for (var i:int = tier; i < KILL_BOX_THRESHOLDS.length; i++) total += KILL_BOX_THRESHOLDS[i];
            return total;
        }
        private static function claim(view:Object, data:Object, goalsMet:Boolean):Boolean {
            var wins:Array = data.winBoxInfo.winBoxDataAry;
            var kill:Object = data.killBoxData;
            var treasure:Object = view.content.treasure_mc;
            var winCount:int = 0;
            var firstReadySlot:int = -1;
            for (var i:int = 0; i < wins.length; i++) {
                if (wins[i].state == WIN_BOX_CLAIMABLE) {
                    if (firstReadySlot == -1) firstReadySlot = i;
                    winCount++;
                }
            }
            if (pendingWinCount || pendingKillData) {
                if (getTimer() < rewardAt) return true;
                // The server can reuse a claimed chest's index when the remaining chests shift.
                if (pendingWinCount && winCount >= pendingWinCount) return true;
                if (pendingKillData && kill === pendingKillData) return true;
                if (requireKillBoxes && pendingKillData && !kill.hasTakeAll &&
                    kill.needKillNinja <= pendingKillData.needKillNinja) {
                    failure = "击杀宝箱领取后未进入下一档，已停止";
                    return true;
                }
                pendingWinCount = 0;
                pendingKillData = null;
                claimed++;
            }
            if (!goalsMet) return false;
            if ((!requireKillBoxes || kill.hasTakeAll) && firstReadySlot >= 0) {
                var win:Object = treasure["win" + (firstReadySlot + 1)].win_mc;
                if (win.itemInfo === wins[firstReadySlot] && click(win)) {
                    pendingWinCount = winCount;
                    rewardAt = getTimer() + 3500;
                }
                return true;
            }
            if (killBoxReady(kill)) {
                if (treasure.beat_mc.buttonMode && click(treasure.beat_mc)) {
                    pendingKillData = kill;
                    rewardAt = getTimer() + 3500;
                }
                return true;
            }
            return false;
        }
        private static function isAutoMember(m:Object, entry:Object):Boolean {
            return teamMode == "auto" && m.isCaptain === false &&
                (entry.state > 2 || (matchedTeamObserved && entry.tableInfo &&
                    entry.tableInfo.seatInfoAry && entry.tableInfo.seatInfoAry.length == 2));
        }
        private static function waitForMatch(m:Object, entry:Object):Boolean {
            var member:Boolean = isAutoMember(m, entry);
            if (member || entry.state > 1) {
                matchObserved = true;
                if (member || entry.state > 2) matchedTeamObserved = true;
                phase = member ? "waitingCaptain" : "matching";
                return true;
            }
            if (teamMode == "auto" && matchedTeamObserved && entry.state <= 1) {
                if (phase != "requeue") {
                    requeueAt = getTimer() + REQUEUE_DELAY;
                    phase = "requeue";
                }
                return getTimer() < requeueAt;
            }
            if (matchObserved || getTimer() - matchedAt > 12000)
                failure = "羁绊对决匹配未开始或已取消，已停止";
            return true;
        }
        private static function startMatch(view:Object, m:Object, entry:Object):void {
            if (teamMode == "premade" && (!teamReady() || !m.isCaptain ||
                !entry.tableInfo || !entry.tableInfo.seatInfoAry || entry.tableInfo.seatInfoAry.length != 2)) {
                failure = "请由已组好两人队伍的队长发起羁绊对决";
                return;
            }
            var member:Boolean = isAutoMember(m, entry);
            var button:Object = member ? null : find(view.content.pk_mc as DisplayObject, "pk_btn");
            if (phase == "requeue" && !member && !canClick(button)) return;
            lastEntry = entry;
            matchedAt = getTimer();
            matchObserved = matchedTeamObserved = member;
            autoRequested = false;
            resultButton = null;
            var previousPhase:String = phase;
            phase = member ? "waitingCaptain" : "matching";
            if (!member && !click(button)) {
                phase = previousPhase;
                failure = "匹配战斗按钮不可用";
            }
        }
        private static function advance():void {
            if (phase == "battle" || phase == "returning") maintainBattle();
            if (phase == "battle" || app().selfInfo.isBattling) return;
            var view:Object = panel();
            if (phase == "formation") {
                if (!formationConfirmed) return;
                if (view || (teamMode == "premade" && !teamReady())) {
                    failure = view ? "羁绊对决页面已打开，请回到大地图后重新启动" : "队伍已变化，请重新组队后启动羁绊对决";
                    return;
                }
                openArena();
                return;
            }
            if (phase == "closing") {
                if (!view) phase = "done";
                return;
            }
            if (dismissPopup() || !view) return;
            var m:Object = arena();
            if (!m || !m.rsp || !m.rsp.mpkData || !m.rsp.mpkData.winBoxInfo) return;
            var entry:Object = m.rsp;
            if (waitingForBattle() && waitForMatch(m, entry)) return;
            if (phase == "returning" && (entry === lastEntry || entry.state > 1 || getTimer() < returnAt)) return;
            if (entry.state > 1) {
                if (phase == "opening" && isAutoMember(m, entry)) {
                    startMatch(view, m, entry);
                    return;
                }
                failure = "已有羁绊对决匹配或战斗，请结束后再启动";
                return;
            }
            var data:Object = entry.mpkData;
            var kill:Object = data.killBoxData;
            if (requireKillBoxes && !kill) return;
            var needsMatch:Boolean = false;
            if (requireKillBoxes) {
                var killTarget:int = totalForRemainingKillBoxes(kill);
                if (killTarget < 0) {
                    failure = "无法识别击杀宝箱档位：" + kill.needKillNinja + "，已停止";
                    return;
                }
                needsMatch = !kill.hasTakeAll && kill.hasKillNinja < killTarget;
            }
            if (requireKillBoxes || phase != "reward") {
                for each (var chest:Object in data.winBoxInfo.winBoxDataAry) {
                    if (chest.state == WIN_BOX_LOCKED) {
                        needsMatch = true;
                        break;
                    }
                }
            }
            if (needsMatch && !pendingWinCount && !pendingKillData) {
                startMatch(view, m, entry);
                return;
            }
            phase = "reward";
            if (!view.content.treasure_mc.visible) {
                click(find(view.content.ninjaTab_mc as DisplayObject, "treasure_btn"));
                return;
            }
            if (claim(view, data, !needsMatch)) return;
            if (needsMatch) {
                startMatch(view, m, entry);
                return;
            }
            phase = "closing";
            if (!click(find(view.content as DisplayObject, "close_btn"))) failure = "宝箱已领完，无法关闭羁绊对决页面";
        }
        private static function stop():void {
            var cancel:Boolean = phase == "matching";
            token = "";
            if (formationCommand) restoreFormation();
            clearFormationCommand();
            if (battle) battle.removeEventListener("update", onBattle);
            battle = null;
            lastEntry = null;
            resultButton = null;
            pendingWinCount = 0;
            pendingKillData = null;
            closingPopup = null;
            if (!cancel) return;
            var view:Object = panel();
            var m:Object = arena();
            // Cancel a solo search or a team search that the captain can safely cancel.
            if (view && m && m.rsp && !isAutoMember(m, m.rsp) &&
                ((m.rsp.state == 2 && (teamMode == "auto" || m.isCaptain)) ||
                    (m.rsp.state == 3 && m.isCaptain && m.rsp.tableInfo && !m.rsp.tableInfo.fleeHasBuf))) {
                click(view.content.matchStatus_mc.cancel_btn);
            }
        }
        public static function run(action:String, mode:String, session:String, formation:int = 0,
                                   allKillBoxes:Boolean = false, requestedTeamMode:String = "premade"):String {
            try {
                if (action == "start") {
                    var self:Object = app().selfInfo;
                    if (token || !self || self.isBattling || self.isInDungeon)
                        return json({status:"blocked", message:"请在非战斗、非副本状态下启动羁绊对决"});
                    if (requestedTeamMode != "auto" && requestedTeamMode != "premade")
                        return json({status:"blocked", message:"请选择有效的组队方式"});
                    if (requestedTeamMode == "premade" && !teamReady())
                        return json({status:"blocked", message:"请提前组好两人队伍，并由队长启动"});
                    if (formation < 0 || formation > 8) return json({status:"blocked", message:"请选择有效的出战编队"});
                    var view:Object = panel();
                    if (formation && view) return json({status:"blocked", message:"请在大地图启动，以便先切换编队。页面已打开时可选择当前编队"});
                    formationIndex = formation ? [0, 1, 2, 5, 6, 7, 3, 4][formation - 1] : -1;
                    formationConfirmed = false;
                    requireKillBoxes = allKillBoxes;
                    teamMode = requestedTeamMode;
                    fightType = cls("serverProto.fight.FightStartType")["FIGHT_START_TYPE_MPK"];
                    token = session;
                    phase = "opening";
                    matchObserved = matchedTeamObserved = false;
                    failure = "";
                    completed = claimed = 0;
                    battle = model("BATTLE");
                    battle.addEventListener("update", onBattle);
                    if (formation) switchFormation();
                    else if (!view) openArena();
                    return json({status:"ok", teamMode:teamMode, formation:formation, requireKillBoxes:requireKillBoxes, batchKillBoxes:true});
                }
                if (!token || token != session) return json({status:"stopped"});
                if (action == "stop") {
                    stop();
                    return json({status:"stopped"});
                }
                if (action != "state") return json({status:"unsupported"});
                if (!failure && phase != "done") advance();
                return json({status:failure ? "error" : phase == "done" ? "done" : "ok", message:failure,
                    phase:phase, completed:completed, claimed:claimed});
            } catch (error:Error) { return json({status:"error", message:"羁绊对决：" + error.toString()}); }
        }
    }
}
