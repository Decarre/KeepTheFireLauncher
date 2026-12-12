package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.display.Sprite;
    import flash.display.Stage;
    import flash.events.Event;
    import flash.events.MouseEvent;
    import flash.text.TextField;
    import flash.text.TextFormat;
    import flash.utils.Dictionary;
    import flash.utils.getDefinitionByName;

    public class EasyBattleUnitDetails {
        private static const MOTION:String = "com.tencent.morefun.naruto.plugin.motion.";
        private static const STATE_ALIASES:Object = {"盲目":"目盲"};
        // Multiple battle statuses share the same visual resource. Use the skill configuration's names.
        private static const STATE_NAMES_BY_ID:Object = {
            "40000001": "点燃",
            "40100013": "点燃",
            "40110013": "点燃",
            "40120013": "点燃",
            "40130013": "点燃",
            "40140013": "粘土附着",
            "40150013": "灼烧",
            "40160013": "灼烧",
            "40170013": "灼烧",
            "40200013": "点燃",
            "40200539": "极度焦虑",
            "40600570": "明神门封印+1",
            "40600622": "爆燃",
            "40600637": "火灼",
            "40600743": "中毒",
            "40900044": "点燃"
        };
        private static const STATE_DETAILS_BY_NAME:Object = {
            "点燃": "持续受到点燃伤害。",
            "中毒": "持续受到毒伤。",
            "目盲": "限制目标进行普攻。",
            "麻痹": "限制目标发动追打。",
            "封穴": "限制目标释放奥义。",
            "混乱": "影响目标的攻击行为，可能攻击己方单位。",
            "压制免疫": "压制目标的不良状态免疫。"
        };
        private static var scene:DisplayObjectContainer;
        private static var units:Array;
        private static var stage:Stage;
        private static var selected:Object;
        private static var buffs:Dictionary;
        private static var attacks:Dictionary;
        private static var stateColors:Object;
        private static var round:int;
        private static var panel:Sprite;
        private static var label:TextField;
        private static var statusMeasure:TextField;
        private static var visibleStatuses:Object;
        private static var statusCatalog:Object;
        private static var openStatus:int;
        private static var clickX:Number;
        private static var clickY:Number;

        public static function install():void {}

        public static function bind(view:DisplayObjectContainer, items:Array):void {
            unbind(scene);
            scene = view;
            units = items;
            buffs = new Dictionary(true);
            attacks = new Dictionary(true);
            round = 0;
            scene.addEventListener(Event.ADDED_TO_STAGE, attach);
            scene.addEventListener(Event.REMOVED_FROM_STAGE, detach);
            if (scene.stage) attach(null);
        }

        public static function unbind(view:DisplayObjectContainer):void {
            if (!scene || view != scene) return;
            detach(null);
            scene.removeEventListener(Event.ADDED_TO_STAGE, attach);
            scene.removeEventListener(Event.REMOVED_FROM_STAGE, detach);
            scene = null;
            units = null;
            buffs = null;
            attacks = null;
        }

        private static function attach(event:Event):void {
            stage = scene.stage;
            stage.addEventListener(MouseEvent.CLICK, choose, true);
            stage.addEventListener(Event.RESIZE, place);
        }

        private static function detach(event:Event):void {
            dismiss();
            if (!stage) return;
            stage.removeEventListener(MouseEvent.CLICK, choose, true);
            stage.removeEventListener(Event.RESIZE, place);
            stage = null;
        }

        private static function choose(event:MouseEvent):void {
            try {
                var target:DisplayObject = event.target as DisplayObject;
                if (panel && target && panel.contains(target)) return;
                var hit:Object = null;
                if (target && (target == scene || scene.contains(target))) {
                    for each (var unit:Object in units) {
                        if (unit.visible && unit.stage == stage && unit.data && unit.data.hp > 0 &&
                            (!hit || unit.y >= hit.y) && unit.hitTestBody(event.stageX, event.stageY)) hit = unit;
                    }
                }
                if (!hit) { dismiss(); return; }
                if (selected != hit) {
                    dismiss();
                    selected = hit;
                    selected.addEventListener(Event.REMOVED_FROM_STAGE, selectedRemoved);
                }
                clickX = event.stageX;
                clickY = event.stageY;
                draw();
            } catch (ignored:Error) { dismiss(); }
        }

        private static function selectedRemoved(event:Event):void { dismiss(); }

        private static function dismiss():void {
            if (selected) selected.removeEventListener(Event.REMOVED_FROM_STAGE, selectedRemoved);
            selected = null;
            visibleStatuses = null;
            openStatus = 0;
            if (panel && panel.parent) panel.parent.removeChild(panel);
        }

        public static function buffChanged(unit:Object, active:Array):void {
            if (!scene) return;
            buffs[unit] = active;
            if (unit == selected) refresh();
        }

        public static function action(manager:Object, mode:uint, position:int):void {
            if (!scene) return;
            try {
                // Mode 1 is invoked by MotionPlayer after identifying a TYPE_COMMON skill.
                if (mode == 1) {
                    var unit:Object = manager.getNinjaByPos(position);
                    if (!unit) return;
                    attacks[unit] = int(attacks[unit]) + 1;
                    if (unit == selected) refresh();
                } else if (mode == 3 && selected) refresh(); // Synchronized speed change.
            } catch (ignored:Error) {}
        }

        public static function nextRound(value:int):void {
            if (!scene || value == round) return;
            if (round > 0) attacks = new Dictionary(true);
            round = value;
            refresh();
        }

        private static function refresh():void {
            if (!selected) return;
            try { draw(); } catch (ignored:Error) { dismiss(); }
        }

        private static function encodeMarkup(value:String):String {
            return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        }

        private static function caption(value:String):String {
            return "<font color='#A9BBD0'>" + value + "</font>";
        }

        private static function conditions(active:Array):String {
            visibleStatuses = {};
            if (!active || !active.length) return "无";
            var groups:Array = [[], [], [], [], []];
            loadStateColors();
            loadStatusCatalog();
            for each (var buff:Object in active) {
                var id:int = buff.buffId;
                if (id <= 0 || visibleStatuses[id]) continue;
                var state:Array = statusCatalog[id];
                var ambiguous:Boolean = state && Boolean(state[5]);
                var name:String = state && state[3] ? state[3] : STATE_NAMES_BY_ID[id];
                if (!name && !ambiguous && buff.cfg) {
                    var resourceName:String = String(buff.cfg.name || "").replace(/^\s+|\s+$/g, "");
                    // This shared effect represents several distinct states, including unknown IDs.
                    if (resourceName != "灼烧BUFF") name = resolveStateName(resourceName);
                }
                var color:String = statusColor(name, state);
                var group:int = !name ? 4 : color == "#FFFF00" ? 0 : color == "#00FF00" ? 1 :
                    color == "#FF0000" ? 2 : 3;
                var displayName:String = name || "状态 #" + id;
                visibleStatuses[id] = {name:name, label:displayName, layers:buff.overlay};
                var suffix:String = buff.overlay > 1 ? " ×" + buff.overlay : "";
                groups[group].push({id:id, color:color, name:displayName, suffix:suffix});
            }
            return statusLines(groups[0].concat(groups[1], groups[2], groups[3], groups[4]));
        }

        private static function statusColor(name:String, state:Array):String {
            if (!name) return "#B8C7D9";
            if (/^[\u3400-\u9fff、 ]+\s*[+＋\-－−]\s*\d/.test(name)) return "#FFFFFF";
            var base:String = name.replace(/(?:\+\d+|Y)$/, "");
            return (catalogColor(name) || catalogColor(base) || (state && state[4] || !state || !state[3] ?
                "#FF0000" : "#FFFFFF")).toUpperCase();
        }

        private static function statusLines(entries:Array):String {
            if (!entries.length) return "无";
            var html:String = "";
            var line:String = "";
            var maxWidth:Number = label.width - 4;
            for each (var entry:Object in entries) {
                var item:String = entry.name + entry.suffix;
                statusMeasure.text = item;
                if (statusMeasure.textWidth > maxWidth) {
                    var shortened:String = entry.name;
                    do {
                        shortened = shortened.substr(0, shortened.length - 1);
                        item = shortened + "…" + entry.suffix;
                        statusMeasure.text = item;
                    } while (shortened.length && statusMeasure.textWidth > maxWidth);
                    if (statusMeasure.textWidth > maxWidth) item = "…";
                }
                var combined:String = line ? line + "　" + item : item;
                statusMeasure.text = combined;
                if (line && statusMeasure.textWidth > maxWidth) {
                    html += "<br>";
                    combined = item;
                } else if (line) {
                    html += "　";
                }
                html += "<a href='event:" + entry.id + "'><font color='" + entry.color + "'><u>" +
                    encodeMarkup(item) + "</u></font></a>";
                line = combined;
            }
            return html;
        }

        private static function toggleStatus(event:MouseEvent):void {
            var index:int = label.getCharIndexAtPoint(event.localX, event.localY);
            if (index < 0) return;
            var link:String = label.getTextFormat(index, index + 1).url;
            if (!link || link.indexOf("event:") != 0) return;
            var id:int = int(link.substr(6));
            if (!selected || !visibleStatuses || !visibleStatuses[id]) return;
            openStatus = openStatus == id ? 0 : id;
            refresh();
        }

        private static function statusDetails():String {
            var status:Object = visibleStatuses[openStatus];
            if (!status) {
                openStatus = 0;
                return "";
            }
            loadStatusCatalog();
            var entry:Array = statusCatalog[openStatus];
            var details:String = entry ? entry[0] : "";
            if (!details && !(entry && entry[5])) details = STATE_DETAILS_BY_NAME[status.name];
            if (!details) details = "暂无可核实的说明。";
            var related:String = "";
            if (entry && entry[2]) {
                related = "<br>" + caption("关联技能") + "　" + encodeMarkup(entry[1].join("、"));
                if (entry[2] > entry[1].length) related += " 等 " + entry[2] + " 项";
            }
            var metadata:String = (status.name ? "　#" + openStatus : "") +
                (status.layers > 1 ? " · " + status.layers + " 层" : "");
            return "<br><br><b>" + encodeMarkup(status.label) + "</b>" + caption(metadata) +
                "<br>" + encodeMarkup(details) + related;
        }

        private static function loadStatusCatalog():void {
            if (statusCatalog) return;
            var formatter:Class = getDefinitionByName("JSON") as Class;
            var source:Class = getDefinitionByName("EasyBattleStatusCatalog") as Class;
            statusCatalog = formatter["parse"](source["data"]);
        }

        private static function resolveStateName(name:String):String {
            var exact:String = catalogName(name);
            if (exact) return exact;

            // Battle configuration uses resource labels such as numbered variants, BUFF suffixes,
            // and labels qualified by a source or subtype. Resolve only complete catalog names.
            var normalized:String = stripStateSuffix(name);
            var whole:String = catalogName(normalized);
            if (whole) return whole;
            if (/免疫|解除|抵抗|反弹/.test(name)) return "";

            var chunks:Array = name.split(/[\s\-－—:：·]+/);
            var bestName:String = "";
            for each (var chunk:String in chunks) {
                var candidate:String = catalogName(chunk) || catalogName(stripStateSuffix(chunk));
                if (candidate.length > bestName.length) bestName = candidate;
            }
            return bestName;
        }

        private static function stripStateSuffix(name:String):String {
            return name.replace(/(?:BUFF?[0-9０-９]*|[0-9０-９]+|[A-Z])$/, "");
        }

        private static function catalogName(name:String):String {
            if (STATE_ALIASES.hasOwnProperty(name)) name = STATE_ALIASES[name];
            return catalogColor(name) ? name : "";
        }

        private static function catalogColor(name:String):String {
            if (!name) return "";
            if (stateColors && stateColors.hasOwnProperty(name)) return stateColors[name];
            return /^(点燃|中毒|定身|混乱|目盲|麻痹|睡眠|标记|封穴|迟缓)$/.test(name) ? "#FF0000" : "";
        }

        private static function loadStateColors():void {
            if (stateColors) return;
            try {
                var filter:Class = getDefinitionByName("skill.config.SkillDef") as Class;
                var count:int = int(filter["exStateNum"]);
                if (!count) return;
                stateColors = {};
                for (var id:int = 1; id <= count; id++) {
                    var name:String = filter["getExStatesString"]([id]);
                    if (!name) continue;
                    var markup:String = filter["getExStateColorString"](id);
                    var color:Array = /#([0-9a-f]{1,6})['"]/i.exec(markup);
                    if (color) stateColors[name] = "#" + ("000000" + color[1]).substr(-6);
                }
            } catch (missingFilter:Error) {}
        }

        private static function draw():void {
            if (!stage || !selected.stage || !selected.data || selected.data.hp <= 0) { dismiss(); return; }
            var data:Object = selected.data;
            if (!panel) {
                panel = new Sprite();
                panel.mouseEnabled = false;
                label = new TextField();
                var format:TextFormat = new TextFormat("_sans", 14, 0xe8eff7);
                format.leading = 3;
                label.defaultTextFormat = format;
                statusMeasure = new TextField();
                statusMeasure.defaultTextFormat = format;
                label.multiline = true;
                label.wordWrap = true;
                label.selectable = false;
                label.addEventListener(MouseEvent.CLICK, toggleStatus);
                label.x = 12;
                label.y = 9;
                panel.addChild(label);
            }
            label.width = Math.min(332, Math.max(1, stage.stageWidth - 32));
            var name:String = data.name || selected.cfg.cfgInfo.name || "战斗单位";
            var speed:String = data.speed > 0 ? String(data.speed) : "未知";
            label.htmlText = "<font size='16' color='#FFFFFF'><b>" + encodeMarkup(name) + "</b></font>" +
                "<br>" + caption("先攻") + " " + speed +
                "<br>" + caption("本回合普攻") + "　已记录 " + int(attacks[selected]) + " 次" +
                "<br><br><b>战斗状态</b><br>" + conditions(buffs[selected]) + statusDetails();
            label.height = label.textHeight + 5;
            panel.graphics.clear();
            panel.graphics.lineStyle(1, 0x66819d, 0.9);
            panel.graphics.beginFill(0x121c2b, 0.97);
            panel.graphics.drawRoundRect(0, 0, label.width + 24, label.height + 18, 12, 12);
            panel.graphics.endFill();
            if (!panel.parent) stage.addChild(panel);
            place(null);
        }

        private static function place(event:Event):void {
            if (!stage || !panel || !panel.parent) return;
            if (event && label.width != Math.min(332, Math.max(1, stage.stageWidth - 32))) {
                refresh();
                return;
            }
            panel.x = Math.max(4, Math.min(clickX + 16, stage.stageWidth - panel.width - 4));
            panel.y = Math.max(4, Math.min(clickY + 16, stage.stageHeight - panel.height - 4));
        }
    }
}
