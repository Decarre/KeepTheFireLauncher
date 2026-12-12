package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.display.MovieClip;
    import flash.display.Sprite;
    import flash.display.Stage;
    import flash.events.Event;
    import flash.events.MouseEvent;
    import flash.geom.Point;
    import flash.geom.Rectangle;
    import flash.text.TextField;
    import flash.text.TextFieldAutoSize;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;

    public class EasySkillTooltipScroll {
        private static const MARGIN:int = 8;
        private static var layer:DisplayObjectContainer;
        private static var tooltip:DisplayObjectContainer;
        private static var stage:Stage;
        private static var panel:MovieClip;
        private static var background:DisplayObject;
        private static var main:DisplayObject;
        private static var text:TextField;
        private static var original:Object;
        private static var viewport:Sprite;
        private static var scrollLimit:Number;
        private static var scrollOffset:Number = 0;

        public static function install():void {}

        public static function setEnabled(value:Boolean):Boolean {
            if (!value) {
                if (layer) layer.removeEventListener(Event.ADDED, onAdded, true);
                detach();
                layer = null;
                return true;
            }
            if (layer) return true;
            var manager:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager") as Class;
            layer = manager["singleton"].findLayerByName("tips") as DisplayObjectContainer;
            if (!layer) return false;
            layer.addEventListener(Event.ADDED, onAdded, true);
            for (var i:int = layer.numChildren - 1; i >= 0 && !tooltip; i--) watch(layer.getChildAt(i));
            return true;
        }

        private static function onAdded(event:Event):void {
            var item:DisplayObject = event.target as DisplayObject;
            if (item && item.parent === layer) watch(item);
        }

        private static function watch(item:DisplayObject):void {
            var view:DisplayObjectContainer = findTooltip(item, 3);
            if (!view || view === tooltip) return;
            detach();
            tooltip = view;
            tooltip.addEventListener(Event.REMOVED_FROM_STAGE, onRemoved);
            tooltip.addEventListener(Event.ENTER_FRAME, update);
        }

        private static function findTooltip(item:DisplayObject, depth:int):DisplayObjectContainer {
            var container:DisplayObjectContainer = item as DisplayObjectContainer;
            if (!container) return null;
            var name:String = getQualifiedClassName(item);
            var prefix:String = "com.tencent.morefun.naruto.plugin.exui.tooltip::";
            if (name == prefix + "NinjaItemToolTips" || name == prefix + "NotOwnedNinjaItemToolTip") return container;
            if (depth > 0) for (var i:int = 0; i < container.numChildren; i++) {
                var found:DisplayObjectContainer = findTooltip(container.getChildAt(i), depth - 1);
                if (found) return found;
            }
            return null;
        }

        private static function onRemoved(event:Event):void {
            if (event.target === tooltip) detach();
        }

        private static function detach():void {
            if (tooltip) {
                tooltip.removeEventListener(Event.REMOVED_FROM_STAGE, onRemoved);
                tooltip.removeEventListener(Event.ENTER_FRAME, update);
            }
            if (stage) stage.removeEventListener(MouseEvent.MOUSE_WHEEL, onWheel, true);
            restore();
            tooltip = null;
            stage = null;
            panel = null;
            main = null;
            text = null;
            background = null;
        }

        private static function restore():void {
            if (!original) return;
            if (text.height == original.appliedTextHeight) text.height = original.textHeight;
            text.autoSize = original.autoSize;
            text.mouseWheelEnabled = original.wheel;
            var parent:DisplayObjectContainer = viewport.parent;
            if (parent && text.parent === viewport) parent.addChildAt(text, parent.getChildIndex(viewport));
            if (parent) parent.removeChild(viewport);
            if (background.height == original.appliedBackgroundHeight) background.height = original.backgroundHeight;
            if (panel.y == original.appliedY) panel.y = original.y;
            original = null;
            viewport = null;
            scrollLimit = 0;
            scrollOffset = 0;
        }

        private static function update(event:Event):void {
            if (!tooltip.stage) return;
            if (!stage) {
                stage = tooltip.stage;
                stage.addEventListener(MouseEvent.MOUSE_WHEEL, onWheel, true, 100);
            }
            if (!panel) {
                for (var i:int = 0; i < tooltip.numChildren && !panel; i++) {
                    // The native NinjiaItemTooltipUI skins are Sprite subclasses.
                    var root:DisplayObjectContainer = tooltip.getChildAt(i) as DisplayObjectContainer;
                    if (!root || !("skillKeyDescMC" in root)) continue;
                    var candidate:MovieClip = root["skillKeyDescMC"] as MovieClip;
                    if (!candidate || !("bg" in candidate) || !("desclb" in candidate)) continue;
                    background = candidate["bg"] as DisplayObject;
                    text = candidate["desclb"] as TextField;
                    main = "main" in root && root["main"] && "bg" in root["main"] ?
                        root["main"]["bg"] as DisplayObject : ("bg" in root ? root["bg"] as DisplayObject : null);
                    if (background && text && main) panel = candidate;
                }
            }
            if (!panel || !panel.visible || !tooltip.visible || !text.length) {
                restore();
                return;
            }

            // Native layout can move or re-render the tooltip while the pointer stays on the trigger.
            if (original && (text.height != original.appliedTextHeight || background.height != original.appliedBackgroundHeight ||
                text.htmlText != original.html)) restore();
            var bounds:Rectangle = background.getBounds(stage);
            if (bounds.height <= 0 || background.height <= 0) return;
            var scale:Number = bounds.height / background.height;
            var nativeHeight:Number = original ? original.backgroundHeight : background.height;
            var mainBounds:Rectangle = main.getBounds(stage);
            if (!original && bounds.top >= 0 && bounds.bottom <= stage.stageHeight) return;

            var above:Boolean = original ? original.above : bounds.top < mainBounds.top;
            var available:Number = above ? mainBounds.top - 2 * MARGIN : stage.stageHeight - mainBounds.bottom - 2 * MARGIN;
            var minimum:Number = Math.min(140, stage.stageHeight * 0.45);
            var visibleHeight:Number = Math.min(nativeHeight * scale, Math.max(available, minimum), stage.stageHeight - 2 * MARGIN);
            if (visibleHeight <= 0) { restore(); return; }
            if (!original) {
                original = {textHeight:text.height, backgroundHeight:nativeHeight, autoSize:text.autoSize,
                    wheel:text.mouseWheelEnabled, html:text.htmlText, y:panel.y, above:above};
                // Clip a container instead of applying scrollRect to the Flash text renderer.
                viewport = new Sprite();
                var textParent:DisplayObjectContainer = text.parent;
                textParent.addChildAt(viewport, textParent.getChildIndex(text));
                viewport.addChild(text);
            } else if (panel.y != original.appliedY) original.y = panel.y;

            var textHeight:Number = Math.max(original.textHeight, (text.textHeight + 4) * Math.abs(text.scaleY));
            if (text.autoSize != TextFieldAutoSize.NONE) text.autoSize = TextFieldAutoSize.NONE;
            if (text.mouseWheelEnabled) text.mouseWheelEnabled = false;
            if (text.height != textHeight) text.height = textHeight;
            if (background.height != visibleHeight / scale) background.height = visibleHeight / scale;
            var frame:Rectangle = background.getBounds(viewport.parent);
            var padding:Number = Math.max(4, text.y - frame.top);
            var clipHeight:Number = Math.max(1, Math.floor(frame.bottom - text.y - padding));
            scrollLimit = Math.max(0, text.height - clipHeight);
            scrollOffset = Math.min(scrollOffset, scrollLimit);
            viewport.x = text.x;
            viewport.y = text.y;
            var clip:Rectangle = viewport.scrollRect;
            if (!clip || clip.height != clipHeight || clip.width != text.width || clip.x != text.x || clip.y != text.y + scrollOffset)
                viewport.scrollRect = new Rectangle(text.x, text.y + scrollOffset, text.width, clipHeight);
            var top:Number = original.above ? mainBounds.top - visibleHeight - MARGIN : mainBounds.bottom + MARGIN;
            top = Math.max(MARGIN, Math.min(top, stage.stageHeight - MARGIN - visibleHeight));
            var parent:DisplayObjectContainer = panel.parent;
            var y:Number = parent.globalToLocal(new Point(bounds.x, top)).y -
                parent.globalToLocal(new Point(bounds.x, bounds.top)).y;
            panel.y += y;
            original.appliedY = panel.y;
            original.appliedTextHeight = text.height;
            original.appliedBackgroundHeight = background.height;
        }

        private static function onWheel(event:MouseEvent):void {
            if (!original || !panel.visible || !tooltip.visible || !scrollLimit || !event.delta) return;
            var clip:Rectangle = viewport.scrollRect;
            if (!clip) return;
            scrollOffset = Math.max(0, Math.min(scrollLimit, scrollOffset - event.delta * 14));
            clip.y = text.y + scrollOffset;
            viewport.scrollRect = clip;
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }
}
