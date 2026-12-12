package {
    import flash.crypto.generateRandomBytes;
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.events.MouseEvent;
    import flash.geom.Point;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;
    import flash.utils.getTimer;

    public class EasyArena {
        private static const BASE:String = "com.tencent.morefun.naruto.plugin.arena.";
        private static var token:String = "";
        private static var ranked:Boolean;
        private static var firstWin:Boolean;
        private static var firstWinLeader:Boolean;
        private static var leaderSequence:Number;
        private static var firstWinMoves:Array;
        private static var firstWinLineup:Array;
        private static var allowHalfRewards:Boolean;
        private static var attemptCount:Number;
        private static var battle:Object;
        private static var fightType:int;
        private static var phase:String;
        private static var failure:String;
        private static var completed:int;
        private static var requestedAuto:Boolean;
        private static var confirmed:Boolean;
        private static var returnAt:int;
        private static var panel:Object;
        private static var pending:Object;
        private static var lowered:Object;
        private static var claimed:Object;
        private static var rankedResponse:Object;
        private static var closingPopup:Object;

        public static function install():void {}
        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function app():Object { return cls("base.ApplicationData")["singleton"]; }
        private static function model(key:String):Object { return app().getModel(cls("def.ModelDef")[key]); }
        private static function arenaModel():Object { return app().getModel(cls("def.PluginDef")["ARENA"]); }
        private static function json(data:Object):String { return cls("JSON")["stringify"](data); }
        private static function windows():Array { return cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["showingList"].concat(); }
        private static function arenaPanel():Object {
            for each (var box:Object in windows())
                if (getQualifiedClassName(box) == BASE + "view::MainView" && box.isShow) return box;
            return null;
        }
        private static function click(button:Object):Boolean {
            if (!button || !button.visible || !button.mouseEnabled || ("enabled" in button && !button.enabled)) return false;
            button.dispatchEvent(new MouseEvent(MouseEvent.CLICK, true));
            return true;
        }
        private static function find(root:DisplayObject, name:String, combat:Boolean = false):Object {
            var queue:Array = [root];
            for (var i:int = 0; i < queue.length && i < 800; i++) {
                var child:DisplayObject = queue[i] as DisplayObject;
                if (!child || (combat && (!child.visible || child.alpha <= 0))) continue;
                if (getQualifiedClassName(child) == name) return child;
                var group:DisplayObjectContainer = child as DisplayObjectContainer;
                if (group) for (var k:int = 0; k < group.numChildren; k++) queue.push(group.getChildAt(k));
            }
            return null;
        }
        private static function skin(view:Object):Object { return view ? view.content : null; }
        private static function clearPending():void {
            if (!pending) return;
            pending.removeEventListener("finish", onReply);
            pending.removeEventListener("faild", onReply);
            pending = null;
        }
        private static function issue(command:Object, next:String):void {
            phase = next;
            pending = command;
            command.addEventListener("finish", onReply);
            command.addEventListener("faild", onReply);
            command.call();
        }
        private static function onReply(event:Object):void {
            var command:Object = pending;
            clearPending();
            if (phase == "firstWinRoster" || phase == "firstWinFormation") {
                if (event.type != "finish" || ("errorCode" in command && command.errorCode)) {
                    failure = phase == "firstWinRoster" ? "读取首胜忍者失败，已停止" : "竞技场换阵失败，已停止";
                    return;
                }
                if (phase == "firstWinFormation") {
                    var move:Object = firstWinMoves[0];
                    var arranges:Object = command.formation ? command.formation.arranges : null;
                    var placed:Object = null;
                    for each (var row:Object in arranges)
                        if (row.sequence == move.sequence) placed = row;
                    if (!arranges || (move.op == 1 ? placed != null : !placed || placed.location != move.location) ||
                        (!firstWinMoves[1] && firstWinLineup.length && arranges.length != 4)) {
                        failure = "游戏未确认首胜阵容，已停止";
                        return;
                    }
                    refreshFirstWinDisplay(command.formation);
                    if (failure) return;
                    firstWinMoves.shift();
                }
                phase = "firstWinFormation";
                return;
            }
            if (event.type != "finish") { failure = "竞技场任务请求失败，已停止"; return; }
            if (phase == "firstWinTasks" || phase == "firstWinReward") {
                phase = phase == "firstWinTasks" ? "firstWinClaim" : "firstWinReloadTasks";
                return;
            }
            phase = phase == "loading" ? "tasks" : "refresh";
        }
        private static function onBattle(event:Object):void {
            if (!battle || battle.type != fightType || battle.isWatch) return;
            var keys:Class = cls("battle.def.BattleKeyDef");
            if (phase == "matching" && (event.key == keys["START"] || event.key == keys["PREWAR_START"])) phase = "battle";
            if ((phase == "matching" || phase == "battle") && event.key == keys["FAIL"]) failure = "竞技场战斗异常，已停止";
            if (phase == "battle" && event.key == keys["END"]) {
                completed++;
                returnAt = getTimer() + 1500;
                phase = "returning";
            }
        }
        private static function maintainBattle():void {
            if (battle.type != fightType || battle.isWatch) return;
            var layer:Object = cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")["singleton"].findLayerByName("fightUI");
            var over:Object = find(layer as DisplayObject, "com.tencent.morefun.naruto.plugin.battle.view::FightOverView", true);
            if (over && over.view && over.view.ui) {
                var ui:Object = over.view.ui;
                if (!confirmed) confirmed = ("defaultOkButton" in ui && click(ui.defaultOkButton)) ||
                    ("okButton" in ui && click(ui.okButton));
                return;
            }
            var data:Class = cls("com.tencent.morefun.naruto.plugin.battle.data.BattleData");
            if (phase != "battle" || requestedAuto || data["singleton"].fightState != data["FIGHT_STATE_FIGHTING"]) return;
            var types:Class = cls("com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup");
            if (!types["isEnableAutoType"](fightType)) return;
            requestedAuto = true;
            if (!types["getAutoStatus"](fightType)) {
                var auto:Class = cls("com.tencent.morefun.naruto.plugin.battle.command.RequestAutoFightCommand");
                new auto().call();
            }
        }
        private static function finish():void {
            phase = "closing";
            panel.close();
        }
        private static function dismissArenaPopup():Boolean {
            if (closingPopup && closingPopup.stage) return true;
            closingPopup = null;
            var boxes:Array = windows();
            for (var i:int = boxes.length - 1; i >= 0; i--) {
                var box:Object = boxes[i];
                var name:String = getQualifiedClassName(box);
                if (!box.isShow || name.indexOf(BASE + "view.ladder::") != 0) continue;
                var kind:String = name.substr((BASE + "view.ladder::").length);
                switch (kind) {
                    case "LadderResultSuccessBox":
                    case "LadderResultFailureBox":
                    case "LadderNewBox":
                    case "LadderMonthBox":
                        closingPopup = box;
                        box.close();
                        return true;
                    case "LadderNewTestNinjaBox":
                        var content:Object = box.content;
                        if (!content || !click(content.content_mc.skip_btn)) return true;
                        closingPopup = box;
                        return true;
                }
            }
            return false;
        }
        private static function drawOne(pool:Array):Object {
            const range:Number = 4294967296;
            var limit:Number = range - range % pool.length;
            var value:uint;
            // Discard the uneven tail so each index has the same probability.
            do { value = generateRandomBytes(4).readUnsignedInt(); } while (value >= limit);
            return pool.splice(value % pool.length, 1)[0];
        }
        private static function refreshFirstWinDisplay(formation:Object):void {
            var arena:Object = arenaModel();
            var bySequence:Object = {};
            var ninja:Object;
            for each (ninja in arena.storageNinjas) bySequence[ninja.sequence] = ninja;
            for each (ninja in arena.formation_ninjas) bySequence[ninja.sequence] = ninja;
            var members:Object = arena.formation_ninjas.slice(0, 0);
            for each (var row:Object in formation.arranges) {
                ninja = bySequence[row.sequence];
                if (!ninja) { failure = "无法刷新竞技场阵容，缺少已上阵忍者资料"; return; }
                members.push(ninja);
            }
            arena.formation = formation;
            arena.formation_ninjas = members;
            if (!panel || !panel.isShow || arena.m_tabIdx != 0) return;
            var ui:Object = skin(panel);
            // The native views wrap these timeline clips and redraw on assignment.
            for each (var name:String in ["troop", "storage", "skill"]) {
                var clip:DisplayObject = ui[name] as DisplayObject;
                var view:Object = clip ? clip.parent : null;
                if (view && "data" in view) view.data = arena;
            }
        }
        private static function rosterCommand():Class {
            var name:String = BASE + "command.GetFormationPackageNinjaCommand";
            try { return cls(name); } catch (missing:Error) {}
            var plugin:Object = app().getPluginInfo(cls("def.PluginDef")["ARENA"]);
            return plugin.domain.getDefinition(name) as Class;
        }
        private static function isSingleSlot(ninja:Object):Boolean {
            return ninja.cfg && ninja.cfg.occupyWidth == 1 && ninja.cfg.occupyHeight == 1;
        }
        private static function orderedDocks():Array {
            var troop:DisplayObject = skin(panel).troop as DisplayObject;
            if (!troop) return null;
            var docks:Array = [];
            var origin:Point = new Point();
            for (var i:int = 0; i < 9; i++) {
                var dock:DisplayObject = Object(troop)["item" + i] as DisplayObject;
                if (!dock || !dock.parent) return null;
                // The game moves each item into a wrapper at its original
                // position and resets the item's own x/y to zero.
                var position:Point = troop.globalToLocal(dock.localToGlobal(origin));
                if (!isFinite(position.x) || !isFinite(position.y)) return null;
                docks.push({location:i, x:position.x, y:position.y});
            }
            // The UI is numbered top to bottom, starting at the rightmost column.
            docks.sortOn("y", Array.NUMERIC);
            if (docks[2].y >= docks[3].y || docks[5].y >= docks[6].y) return null;
            var top:Array = docks.slice(0, 3).sortOn("x", Array.NUMERIC);
            var middle:Array = docks.slice(3, 6).sortOn("x", Array.NUMERIC);
            var bottom:Array = docks.slice(6, 9).sortOn("x", Array.NUMERIC);
            for each (var row:Array in [top, middle, bottom])
                if (row[0].x >= row[1].x || row[1].x >= row[2].x) return null;
            var result:Array = [];
            for (i = 2; i >= 0; i--) result.push(top[i].location, middle[i].location, bottom[i].location);
            return result;
        }
        private static function planLeaderMoves(major:Object, majorLocation:int, leader:Object, leaderLocation:int):Boolean {
            var docks:Array = orderedDocks();
            if (!docks) { failure = "无法确认竞技场九宫格编号，已停止"; return false; }
            var front:int = int(drawOne([0,1,2,3,4,5]));
            var destination:int = int(docks[front]);
            var remaining:Array = docks.slice(front + 1);
            if (destination == majorLocation) {
                majorLocation = int(docks[8]);
                if (majorLocation == leaderLocation) {
                    leaderLocation = int(docks[7]);
                    firstWinMoves.push({op:0, sequence:leader.sequence, location:leaderLocation});
                }
                firstWinMoves.push({op:0, sequence:major.sequence, location:majorLocation});
            }
            if (destination != leaderLocation)
                firstWinMoves.push({op:0, sequence:leader.sequence, location:destination});
            var spot:int = int(drawOne(remaining));
            if (spot != majorLocation) firstWinMoves.push({op:0, sequence:major.sequence, location:spot});
            for (var i:int = 2; i < firstWinLineup.length; i++)
                firstWinMoves.push({op:0, sequence:firstWinLineup[i].sequence, location:int(drawOne(remaining))});
            return true;
        }
        private static function planFirstWin(arena:Object):Boolean {
            if (!arena.formation || !arena.formation.arranges || !arena.formation_ninjas || !arena.storageNinjas) {
                failure = "竞技场未返回完整忍者名单，已停止";
                return false;
            }
            var majorType:Class = cls("majorRole.def.MajorNinjaDef");
            var major:Object = null;
            var majorLocation:int;
            var leader:Object = null;
            var leaderLocation:int;
            var remove:Array = [];
            var ninja:Object;
            var bySequence:Object = {};
            if (firstWinLeader && isNaN(leaderSequence) && arena.formation.arranges.length != 2) {
                failure = "带队模式启动前，请在竞技场阵容中只留下主角和一名带队忍者";
                return false;
            }
            for each (ninja in arena.formation_ninjas) bySequence[ninja.sequence] = ninja;
            for each (var row:Object in arena.formation.arranges) {
                ninja = bySequence[row.sequence];
                if (!ninja) { failure = "无法确认竞技场当前阵容，已停止"; return false; }
                if (majorType["isMajorNinjaId"](ninja.id)) {
                    if (major) { failure = "竞技场阵容存在多个主角，已停止"; return false; }
                    major = ninja;
                    majorLocation = row.location;
                } else if (firstWinLeader && (isNaN(leaderSequence) || row.sequence == leaderSequence)) {
                    leader = ninja;
                    leaderLocation = row.location;
                } else {
                    remove.push({op:1, sequence:row.sequence, location:0});
                }
            }
            if (!major || !isSingleSlot(major)) {
                failure = "无法确认竞技场主角站位，已停止";
                return false;
            }
            if (firstWinLeader) {
                if (!leader || !isSingleSlot(leader) || leader.forbbidenFlag) {
                    failure = "请在竞技场上阵一名可用的单格带队忍者，已停止";
                    return false;
                }
                leaderSequence = leader.sequence;
            }

            var priority:Array = [];
            var fillers:Array = [];
            var seen:Object = {};
            var unsupported:Boolean = false;
            // Include deployed ninja if the package lists them separately.
            for each (ninja in arena.storageNinjas.concat(arena.formation_ninjas)) {
                if (majorType["isMajorNinjaId"](ninja.id) || ninja.forbbidenFlag || seen[ninja.id] || (leader && ninja.id == leader.id)) continue;
                seen[ninja.id] = true;
                var eligible:Boolean = ninja.arenaWinFlag && !(ninja.hireLeftCd > 0);
                if (!isSingleSlot(ninja)) { if (eligible) unsupported = true; continue; }
                if (eligible) priority.push(ninja);
                else fillers.push(ninja);
            }
            firstWinLineup = [];
            var leaderNeedsWin:Boolean = leader && leader.arenaWinFlag && !(leader.hireLeftCd > 0);
            if (!priority.length && !leaderNeedsWin) {
                if (unsupported) { failure = "剩余首胜忍者无法用单格站位上阵，已停止"; return false; }
                firstWinMoves = completed > 0 ? remove : [];
                return true;
            }
            var needed:int = leader ? 2 : 3;
            if (priority.length + fillers.length < needed) {
                failure = "竞技场可用于抽选的忍者不足" + needed + "名，已停止";
                return false;
            }
            firstWinLineup.push(major);
            if (leader) firstWinLineup.push(leader);
            while (firstWinLineup.length < 4) firstWinLineup.push(drawOne(priority.length ? priority : fillers));
            firstWinMoves = remove;
            if (leader) return planLeaderMoves(major, majorLocation, leader, leaderLocation);
            var slots:Array = [0,1,2,3,4,5,6,7,8];
            for each (ninja in firstWinLineup) {
                var location:int = int(drawOne(slots));
                if (ninja !== major || location != majorLocation)
                    firstWinMoves.push({op:0, sequence:ninja.sequence, location:location});
            }
            return true;
        }
        private static function advanceFirstWinRewards():void {
            var taskCommand:Class;
            if (phase == "firstWinReloadTasks") {
                taskCommand = cls("task.commands.RequestTaskListCommand");
                issue(new taskCommand(), "firstWinTasks");
                return;
            }
            var taskModel:Object = model("TASK");
            if (!taskModel) return;
            var tasks:Array = taskModel.getTaskInfosByType(cls("task.defs.TaskTypeDef")["ARENA"]);
            for each (var task:Object in tasks) {
                if (task.state != cls("task.defs.TaskStateDef")["COMMIT_ABLE"]) continue;
                if (claimed[task.id]) { failure = "竞技场领奖后任务状态未更新，已停止"; return; }
                claimed[task.id] = true;
                taskCommand = cls("task.commands.RequestRewardTaskCommand");
                issue(new taskCommand(task.id), "firstWinReward");
                return;
            }
            phase = "firstWinFormation";
        }
        private static function leaderActsFirst(arranges:Object):Boolean {
            var leaderOrder:Number = NaN;
            var earliestOther:Number = Infinity;
            for each (var row:Object in arranges) {
                var order:Number = Number(row.order);
                if (isNaN(order)) return false;
                if (row.sequence == leaderSequence) leaderOrder = order;
                else earliestOther = Math.min(earliestOther, order);
            }
            return !isNaN(leaderOrder) && leaderOrder < earliestOther;
        }
        private static function advanceFirstWin(arena:Object, button:Object):void {
            var command:Class;
            if (phase == "opening" || phase == "refresh") {
                firstWinMoves = null;
                command = rosterCommand();
                issue(new command(0), "firstWinRoster");
                return;
            }
            if (!firstWinMoves) {
                if (!planFirstWin(arena)) return;
                claimed = {};
                phase = "firstWinReloadTasks";
            }
            if (phase == "firstWinReloadTasks" || phase == "firstWinClaim") {
                advanceFirstWinRewards();
                return;
            }
            if (!firstWinMoves.length) {
                if (firstWinLineup.length) {
                    if (firstWinLeader && !leaderActsFirst(arena.formation.arranges)) {
                        failure = "游戏未确认带队忍者第一个行动，已停止";
                        return;
                    }
                    beginMatch(button);
                }
                else finish();
                return;
            }
            var move:Object = firstWinMoves[0];
            command = cls("ninja.command.OperateFormationCommand");
            var formationType:Class = cls("serverProto.formation.FormationType");
            issue(new command(move.op, move.sequence, move.location, formationType["SINGLE_ARENA_INFERIOR"]), "firstWinFormation");
        }
        private static function advance(self:Object):void {
            if (phase == "battle" || phase == "returning") maintainBattle();
            if (phase == "battle" || self.isBattling || pending) return;
            if (phase == "closing") {
                if (!panel.isShow && !panel.stage) phase = "done";
                return;
            }
            panel = arenaPanel();
            var ui:Object = skin(panel);
            if (!ui) return;
            // Season notices can cover the arena before its match button becomes visible.
            if (phase != "matching" && dismissArenaPopup()) return;
            var arena:Object = arenaModel();
            if (phase == "opening" && arena && arena.m_tabIdx != 0 && !ui.pkMatching.visible) {
                panel.setTab(0);
                return;
            }
            var button:Object = ranked ? ui.pk_mc : ui.restPK_mc;
            if (phase == "matching") {
                if (button.visible) failure = "竞技场匹配已取消或超时";
                return;
            }
            if (!button.visible) return;
            if (phase == "returning") {
                if (getTimer() < returnAt) return;
                phase = "refresh";
            }
            if (firstWin) {
                if (arena && arena.m_tabIdx == 0) advanceFirstWin(arena, button);
                return;
            }
            if (attemptCount > 0) {
                if (completed >= attemptCount) finish();
                else beginMatch(button);
                return;
            }
            if (ranked) {
                if (!arena || !arena.baseResponse || arena.baseResponse === rankedResponse) return;
                if (arena.baseResponse.protectCardNum == 0) { finish(); return; }
                rankedResponse = arena.baseResponse;
                beginMatch(button);
                return;
            }
            var c:Class;
            if (phase == "opening" || phase == "refresh") {
                c = cls("task.commands.RequestTaskListCommand");
                issue(new c(), "loading");
                return;
            }
            if (phase != "tasks") return;
            var taskModel:Object = model("TASK");
            if (!taskModel) return;
            var tasks:Array = taskModel.getTaskInfosByType(cls("task.defs.TaskTypeDef")["ARENA"]).slice(0, 2);
            if (!tasks.length) { finish(); return; }
            var ready:Boolean = false;
            var downgrade:Object = null;
            for each (var task:Object in tasks) {
                if (task.state == cls("task.defs.TaskStateDef")["COMMIT_ABLE"]) {
                    if (claimed[task.id]) { failure = "竞技场领奖后任务状态未更新，已停止"; return; }
                    claimed[task.id] = true;
                    c = cls("task.commands.RequestRewardTaskCommand");
                    issue(new c(task.id), "reward");
                    return;
                }
                if (task.condState == 1) ready = true;
                else if (!downgrade && !lowered[task.id] && task.cfg && task.cfg.hard != 1) downgrade = task;
            }
            var freeDowngrade:Boolean = taskModel.arenaTaskDownNum > 0;
            if (downgrade && (freeDowngrade || (allowHalfRewards && completed < 100))) {
                c = cls("RSModel.command.RequestArenaTaskDownGradeCommand");
                lowered[downgrade.id] = true;
                issue(new c(downgrade.id), freeDowngrade ? "lower" : "lowerHalf");
                return;
            }
            if (!ready) {
                if (allowHalfRewards) failure = "仍有竞技场任务未完成，当前阵容不满足条件且无法继续降低难度，已停止";
                else finish();
                return;
            }
            if (completed >= 100) { failure = "竞技场已达到本次挑战上限，已停止"; return; }
            beginMatch(button);
        }
        private static function beginMatch(button:Object):void {
            if (!button.clickEnabled) { failure = "当前无法开始竞技场匹配，已停止"; return; }
            if (ranked) {
                var bag:Object = cls("bag.utils.BagUtils")["model"];
                if (!bag || bag.getTotalItemNumById(10840037) > 0 || bag.getTotalItemNumById(10840045) > 0) {
                    failure = "背包有挑战券或挑战书，请手动确认段位战斗或改用休闲战斗";
                    return;
                }
            }
            requestedAuto = false;
            confirmed = false;
            phase = "matching";
            if (!click(ranked ? button.pkbtn : button.restPKBtn)) failure = "竞技场匹配按钮不可用，已停止";
        }
        public static function run(action:String, mode:String, session:String, halfRewards:Boolean = false, requestedCount:Number = 0, useLeader:Boolean = false):String {
            try {
                if (action == "start") {
                    var self:Object = app().selfInfo;
                    var team:Object = model("TEAM");
                    if (token || !self || self.isBattling || self.isInDungeon || (team && team.isJoined))
                        return json({status:"blocked", message:"请退出组队，在未战斗的大地图或竞技场主界面启动"});
                    var scene:Object = cls("world.SceneConfig")["getSceneInfo"](app().globelInfo.sceneId);
                    if (!scene || scene.type != 1) return json({status:"blocked", message:"当前地图无法启动竞技场"});
                    ranked = mode == "ranked";
                    firstWin = mode == "first-win";
                    firstWinLeader = firstWin && useLeader;
                    leaderSequence = NaN;
                    firstWinMoves = firstWinLineup = null;
                    attemptCount = requestedCount;
                    allowHalfRewards = mode == "casual" && halfRewards;
                    var types:Class = cls("serverProto.fight.FightStartType");
                    fightType = ranked ? types["FIGHT_START_TYPE_PVP_ARENA"] : types["FIGHT_START_TYPE_PVP_LEISURE_ARENA"];
                    token = session; phase = "opening"; failure = ""; completed = 0; lowered = {}; claimed = {};
                    rankedResponse = null;
                    closingPopup = null;
                    battle = model("BATTLE");
                    battle.addEventListener("update", onBattle);
                    if (!arenaPanel()) {
                        var open:Class = cls("arena.command.OpenArenaCommand");
                        new open(0).call();
                    }
                    return json({status:"ok", allowHalfRewards:allowHalfRewards, attemptCount:attemptCount, firstWin:firstWin, firstWinLeader:firstWinLeader});
                }
                if (!token || token != session) return json({status:"stopped"});
                if (action == "stop") {
                    var matchingUI:Object = phase == "matching" ? skin(arenaPanel()) : null;
                    token = "";
                    clearPending();
                    if (battle) battle.removeEventListener("update", onBattle);
                    battle = null;
                    panel = null;
                    rankedResponse = null;
                    closingPopup = null;
                    if (matchingUI && matchingUI.pkMatching.visible) click(matchingUI.pkMatching.cancleBTN);
                    return json({status:"stopped"});
                }
                if (action == "state") {
                    if (!failure && phase != "done") advance(app().selfInfo);
                    return json({status:failure ? "error" : phase == "done" ? "done" : "ok", message:failure, phase:phase, completed:completed});
                }
                return json({status:"unsupported"});
            } catch (error:Error) { return json({status:"error", message:error.toString()}); }
        }
    }
}
