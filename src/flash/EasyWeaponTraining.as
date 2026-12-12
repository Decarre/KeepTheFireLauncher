package {
    import flash.display.MovieClip;
    import flash.display.Sprite;
    import flash.events.MouseEvent;
    import flash.geom.Rectangle;
    import flash.text.TextField;
    import flash.text.TextFormat;
    import flash.utils.Dictionary;
    import flash.utils.getTimer;

    public class EasyWeaponTraining {
        private static const panels:Dictionary = new Dictionary(true);

        public static function install():void {}

        public static function bind(ui:MovieClip, start:Object):void {
            var ready:MovieClip = ui.gameReady;
            var bounds:Rectangle = ready.startbtn.getBounds(ready).union(ready.trainingbtn.getBounds(ready));
            var button:Sprite = new Sprite();
            button.graphics.lineStyle(2, 0xd8af5d);
            button.graphics.beginFill(0x753b1c);
            button.graphics.drawRoundRect(0, 0, 146, 32, 8);
            button.graphics.endFill();
            var label:TextField = new TextField();
            label.defaultTextFormat = new TextFormat("_sans", 16, 0xffedb2, true, null, null, null, null, "center");
            label.text = "一键投掷";
            label.width = 146;
            label.height = 26;
            label.y = 4;
            label.mouseEnabled = false;
            button.addChild(label);
            button.buttonMode = true;
            button.x = bounds.x + (bounds.width - 146) / 2;
            button.y = bounds.bottom + 16;
            button.visible = false;
            var state:Object = {button:button, remaining:0, awaiting:-1, active:false, until:0};
            panels[ui] = state;
            button.addEventListener(MouseEvent.CLICK, function(event:MouseEvent):void {
                event.stopPropagation();
                if (state.active || state.awaiting >= 0 || state.remaining <= 0) return;
                state.active = true;
                state.awaiting = -1;
                state.until = getTimer() + 15000;
                start.dispatchEvent(new MouseEvent(MouseEvent.CLICK, true));
            });
            ready.addChild(button);
        }

        public static function refresh(ui:MovieClip, result:Object):void {
            var state:Object = panels[ui];
            if (!state || !result) return;
            state.remaining = int(result.remainCount);
            if (state.awaiting >= 0 && state.remaining < state.awaiting) {
                state.awaiting = -1;
                state.until = getTimer() + 15000;
            }
            state.button.visible = state.remaining > 0 && state.awaiting < 0;
        }

        public static function tick(ui:MovieClip, locked:Boolean, paused:Boolean):void {
            var state:Object = panels[ui];
            if (!state || !state.active || !ui.stage) return;
            var parent:Object = ui;
            while (parent && parent != ui.stage) {
                if (!parent.visible) { state.active = false; return; }
                parent = parent.parent;
            }
            if (getTimer() >= state.until) {
                state.active = false;
                return;
            }
            if (ui.gameTips.visible) {
                ui.gameTips.dispatchEvent(new MouseEvent(MouseEvent.CLICK, true));
                return;
            }
            if (locked || paused || state.awaiting >= 0 || state.remaining <= 0) return;
            var progress:MovieClip = ui.progress;
            if (!progress.perfect.getBounds(progress).contains(progress.thumb.x, progress.thumb.y)) return;
            state.awaiting = state.remaining;
            state.button.visible = false;
            state.until = getTimer() + 15000;
            ui.holemousecontent.dispatchEvent(new MouseEvent(MouseEvent.CLICK, true));
        }

        public static function finish(ui:MovieClip):void {
            var state:Object = panels[ui];
            if (state) state.active = false;
        }

        public static function unbind(ui:MovieClip):void {
            var state:Object = panels[ui];
            if (!state) return;
            if (state.button.parent) state.button.parent.removeChild(state.button);
            delete panels[ui];
        }
    }
}
