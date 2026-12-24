package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.display.Stage;
    import flash.events.Event;
    import flash.geom.Point;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;

    public class EasyMovementInterpolation {
        private static const MAP_VIEW:String = "com.tencent.morefun.naruto.plugin.map.views::MapView";
        private static const CAMERA_FOLLOW:Number = 0.2;
        private static const MAX_STEP:Number = 48;
        private static var stage:Stage;
        private static var model:Object;
        private static var player:DisplayObjectContainer;
        private static var playerParent:DisplayObjectContainer;
        private static var map:DisplayObject;
        private static var layout:Class;
        private static var route:Array;
        private static var waypoint:int;
        private static var lastX:Number;
        private static var lastY:Number;
        private static var lastCenterX:Number;
        private static var lastCenterY:Number;
        private static var stepX:Number;
        private static var stepY:Number;
        private static var followsX:Boolean;
        private static var followsY:Boolean;
        private static var cameraAdjusted:Boolean;
        private static var framesSinceStep:int;
        private static var stepInterval:int;
        private static var canPredict:Boolean;
        private static var shifted:int;
        private static const nodes:Vector.<DisplayObject> = new Vector.<DisplayObject>();
        private static const originalX:Vector.<Number> = new Vector.<Number>();
        private static const originalY:Vector.<Number> = new Vector.<Number>();
        private static const appliedX:Vector.<Number> = new Vector.<Number>();
        private static const appliedY:Vector.<Number> = new Vector.<Number>();

        // This adapter is attached only for the user's 60 FPS preference.
        // The game's own AI can start long after login, without a launcher command.
        private static var ai:Object;
        private static var checkIn:int;
        private static var nativeRate:Boolean;

        // The native formation page creates Flash handles in proportion to frames.
        // Listen only while 60 FPS is selected, without holding a window reference.
        private static const NINJA_WINDOW:String = "com.tencent.morefun.naruto.plugin.ninja.view::NinjaSystemWindow";
        private static var boxEvents:Object;
        private static var ninjaOpen:Boolean;

        private static function watchBoxes(enabled:Boolean):void {
            if (boxEvents) {
                boxEvents.removeEventListener("boxShow", onBox);
                boxEvents.removeEventListener("boxHide", onBox);
                boxEvents = null;
            }
            ninjaOpen = false;
            if (!enabled) return;
            try {
                var manager:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.box.BoxManager") as Class;
                boxEvents = manager["dispathcer"];
                boxEvents.addEventListener("boxShow", onBox);
                boxEvents.addEventListener("boxHide", onBox);
                for each (var box:Object in manager["showingList"]) {
                    if (getQualifiedClassName(box) == NINJA_WINDOW) ninjaOpen = true;
                }
            } catch (ignored:Error) {}
        }

        private static function onBox(event:Object):void {
            if (event.currentTarget !== boxEvents || !event.box || getQualifiedClassName(event.box) != NINJA_WINDOW) return;
            ninjaOpen = event.type == "boxShow";
            onAI(null);
        }

        private static function watchAI(next:Object):void {
            if (ai === next) return;
            if (ai) ai.removeEventListener("update", onAI);
            ai = next;
            if (ai) ai.addEventListener("update", onAI, false, 0, true);
        }

        private static function onAI(event:Event):void {
            if (!stage || !model || (event && event.currentTarget !== ai)) return;
            try {
                var active:Boolean = ninjaOpen || (ai && ai.isTrusteeshipping === true);
                if (!event || active != nativeRate) {
                    var rates:Class = getDefinitionByName("EasyFrameRate") as Class;
                    rates["setPresentation"](stage, active ? 0 : 60);
                    nativeRate = active;
                }
            } catch (ignored:Error) {}
        }

        private static function syncAI():void {
            checkIn = 60;
            try {
                var app:Class = getDefinitionByName("base.ApplicationData") as Class;
                var plugins:Class = getDefinitionByName("def.PluginDef") as Class;
                var next:Object = app["singleton"].getModel(plugins["AI"]);
                if (next && !("isTrusteeshipping" in next)) next = null;
                if (next !== ai) watchAI(next);
                if (nativeRate != (ninjaOpen || Boolean(ai && ai.isTrusteeshipping))) onAI(null);
            } catch (ignored:Error) {}
        }

        public static function install():void {}

        public static function configure(target:Stage, playerModel:Object):void {
            if (stage === target && model === playerModel) {
                if (stage && model) { syncAI(); onAI(null); }
                return;
            }
            watchAI(null);
            watchBoxes(target != null && playerModel != null);
            nativeRate = false;
            if (stage) {
                stage.removeEventListener(Event.ENTER_FRAME, beginFrame);
            }
            bind(null);
            stage = target;
            model = playerModel;
            layout = null;
            if (stage && model) {
                layout = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
                syncAI();
                stage.addEventListener(Event.ENTER_FRAME, beginFrame, false, int.MAX_VALUE);
            }
        }

        private static function beginFrame(event:Event):void {
            if (--checkIn <= 0) syncAI();
            restoreCharacter();
            var actor:DisplayObjectContainer = model["selfPlayer"] as DisplayObjectContainer;
            if (!actor || actor.stage !== stage || stage.frameRate != 60) actor = null;
            if (actor !== player || (actor && actor.parent !== playerParent)) bind(actor);
        }

        private static function bind(actor:DisplayObjectContainer):void {
            stopRoute(null);
            if (map) map.removeEventListener(Event.EXIT_FRAME, renderMap);
            cameraAdjusted = false;
            if (player) {
                player.removeEventListener("moveStart", startRoute);
                player.removeEventListener("moveStop", stopRoute);
                player.removeEventListener("specialMove", stopRoute);
            }
            player = actor;
            playerParent = actor ? actor.parent : null;
            map = playerParent;
            while (map && getQualifiedClassName(map) != MAP_VIEW) map = map.parent;
            if (player && map) {
                map.addEventListener(Event.EXIT_FRAME, renderMap);
                player.addEventListener("moveStart", startRoute);
                player.addEventListener("moveStop", stopRoute);
                player.addEventListener("specialMove", stopRoute);
            }
        }

        private static function startRoute(event:Event):void {
            stopRoute(null);
            route = Object(event).moveToPixcels as Array;
            waypoint = 0;
            lastX = player.x;
            lastY = player.y;
            var center:Point = cameraCenter();
            lastCenterX = center ? center.x : NaN;
            lastCenterY = center ? center.y : NaN;
        }

        private static function stopRoute(event:Event):void {
            restoreCharacter();
            renderCamera(0, 0);
            route = null;
            framesSinceStep = stepInterval = 0;
            stepX = stepY = 0;
            followsX = followsY = false;
            canPredict = false;
        }

        private static function sameDirection(ax:Number, ay:Number, bx:Number, by:Number):Boolean {
            var dot:Number = ax * bx + ay * by;
            return dot > 0 && dot * dot >= 0.98 * (ax * ax + ay * ay) * (bx * bx + by * by);
        }

        private static function awayFromTurn():Boolean {
            var lengthSquared:Number = stepX * stepX + stepY * stepY;
            while (waypoint < route.length) {
                var point:Point = route[waypoint] as Point;
                if (!point) return false;
                var dx:Number = point.x - lastX;
                var dy:Number = point.y - lastY;
                var next:Point = route[waypoint + 1] as Point;
                if (dx * stepX + dy * stepY <= 0 ||
                    (next && sameDirection(stepX, stepY, next.x - point.x, next.y - point.y))) {
                    waypoint++;
                    continue;
                }
                // The native walker can turn before it reaches the exact waypoint.
                return dx * stepX + dy * stepY > 2 * lengthSquared && sameDirection(stepX, stepY, dx, dy);
            }
            return false;
        }

        private static function restoreCharacter():void {
            while (shifted > 0) {
                shifted--;
                var node:DisplayObject = nodes[shifted];
                // A resize or another game event may have written a new transform.
                if (node.x == appliedX[shifted]) node.x = originalX[shifted];
                if (node.y == appliedY[shifted]) node.y = originalY[shifted];
                nodes[shifted] = null;
            }
        }

        private static function shift(node:DisplayObject, offsetX:Number, offsetY:Number):void {
            if (offsetX == 0 && offsetY == 0) return;
            nodes[shifted] = node;
            originalX[shifted] = node.x;
            originalY[shifted] = node.y;
            node.x += offsetX;
            node.y += offsetY;
            appliedX[shifted] = node.x;
            appliedY[shifted] = node.y;
            shifted++;
        }

        private static function renderMap(event:Event):void {
            if (!route) return;
            if (map.stage !== stage || !map.visible || !player.visible || model["selfPlayer"] !== player) {
                stopRoute(null);
                return;
            }
            var dx:Number = player.x - lastX;
            var dy:Number = player.y - lastY;
            framesSinceStep++;
            if (dx || dy) {
                canPredict = framesSinceStep == 2 && stepInterval == 2 &&
                    Math.abs(dx) <= MAX_STEP && Math.abs(dy) <= MAX_STEP &&
                    sameDirection(dx, dy, stepX, stepY);
                stepX = dx;
                stepY = dy;
                stepInterval = framesSinceStep;
                framesSinceStep = 0;
                lastX = player.x;
                lastY = player.y;
                var center:Point = cameraCenter();
                followsX = center && Math.abs(center.x - lastCenterX) <= MAX_STEP && (center.x - lastCenterX) * dx > 0;
                followsY = center && Math.abs(center.y - lastCenterY) <= MAX_STEP && (center.y - lastCenterY) * dy > 0;
                lastCenterX = center ? center.x : NaN;
                lastCenterY = center ? center.y : NaN;
                // A new game position is always presented immediately.
                renderCamera(0, 0);
                return;
            }
            var factor:Number = canPredict && awayFromTurn() ? 0.5 : 0;
            var renderX:Number = lastX + stepX * factor;
            var renderY:Number = lastY + stepY * factor;
            if (factor) {
                for (var i:int = 0; i < player.numChildren; i++)
                    shift(player.getChildAt(i), renderX - lastX, renderY - lastY);
            }
            renderCamera(renderX - lastX, renderY - lastY);
        }

        private static function cameraCenter():Point {
            if (!map) return null;
            var controller:Object = Object(map).cameraControl;
            return controller ? controller.getCenterPosXY() as Point : null;
        }

        private static function origin(center:Number, viewport:int, extent:int):Number {
            return Math.max(0, Math.min(extent - viewport, center - (viewport >> 1)));
        }

        private static function cameraHalfStep(center:Number, logical:Number, offset:Number):Number {
            // The pose is halfway to the next walking position. Apply the matching
            // fraction of the native camera's follow step towards that position.
            var target:Number = logical + 2 * offset;
            var difference:Number = target - center;
            var nextStep:Number = Math.abs(difference) <= 1 ? int(target) - center : int(difference * CAMERA_FOLLOW);
            return nextStep * 0.5;
        }

        private static function renderCamera(offsetX:Number, offsetY:Number):void {
            var predict:Boolean = (offsetX != 0 && followsX) || (offsetY != 0 && followsY);
            if (!cameraAdjusted && !predict) return;
            if (!map || map.scrollRect || !layout) {
                cameraAdjusted = false;
                return;
            }
            var controller:Object = Object(map).mapControl;
            var data:Object = controller ? controller.mapData : null;
            var center:Point = cameraCenter();
            if (!center || !data) return;
            var width:int = layout["stageWidth"];
            var height:int = layout["stageHeight"];
            var mapWidth:int = data.mapPixelWidth;
            var mapHeight:int = data.mapPixelHeight;
            if (width <= 0 || height <= 0 || mapWidth < width || mapHeight < height) return;
            var nativeX:Number = -int(origin(center.x, width, mapWidth));
            var nativeY:Number = -int(origin(center.y, height, mapHeight));
            if (!cameraAdjusted && (map.x != nativeX || map.y != nativeY)) return;
            // Only project a following axis, and only while the native center still
            // corresponds to the same logical step as the player pose.
            var shiftX:Number = offsetX != 0 && followsX && center.x == lastCenterX ? cameraHalfStep(center.x, lastX, offsetX) : 0;
            var shiftY:Number = offsetY != 0 && followsY && center.y == lastCenterY ? cameraHalfStep(center.y, lastY, offsetY) : 0;
            var renderX:Number = shiftX ? -origin(center.x + shiftX, width, mapWidth) : nativeX;
            var renderY:Number = shiftY ? -origin(center.y + shiftY, height, mapHeight) : nativeY;
            if (map.x != renderX) map.x = renderX;
            if (map.y != renderY) map.y = renderY;
            cameraAdjusted = map.x != nativeX || map.y != nativeY;
        }
    }
}
