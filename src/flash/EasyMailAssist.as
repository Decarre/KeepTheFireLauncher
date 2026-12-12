package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.events.MouseEvent;
    import flash.text.StaticText;
    import flash.utils.Dictionary;
    import flash.utils.clearTimeout;
    import flash.utils.getDefinitionByName;
    import flash.utils.setTimeout;

    public class EasyMailAssist {
        private static const SUN_SEAL:int = 13102001;
        private static const CLAIM:String = "com.tencent.morefun.naruto.plugin.mail.command.RequestExtractItemCommand";
        private static const MAIL_EVENT:String = "com.tencent.morefun.naruto.plugin.mail.event.BaseMailDataEvent";
        private static const BUTTON_LABEL:String = "提取不含日印附件";
        private static var panels:Dictionary = new Dictionary(true);
        private static var active:Object;

        public static function install():void {}

        private static function cls(name:String):Class {
            return getDefinitionByName(name) as Class;
        }

        public static function eligible(mail:Object):Boolean {
            if (!mail || int(mail.id) <= 0 || mail.extractItemTime != 0 || !mail.itemList || !mail.itemList.length) return false;
            for each (var item:Object in mail.itemList) {
                if (!item || int(item.id) <= 0 || int(item.id) == SUN_SEAL) return false;
            }
            return true;
        }

        private static function hasEligible(mails:Array):Boolean {
            for each (var mail:Object in mails) if (eligible(mail)) return true;
            return false;
        }

        private static function fitNote(parent:DisplayObjectContainer, button:DisplayObject):void {
            var bounds:Object = button.getBounds(parent);
            for (var i:int = 0; i < parent.numChildren; i++) {
                var note:StaticText = parent.getChildAt(i) as StaticText;
                if (!note || note.text.indexOf("信件最长保存") < 0) continue;
                var original:Object = note.getBounds(parent);
                var room:Number = bounds.left - original.left - 6;
                if (bounds.intersects(original) && room > 0) note.scaleX *= room / original.width;
                return;
            }
        }

        public static function sync(panel:Object, mails:Array, extract:Object, remove:Object, click:Function):void {
            try {
                var state:Object = panels[panel];
                if (!state) {
                    if (!extract || !extract.parent || extract.parent !== remove.parent) return;
                    var type:Class = extract.constructor as Class;
                    var button:Object = new type();
                    var width:Number = Math.max(144, extract.width);
                    button.setSize(width, extract.height);
                    button.label = BUTTON_LABEL;
                    button.x = remove.x - width - 7;
                    button.y = remove.y;
                    extract.parent.addChild(button);
                    button.addEventListener(MouseEvent.CLICK, click);
                    state = {button:button, click:click};
                    panels[panel] = state;
                    fitNote(extract.parent, button);
                }
                state.mails = mails;
                state.button.enabled = active == null && !state.requireRefresh && hasEligible(mails);
            } catch (error:Error) {}
        }

        public static function busy():Boolean { return active != null; }

        public static function onExtract(panel:Object, event:Object, nativeLocked:Boolean):Boolean {
            var state:Object = panels[panel];
            if (!state || !event || event.currentTarget !== state.button) return busy();
            if (busy() || nativeLocked || !state.button.enabled) return true;
            state.queue = [];
            for each (var mail:Object in state.mails) if (eligible(mail)) state.queue.push(mail);
            if (state.queue.length == 0) return true;
            state.completed = 0;
            active = state;
            state.button.enabled = false;
            next(state);
            return true;
        }

        private static function clearRequest(state:Object):void {
            if (state.timer) clearTimeout(state.timer);
            state.timer = 0;
            if (state.command && state.listener) {
                state.command.removeEventListener("finish", state.listener);
                state.command.removeEventListener("faild", state.listener);
            }
            state.command = state.listener = null;
        }

        private static function finish(state:Object, message:String = ""):void {
            if (active !== state) return;
            clearRequest(state);
            active = null;
            state.queue = null;
            state.button.enabled = !state.requireRefresh && hasEligible(state.mails);
            cls("com.tencent.morefun.naruto.util.GameTip")["show"](
                "已提取 " + state.completed + " 封邮件的附件" + (message ? "，" + message : ""));
        }

        private static function next(state:Object):void {
            if (active !== state) return;
            while (state.queue.length) {
                var mail:Object = state.queue.shift();
                if (eligible(mail)) {
                    claim(state, mail);
                    return;
                }
            }
            finish(state);
        }

        private static function claim(state:Object, mail:Object):void {
            try {
                var commandType:Class = cls(CLAIM);
                var command:Object = new commandType(mail.id);
                state.command = command;
                state.listener = function(event:Object):void {
                    clearRequest(state);
                    if (event.type != "finish") {
                        finish(state, command.error || "提取失败，已停止");
                        return;
                    }
                    state.completed++;
                    try {
                        mail.extractItemTime = 1;
                        mail.dispatchChangedEvent();
                        var eventType:Class = cls(MAIL_EVENT);
                        var update:Object = new eventType(eventType["EXTRACT_ITEM_COMPLETE"]);
                        update.mailData = mail;
                        cls("base.ApplicationData")["singleton"].dispatchEvent(update);
                    } catch (error:Error) {}
                    setTimeout(next, 0, state);
                };
                command.addEventListener("finish", state.listener);
                command.addEventListener("faild", state.listener);
                state.timer = setTimeout(function():void {
                    state.requireRefresh = true;
                    finish(state, "游戏响应超时，请重新打开附件仓库核对");
                }, 15000);
                command.call();
            } catch (error:Error) {
                finish(state, "提取失败，已停止");
            }
        }

        public static function dispose(panel:Object):void {
            var state:Object = panels[panel];
            if (!state) return;
            delete panels[panel];
            if (active === state) {
                clearRequest(state);
                active = null;
            }
            state.button.removeEventListener(MouseEvent.CLICK, state.click);
            if (state.button.parent) state.button.parent.removeChild(state.button);
            state.button.dispose();
        }
    }
}
