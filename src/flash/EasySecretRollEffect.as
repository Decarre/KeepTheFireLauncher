package {
    import flash.display.DisplayObjectContainer;
    import flash.events.MouseEvent;
    import flash.text.TextField;
    import flash.text.TextFieldAutoSize;
    import flash.text.TextFormat;
    import flash.utils.getDefinitionByName;
    import flash.utils.Dictionary;

    public class EasySecretRollEffect {
        private static const LABEL:String = "easySecretRollEffect";
        private static const TOTAL:String = "easySecretRollTotal";
        private static const LIST_WIDTH:int = 203;
        private static const effects:Object = {};
        private static const reelsByButton:Dictionary = new Dictionary(true);

        public static function install():void {}

        public static function update(view:DisplayObjectContainer, item:Object):void {
            try {
                var label:TextField = view.getChildByName(LABEL) as TextField;
                var effect:String = effectFor(item.itemId);
                if (effect == "") {
                    if (label) label.visible = false;
                    return;
                }
                if (!label) {
                    label = new TextField();
                    label.name = LABEL;
                    label.x = 5;
                    label.y = 3;
                    label.autoSize = TextFieldAutoSize.LEFT;
                    label.background = true;
                    label.backgroundColor = 0x162638;
                    label.defaultTextFormat = new TextFormat("_sans", 14, 0xFFF0C4, true);
                    label.mouseEnabled = false;
                    label.selectable = false;
                    view.addChild(label);
                }
                if (label.text != effect) label.text = effect;
                label.visible = true;
            } catch (error:Error) {}
        }

        private static function effectFor(id:int):String {
            if (id in effects) return effects[id];
            var data:Object = secretData();
            // The advance panel starts at level 2, including rolls currently locked at level 1.
            var firstUpgrade:Object = data.getSecretRollItem(id, 2);
            if (!firstUpgrade) return "";
            var names:Array = data.attrNames;
            for (var index:int = 0; index < names.length; index++) {
                if (names[index] != "先攻" && firstUpgrade["attrValue" + (index + 1)] > 0) {
                    effects[id] = String(names[index]);
                    return effects[id];
                }
            }
            return "";
        }

        private static function secretData():Object {
            var util:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.secretRoll.SecretDataUtil") as Class;
            return util["getInstance"]();
        }

        public static function bindTotal(view:Object, reels:Array):void {
            try {
                var button:Object = view.getChildByName(TOTAL);
                if (!button) {
                    var advance:Object = view.rightContent.okBtn;
                    var buttonClass:Class = getDefinitionByName("naruto.component.controls.ButtonNormalYellow") as Class;
                    button = new buttonClass();
                    button.name = TOTAL;
                    button.label = "总属性加成";
                    button.setSize(advance.width, advance.height);
                    button.addEventListener(MouseEvent.CLICK, showTotal);
                    view.addChild(button);
                }
                reelsByButton[button] = reels;
                positionTotal(view);
            } catch (error:Error) {}
        }

        public static function positionTotal(view:Object):void {
            try {
                var button:Object = view.getChildByName(TOTAL);
                if (!button) return;
                var advance:Object = view.rightContent.okBtn;
                button.x = Math.round((LIST_WIDTH - button.width) / 2);
                button.y = view.rightContent.y + advance.y;
            } catch (error:Error) {}
        }

        private static function addAttributes(totals:Array, config:Object):void {
            if (!config) return;
            for (var index:int = 0; index < totals.length; index++) {
                totals[index] += int(config["attrValue" + (index + 1)]);
            }
        }

        public static function totalText(reels:Array):String {
            var data:Object = secretData();
            var names:Array = data.attrNames;
            var totals:Array = [];
            for (var index:int = 0; index < names.length; index++) totals[index] = 0;
            var unlocked:int = 0;
            for each (var reel:Object in reels) {
                if (!reel || reel.unlock != 1) continue;
                unlocked++;
                addAttributes(totals, data.getSecretRollItem(reel.id, reel.lvl));
                for each (var fragment:Object in reel.fragmentList) {
                    if (fragment) addAttributes(totals, data.getSecretCanJuanItem(fragment.id, fragment.lvl));
                }
            }
            var lines:Array = [];
            var row:Array = [];
            for (index = 0; index < totals.length; index++) {
                if (!totals[index]) continue;
                row.push(names[index] + " " + (totals[index] > 0 ? "+" : "") + totals[index]);
                if (row.length == 3) { lines.push(row.join("　")); row = []; }
            }
            if (row.length) lines.push(row.join("　"));
            if (!unlocked) return "暂无已解锁的秘卷";
            if (!lines.length) lines.push("当前暂无属性加成");
            return "已解锁 " + unlocked + " 个秘卷\n\n" + lines.join("\n");
        }

        private static function showTotal(event:MouseEvent):void {
            try {
                var dialog:Class = getDefinitionByName("ui.command.ShowTextBoxCommand") as Class;
                var flags:Class = getDefinitionByName("def.BoxFlagDef") as Class;
                var command:Object = new dialog("秘卷总属性加成\n" + totalText(reelsByButton[event.currentTarget]), flags["OK"], true);
                command.call();
            } catch (error:Error) {}
        }
    }
}
