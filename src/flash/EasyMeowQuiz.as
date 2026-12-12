package {
    import flash.events.DataEvent;
    import flash.utils.Dictionary;
    import flash.utils.getDefinitionByName;

    public class EasyMeowQuiz {
        private static const cats:Array = [27000501, 27000502, 27000503, 27000504];
        private static const CROWD_RADIUS:int = 100;
        private static const CROWD_SECONDS:int = 5;
        private static var view:Object;
        private static var bridge:Object;
        private static var answered:Object;
        private static var recordedQuestion:Object;
        private static var recordedMatch:Object;
        private static var revealedQuestion:Object;
        private static var pendingLearnKey:String = "";
        private static var crowd:Object;
        private static var previousCorrectArrivals:Dictionary;
        private static var previousAnswerRound:int = -1;
        private static var active:Boolean;
        private static var bank:Object;
        private static var round:int;
        private static var summary:String = "未启动";
        private static var activity:Array = [];

        public static function install():void {}

        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function app():Object { return cls("base.ApplicationData")["singleton"]; }
        private static function inScene():Boolean {
            var info:Object = app().globelInfo;
            var sceneId:int = int(info.sceneToId);
            if (!sceneId) sceneId = int(info.sceneId);
            return view != null && sceneId > 0 && cls("world.SceneConfig")["isKnowledge"](sceneId);
        }

        public static function control(action:String, data:String = ""):String {
            var json:Class = cls("JSON");
            try {
                if (action == "check" || action == "start") {
                    if (!inScene()) return json["stringify"]({error:"请先手动报名并进入喵问答场地"});
                    if (action == "start" && !active) {
                        bank = json["parse"](data);
                        active = true;
                        recordedQuestion = null;
                        revealedQuestion = null;
                        pendingLearnKey = "";
                        round = 0;
                        activity = [];
                        summary = "等待开题";
                    }
                } else if (action == "stop") {
                    finish("已停止喵问答");
                }
                return snapshot();
            } catch (error:Error) {
                return json["stringify"]({error:"读取喵问答状态失败"});
            }
        }

        private static function snapshot(detail:Object = null):String {
            var state:Object = {active:active, round:round, summary:summary, activity:activity};
            if (detail) state.detail = detail;
            return cls("JSON")["stringify"](state);
        }

        private static function publish(detail:Object = null):void {
            try {
                if (bridge) bridge.dispatchEvent(new DataEvent("easyMeowQuizState", false, false, snapshot(detail)));
            } catch (error:Error) {}
        }

        private static function onControl(event:DataEvent):void {
            var separator:int = event.data.indexOf("\n");
            event.data = control(event.data.substring(0, separator), event.data.substring(separator + 1));
        }

        public static function enter(panel:Object):void {
            view = panel;
            answered = null;
            clearCrowd();
            try {
                if (bridge) bridge.removeEventListener("easyMeowQuizControl", onControl);
                bridge = app().globelInfo;
                bridge.addEventListener("easyMeowQuizControl", onControl);
            } catch (error:Error) { bridge = null; }
        }

        public static function leave(panel:Object):void {
            if (view !== panel) return;
            if (active) finish("已离开喵问答场地");
            if (bridge) bridge.removeEventListener("easyMeowQuizControl", onControl);
            bridge = null;
            view = null;
            answered = null;
        }

        public static function gameOver():void {
            if (active) finish("喵问答已结束");
        }

        public static function reveal(question:Object, protocol:Object):void {
            try {
                if (!active || !question || question !== recordedQuestion || question === revealedQuestion || protocol.error) return;
                var reply:Object = protocol.serverMessage;
                if (!reply || !reply.hasLastAnswerIndex) return;
                var index:int = int(reply.lastAnswerIndex);
                if (index < 0 || index >= cats.length || index >= question.answerList.length) return;
                var text:String = String(question.answerList[index]);
                var answer:String = normalize(text);
                if (!answer) return;
                revealedQuestion = question;
                previousAnswerRound = int(question.no);
                previousCorrectArrivals = new Dictionary(true);
                if (crowd && crowd.question === question && crowd.arrivals) {
                    for (var player:Object in crowd.arrivals) {
                        if (crowd.arrivals[player] == index) previousCorrectArrivals[player] = index;
                    }
                }
                var learnKey:String = pendingLearnKey;
                pendingLearnKey = "";
                if (learnKey) bank[learnKey] = [answer];
                publish({type:"answer", letter:"ABCD".charAt(index), text:text, answer:answer, learnKey:learnKey});
            } catch (error:Error) {}
        }

        private static function finish(message:String):void {
            if (!active) return;
            active = false;
            bank = null;
            clearCrowd();
            summary = message;
            publish();
        }

        private static function clearCrowd():void {
            crowd = null;
            previousCorrectArrivals = null;
            previousAnswerRound = -1;
        }

        // Match the punctuation and width normalization used when importing the workbook.
        private static function normalize(value:String):String {
            var text:String = "";
            for (var i:int = 0; i < value.length; i++) {
                var code:int = value.charCodeAt(i);
                text += String.fromCharCode(code >= 0xFF01 && code <= 0xFF5E ? code - 0xFEE0 : code);
            }
            return text.toLowerCase().replace(/[\s?!.。、“”‘’「」『』【】,;:，；：《》〈〉·、]/g, "");
        }

        private static function titleFor(question:Object):String {
            return String(question.question).replace(/<\/?(?:b|i|u|font|span|p)\b[^>]*>/gi, "")
                .replace(/&nbsp;/gi, " ")
                .replace(/^\s*[【\[［][^】\]］]{0,40}提供\s*[】\]］]\s*[:：]?\s*/, "");
        }

        private static function lookupKey(question:Object, title:String):String {
            var text:String = normalize(title);
            if (!text || !question.hasIcon) return text;
            return question.icon > 0 ? "@image:" + question.icon + ":" + text : "";
        }

        private static function matchGuard(text:String):String {
            // Keep numbers, negation and ordering words distinct even in almost identical questions.
            return (text.match(/没有|不曾|不能|不会|不属于|不是|并非|不包括|未曾|错误|正确|最早|最晚|最多|最少|最先|最后|之前|之后|[不未无]|[0-9零〇一二三四五六七八九十百千万两]+/g) || []).join("|");
        }

        private static function trimWording(text:String):String {
            return text.replace(/^请问/, "").replace(/下列|以下/g, "")
                .replace(/哪一位/g, "哪位").replace(/哪一个/g, "哪个").replace(/哪一种/g, "哪种");
        }

        private static function bigrams(text:String):Object {
            var counts:Object = {};
            for (var i:int = 1; i < text.length; i++) {
                var pair:String = text.substr(i - 1, 2);
                counts[pair] = (counts[pair] || 0) + 1;
            }
            return counts;
        }

        private static function similarQuestion(key:String):Object {
            var words:String = trimWording(key);
            if (words.length < 10 || words.length > 120) return null;
            var guard:String = matchGuard(words);
            var query:Object = bigrams(words);
            var best:String = "";
            var score:Number = 0;
            var runnerUp:Number = 0;
            for (var candidate:String in bank) {
                if (candidate.indexOf("@image:") == 0 || Math.abs(candidate.length - key.length) > 7) continue;
                var text:String = trimWording(candidate);
                if (text.length < 10 || Math.abs(text.length - words.length) > 4 || matchGuard(text) != guard) continue;
                var pairs:Object = bigrams(text);
                var overlap:int = 0;
                for (var pair:String in pairs) {
                    if (query[pair]) overlap += Math.min(query[pair], pairs[pair]);
                }
                var similarity:Number = 2 * overlap / (words.length + text.length - 2);
                if (similarity > score) {
                    runnerUp = score;
                    score = similarity;
                    best = candidate;
                } else if (similarity > runnerUp) {
                    runnerUp = similarity;
                }
            }
            if (score < 0.82) return null;
            return {key:best, score:Math.round(score * 1000) / 1000, ambiguous:score - runnerUp < 0.08};
        }

        private static function bankMatch(question:Object, key:String, allowed:Array):Object {
            if (key && bank.hasOwnProperty(key)) return matchOptions(question, bank[key], allowed);
            var missing:Object = {choice:-1, reason:question.hasIcon ? "图片题" : "题库缺题", learnKey:key};
            if (!key || question.hasIcon) return missing;
            var similar:Object = similarQuestion(key);
            if (!similar) return missing;
            missing.matchedTitle = similar.key;
            missing.similarity = similar.score;
            if (similar.ambiguous) {
                missing.reason = "相似题有歧义";
                return missing;
            }
            var result:Object = matchOptions(question, bank[similar.key], allowed);
            result.matchedTitle = similar.key;
            result.similarity = similar.score;
            result.learnKey = key;
            if (result.choice < 0) result.reason = "相似题：" + result.reason;
            return result;
        }

        private static function matchOptions(question:Object, answers:Array, allowed:Array):Object {
            if (answers.length != 1) return {choice:-1, reason:"题库答案冲突", answers:answers};
            var match:int = -1;
            var excluded:Boolean = false;
            for (var index:int = 0; index < question.answerList.length; index++) {
                if (answers.indexOf(normalize(String(question.answerList[index]))) < 0) continue;
                if (allowed.indexOf(index) < 0) {
                    excluded = true;
                    continue;
                }
                if (match >= 0) return {choice:-1, reason:"多个选项匹配题库答案", answers:answers};
                match = index;
            }
            if (match >= 0) return {choice:match, answers:answers};
            return {choice:-1, reason:excluded ? "题库答案已被排除" : "题库答案与选项不符", answers:answers};
        }

        private static function distance(position:Object, cat:Object):Number {
            var dx:Number = position.x - cat.x;
            var dy:Number = position.y - cat.y;
            return dx * dx + dy * dy;
        }

        private static function observedPlayers(model:Object):Array {
            var players:Array = [];
            for each (var player:Object in model.players) players.push(player);
            for each (var follower:Object in model.selfFollowPlayerList) players.push(follower);
            for each (var group:Object in model.groups) {
                var members:Array = [group.captain];
                for each (var member:Object in group.members) members.push(member);
                for each (var data:Object in members) {
                    if (data) players.push(model.getGroupPlayer(data.uin, data.role, data.svrId));
                }
            }
            return players;
        }

        private static function playerZones(targets:Array, model:Object):Dictionary {
            var zones:Dictionary = new Dictionary(true);
            for each (var player:Object in observedPlayers(model)) {
                if (!player || player === model.selfPlayer || zones[player] !== undefined) continue;
                var zone:int = -1;
                var best:Number = CROWD_RADIUS * CROWD_RADIUS;
                for (var index:int = 0; index < targets.length; index++) {
                    var range:Number = distance(player, targets[index]);
                    if (range >= best) continue;
                    zone = index;
                    best = range;
                }
                zones[player] = zone;
            }
            return zones;
        }

        private static function sampleCrowd(question:Object, seconds:int):void {
            if (crowd && crowd.question === question && (seconds > CROWD_SECONDS || crowd.arrivals)) return;
            var targets:Array = [];
            var npcs:Object = app().getModel("npc.NpcModel");
            for each (var id:int in cats) {
                var target:Object = npcs.getNpcByListId(id);
                if (!target) return;
                targets.push(target);
            }
            var playerModel:Object = app().getModel("player.PlayerModel");
            var zones:Dictionary = playerZones(targets, playerModel);
            if (!crowd || crowd.question !== question) {
                crowd = {question:question, baseline:zones};
            }
            if (seconds > CROWD_SECONDS) return;

            var arrivals:Dictionary = new Dictionary(true);
            var fresh:Array = [0, 0, 0, 0];
            var stayed:Array = [0, 0, 0, 0];
            for (var player:Object in zones) {
                var zone:int = zones[player];
                if (zone < 0 || crowd.baseline[player] === undefined) continue;
                if (crowd.baseline[player] != zone) {
                    arrivals[player] = zone;
                    fresh[zone]++;
                } else if (previousAnswerRound == int(question.no) - 1 &&
                    previousCorrectArrivals && previousCorrectArrivals[player] === zone) {
                    stayed[zone]++;
                }
            }
            crowd.arrivals = arrivals;
            crowd.targets = targets;
            crowd.self = playerModel.selfPlayer;
            crowd.fresh = fresh;
            crowd.stayed = stayed;
        }

        private static function crowdChoice(allowed:Array):int {
            var choice:int = allowed[0];
            for each (var candidate:int in allowed) {
                var score:int = 2 * crowd.fresh[candidate] + crowd.stayed[candidate];
                var best:int = 2 * crowd.fresh[choice] + crowd.stayed[choice];
                if (score > best ||
                    (score == best && distance(crowd.self, crowd.targets[candidate]) < distance(crowd.self, crowd.targets[choice]))) {
                    choice = candidate;
                }
            }
            return choice;
        }

        public static function tick(panel:Object, question:Object, seconds:int):void {
            if (!active || panel !== view || !question || seconds <= 0) return;
            try {
                if (!inScene()) { finish("已离开喵问答场地"); return; }
                sampleCrowd(question, seconds);
                if (question === answered) return;
                round = int(question.no) + 1;
                var allowed:Array = [];
                for (var i:int = 0; i < cats.length && i < question.answerList.length; i++) {
                    if (question.dislodgeErrAnswerList.indexOf(i) < 0) allowed.push(i);
                }
                var title:String = titleFor(question);
                var key:String = lookupKey(question, title);
                var match:Object = recordedQuestion === question ? recordedMatch : bankMatch(question, key, allowed);
                if (match.choice >= 0 && allowed.indexOf(match.choice) < 0) match = bankMatch(question, key, allowed);
                var choice:int = match.choice;
                var fromBank:Boolean = choice >= 0;
                if (recordedQuestion !== question) {
                    recordedQuestion = question;
                    recordedMatch = match;
                    pendingLearnKey = match.learnKey || "";
                    var options:Array = [];
                    for (i = 0; i < cats.length && i < question.answerList.length; i++) {
                        options.push({letter:"ABCD".charAt(i), text:String(question.answerList[i]), excluded:allowed.indexOf(i) < 0});
                    }
                    var entry:Object = {type:"question", rawTitle:String(question.question), title:title, lookupKey:key,
                        options:options, imageId:question.hasIcon ? question.icon : null,
                        match:fromBank ? (match.matchedTitle ? "题库近似命中" : "题库命中") : match.reason,
                        bankAnswers:match.answers || [], seconds:seconds};
                    if (match.matchedTitle) {
                        entry.matchedTitle = match.matchedTitle;
                        entry.similarity = match.similarity;
                    }
                    publish(entry);
                }
                if (!allowed.length) return;
                var npc:Object;
                var decision:String = match.matchedTitle ? "题库近似匹配" : "题库";
                if (fromBank) {
                    npc = app().getModel("npc.NpcModel").getNpcByListId(cats[choice]);
                } else {
                    if (seconds > CROWD_SECONDS) {
                        var waiting:String = "第 " + round + " 题 · " + match.reason + "，等待剩余 " + CROWD_SECONDS + " 秒统计走位";
                        if (summary != waiting) {
                            summary = waiting;
                            publish();
                        }
                        return;
                    }
                    if (!crowd || crowd.question !== question || !crowd.arrivals) return;
                    choice = crowdChoice(allowed);
                    npc = crowd.targets[choice];
                    var fresh:int = crowd.fresh[choice];
                    var stayed:int = crowd.stayed[choice];
                    decision = (fresh || stayed ? "新到 " + fresh + " 人，留守 " + stayed + " 人" : "无参考票，选最近") + "，" + match.reason;
                }
                if (!npc) return;
                var command:Class = cls("player.commands.SelfMoveToNpcCommand");
                answered = question;
                new command(npc.getCfg().id, 50).call();
                summary = "第 " + round + " 题选择 " + "ABCD".charAt(choice) + "（" + decision + "）";
                activity.push(summary + " · " + title);
                var detail:Object = {type:"decision", choice:"ABCD".charAt(choice), source:fromBank ? "bank" : "fallback",
                    reason:decision, seconds:seconds};
                if (!fromBank) {
                    detail.arrivals = crowd.fresh;
                    detail.stayed = crowd.stayed;
                } else if (match.matchedTitle) {
                    detail.matchedTitle = match.matchedTitle;
                    detail.similarity = match.similarity;
                }
                publish(detail);
            } catch (error:Error) {
                finish("喵问答执行失败，已停止");
            }
        }
    }
}
