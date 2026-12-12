package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.display.GradientType;
    import flash.display.Sprite;
    import flash.events.MouseEvent;
    import flash.external.ExternalInterface;
    import flash.geom.Matrix;
    import flash.geom.Point;
    import flash.geom.Rectangle;
    import flash.utils.Dictionary;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;

    public class EasyNinjaPins {
        private static const STAR:String = "keepTheFireNinjaPin";
        private static const BADGE_SIZE:int = 19;
        // SimpleNinjaRender's card body excludes the decorative glow and progress bar.
        private static const CARD_WIDTH:int = 167;
        private static const CARD_HEIGHT:int = 79;
        private static const CARD_INSET:int = 3;
        private static const rowsToPins:Dictionary = new Dictionary(true);
        private static const buttons:Dictionary = new Dictionary(true);
        private static const cardActions:Dictionary = new Dictionary(true);
        private static const trainingRefresh:Dictionary = new Dictionary(true);

        public static function install():void {}

        private static function currentFormation(model:Object):int {
            var data:Object = model ? model.model : null;
            if (!data) {
                var app:Class = getDefinitionByName("base.ApplicationData") as Class;
                var models:Class = getDefinitionByName("def.ModelDef") as Class;
                data = app["singleton"].getModel(models["NINJA_SELF"]);
            }
            if (!data) {
                var ninjaModel:Class = getDefinitionByName("ninja.model.NinjaModel") as Class;
                data = ninjaModel["instance"].model;
            }
            var type:Class = getDefinitionByName("serverProto.formation.FormationType") as Class;
            return int(data.getFormation(type["DEFAULT_FORMATION"]).formationIndex);
        }

        public static function order(rows:Array, model:Object, refresh:Function):Array {
            return orderForFormation(rows, model, refresh, false);
        }

        public static function orderTraining(rows:Array, list:Object, refresh:Function):Array {
            trainingRefresh[list] = refresh;
            return orderForFormation(rows, null, refresh, true);
        }

        public static function showTraining(list:Object):void {
            var refresh:Function = list ? trainingRefresh[list] as Function : null;
            try {
                if (refresh) refresh();
            } catch (error:Error) {}
        }

        public static function disposeTraining(list:Object):void {
            delete trainingRefresh[list];
        }

        private static function orderForFormation(rows:Array, model:Object, refresh:Function, training:Boolean):Array {
            try {
                var formation:int = currentFormation(model);
                var pins:Array = ExternalInterface.call("easyReadNinjaPins", formation) as Array;
                if (pins) return orderRows(rows, formation, pins, refresh, training);
            } catch (error:Error) {}
            // A reused renderer must not retain a previous formation's button state.
            for each (var row:Object in rows) {
                if (row) delete rowsToPins[row];
            }
            return rows;
        }

        internal static function orderRows(rows:Array, formation:int, pins:Array, refresh:Function, training:Boolean):Array {
            var rank:Object = {};
            var buckets:Array = [];
            for (var i:int = 0; i < pins.length; i++) {
                rank[String(pins[i])] = i;
                buckets.push([]);
            }
            var normal:Array = [];
            for each (var row:Object in rows) {
                if (!row || !row.ninjaInfo || (row.hasOwnProperty("recurited") && !row.recurited)) {
                    if (row) delete rowsToPins[row];
                    normal.push(row);
                    continue;
                }
                var id:uint = uint(row.ninjaInfo.id);
                var key:String = String(id);
                var pinned:Boolean = rank.hasOwnProperty(key);
                rowsToPins[row] = { formation:formation, id:id, pinned:pinned, refresh:refresh, training:training };
                if (pinned) buckets[rank[key]].push(row);
                else normal.push(row);
            }
            var ordered:Array = [];
            for each (var bucket:Array in buckets) ordered = ordered.concat(bucket);
            return ordered.concat(normal);
        }

        public static function paint(renderer:Sprite, row:Object, skin:DisplayObject):void {
            showButton(renderer, row ? rowsToPins[row] : null, skin);
        }

        public static function paintCarried(renderer:Sprite, row:Object, skin:DisplayObject):void {
            var state:Object;
            try {
                var ninja:Object = row ? row.ninja : null;
                if (ninja) {
                    var formation:int = currentFormation(null);
                    var pins:Array = ExternalInterface.call("easyReadNinjaPins", formation) as Array;
                    var id:uint = uint(ninja.id);
                    if (pins && id) state = {formation:formation, id:id, pinned:pins.indexOf(id) >= 0};
                }
            } catch (error:Error) {}
            showButton(renderer, state, skin);
        }

        private static function showButton(renderer:Sprite, state:Object, skin:DisplayObject):void {
            var button:Sprite = renderer.getChildByName(STAR) as Sprite;
            var background:DisplayObject = skin ? Object(skin).bg as DisplayObject : null;
            if (!state || !state.id || !background) {
                if (button) {
                    delete buttons[button];
                    renderer.removeChild(button);
                }
                return;
            }
            if (!button) {
                button = new Sprite();
                button.name = STAR;
                button.buttonMode = true;
                button.mouseChildren = false;
                button.graphics.lineStyle(1, 0x9B7038);
                button.graphics.beginFill(0x2D1B10, 0.95);
                button.graphics.moveTo(2.5, 0.5);
                button.graphics.lineTo(BADGE_SIZE - 2.5, 0.5);
                button.graphics.lineTo(BADGE_SIZE - 0.5, 2.5);
                button.graphics.lineTo(BADGE_SIZE - 0.5, BADGE_SIZE - 2.5);
                button.graphics.lineTo(BADGE_SIZE - 2.5, BADGE_SIZE - 0.5);
                button.graphics.lineTo(2.5, BADGE_SIZE - 0.5);
                button.graphics.lineTo(0.5, BADGE_SIZE - 2.5);
                button.graphics.lineTo(0.5, 2.5);
                button.graphics.lineTo(2.5, 0.5);
                button.graphics.endFill();
                button.addChild(new Sprite());
                button.addEventListener(MouseEvent.MOUSE_DOWN, consume);
                button.addEventListener(MouseEvent.DOUBLE_CLICK, consume);
                button.addEventListener(MouseEvent.CLICK, onButtonClick);
                renderer.addChild(button);
            }
            placeOnCard(renderer, button, skin, background);
            buttons[button] = state;
            renderer.setChildIndex(button, renderer.numChildren - 1);
            drawStar(button, state.pinned);
        }

        private static function placeOnCard(renderer:Sprite, button:Sprite, skin:DisplayObject, background:DisplayObject):void {
            var corner:Point = renderer.globalToLocal(skin.localToGlobal(new Point()));
            var opposite:Point = renderer.globalToLocal(skin.localToGlobal(new Point(CARD_WIDTH, CARD_HEIGHT)));
            var card:Rectangle = new Rectangle(corner.x, corner.y, opposite.x - corner.x, opposite.y - corner.y);
            var rect:Rectangle = background.getBounds(renderer).intersection(card);
            var right:Number = Math.floor(rect.right - CARD_INSET);
            var bottom:Number = Math.floor(rect.bottom - CARD_INSET);
            var action:DisplayObject;
            var container:DisplayObjectContainer = skin.parent;
            if (container) {
                for (var i:int = 0; i < container.numChildren; i++) {
                    var child:DisplayObject = container.getChildAt(i);
                    var kind:String = getQualifiedClassName(child);
                    if (kind.substr(-12) == "ButtonLittle" && Object(child).label == "忍者退换") action = child;
                }
            }
            var fits:Boolean = right - rect.left - CARD_INSET >= BADGE_SIZE &&
                bottom - rect.top - CARD_INSET >= BADGE_SIZE;
            button.visible = fits && (!action || !action.visible);
            button.x = right - BADGE_SIZE;
            button.y = bottom - BADGE_SIZE;
            if (action) {
                cardActions[container] = {button:button, action:action, fits:fits};
                container.addEventListener(MouseEvent.ROLL_OVER, syncCardAction, false, -10, true);
                container.addEventListener(MouseEvent.ROLL_OUT, syncCardAction, false, -10, true);
            }
        }

        private static function syncCardAction(event:MouseEvent):void {
            var state:Object = cardActions[event.currentTarget];
            if (state && state.button.parent) state.button.visible = state.fits && !state.action.visible;
        }

        private static function drawStar(button:Sprite, pinned:Boolean):void {
            var glyph:Sprite = button.getChildAt(0) as Sprite;
            var name:String = pinned ? "★" : "☆";
            if (glyph.name === name) return;
            glyph.name = name;
            glyph.graphics.clear();
            glyph.graphics.lineStyle(0.9, pinned ? 0xFFE9A0 : 0xD1AA6A);
            if (pinned) {
                var gradient:Matrix = new Matrix();
                gradient.createGradientBox(BADGE_SIZE, BADGE_SIZE, Math.PI / 2);
                glyph.graphics.beginGradientFill(GradientType.LINEAR, [0xFFF4B5, 0xE9A63F, 0xAF651D],
                    [1, 1, 1], [18, 151, 255], gradient);
            }
            var center:Number = BADGE_SIZE / 2;
            glyph.graphics.moveTo(center, center - 7.4);
            for (var point:int = 1; point <= 10; point++) {
                var angle:Number = point * Math.PI / 5 - Math.PI / 2;
                var radius:Number = point % 2 ? 3.2 : 7.4;
                glyph.graphics.lineTo(center + Math.cos(angle) * radius, center + Math.sin(angle) * radius);
            }
            if (pinned) glyph.graphics.endFill();
        }

        private static function consume(event:MouseEvent):void {
            event.stopImmediatePropagation();
        }

        private static function onButtonClick(event:MouseEvent):void {
            consume(event);
            toggle(event.currentTarget as Sprite);
        }

        private static function toggle(button:Sprite):void {
            var state:Object = buttons[button];
            if (!state) return;
            try {
                if (state.training && currentFormation(null) !== state.formation) {
                    state.refresh();
                    return;
                }
                var pinned:Boolean = !state.pinned;
                if (ExternalInterface.call("easySetNinjaPin", state.formation, state.id, pinned) !== true) return;
                for (var key:Object in buttons) {
                    var view:Object = buttons[key];
                    if (view.formation === state.formation && view.id === state.id) {
                        view.pinned = pinned;
                        drawStar(key as Sprite, pinned);
                    }
                }
                if (state.refresh) state.refresh();
            } catch (error:Error) {}
        }
    }
}
