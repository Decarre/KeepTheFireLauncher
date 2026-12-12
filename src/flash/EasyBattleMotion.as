package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.display.Stage;
    import flash.events.Event;
    import flash.utils.Dictionary;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;

    public class EasyBattleMotion {
        private static const BITMAP:String = "com.tencent.morefun.naruto.mmefile.render::MmeAssetBitmap";
        private static const FIELDS:Array = ["x", "y", "scaleX", "scaleY", "rotation", "alpha"];
        private static var settings:Class;
        private static var stage:Stage;
        private static var poses:Dictionary;
        private static var tick:int;
        private static const restoreList:Array = [];

        public static function install():void {}

        public static function register(renderer:DisplayObjectContainer, previousFrame:int):void {
            var target:Stage = renderer.stage;
            if (!target || !fraction(target)) return;
            var source:Object = renderer;
            var data:Object = source.getMmeData();
            var frame:int = source.getCurrFrame();
            if (!data || frame != previousFrame + 1 || frame < 0 || frame >= source.getTotalFrame() || source.getReferPointVisible()) return;
            if (stage !== target) {
                stop();
                stage = target;
                poses = new Dictionary(true);
                stage.addEventListener(Event.ENTER_FRAME, beginFrame, false, int.MAX_VALUE);
                stage.addEventListener(Event.EXIT_FRAME, draw, false, -100);
            }
            poses[renderer] = { data: data, frame: frame, action: source.getCurrActionName(), tick: tick };
        }

        private static function fraction(target:Stage):Number {
            if (!settings) settings = getDefinitionByName("EasyFrameRate") as Class;
            return settings["battleFraction"](target);
        }

        private static function draw(event:Event):void {
            var part:Number = fraction(stage);
            if (!part) {
                stop();
                return;
            }
            var maxSteps:int = Math.ceil(1 / part) - 1;
            var active:Boolean = false;
            for (var renderer:Object in poses) {
                var pose:Object = poses[renderer];
                var elapsed:int = tick - pose.tick;
                if (renderer.stage !== stage || elapsed > maxSteps + 1) {
                    delete poses[renderer];
                    continue;
                }
                active = true;
                if (!elapsed) continue;
                // A late game update can leave one extra display frame. Hold the
                // final subframe so it does not snap back before the new game pose.
                try { drawTween(renderer as DisplayObjectContainer, pose, Math.min(elapsed, maxSteps) * part); }
                catch (error:Error) { delete poses[renderer]; }
            }
            if (!active) stop();
        }

        private static function drawTween(renderer:DisplayObjectContainer, pose:Object, part:Number):void {
            var source:Object = renderer;
            if (source.getCurrFrame() != pose.frame || source.getCurrActionName() != pose.action ||
                source.getMmeData() !== pose.data || source.getReferPointVisible()) return;
            var data:Object;
            for each (var action:Object in pose.data.actionDatas) {
                if (action.name == pose.action) {
                    data = action;
                    break;
                }
            }
            if (!data) return;
            var container:DisplayObjectContainer = renderer;
            if (pose.data.advanced) {
                if (renderer.numChildren != 2) return;
                container = renderer.getChildAt(1) as DisplayObjectContainer;
            }
            if (!container) return;
            var paints:Array = [];
            var child:int = 0;
            for (var i:int = data.layerDatas.length - 1; i >= 0; i--) {
                var frames:Object = data.layerDatas[i].frameDatas;
                for each (var frame:Object in frames) {
                    var element:Object = frame.element;
                    if (frame.index > pose.frame || frame.index + frame.length <= pose.frame ||
                        !element || !("assetId" in element)) continue;
                    if (child >= container.numChildren) return;
                    var bitmap:DisplayObject = container.getChildAt(child++);
                    if (getQualifiedClassName(bitmap) != BITMAP) return;
                    if (frame.useTween && frame.length > 0 && bitmap.visible)
                        paints.push({ bitmap: bitmap, start: frame, frames: frames });
                }
            }
            if (child != container.numChildren) return;
            for each (var paint:Object in paints) shiftTween(paint.bitmap, paint.start, paint.frames, part);
        }

        private static function shiftTween(bitmap:Object, start:Object, frames:Object, part:Number):void {
            var from:Object = start.element;
            for each (var end:Object in frames) {
                if (end.index != start.index + start.length) continue;
                var to:Object = end.element;
                if (!to || !("assetId" in to) || from.assetId != to.assetId || from.extname != to.extname) continue;
                var edits:Array = [];
                for each (var field:String in FIELDS) {
                    var offset:Number = (Number(to[field]) - Number(from[field])) * part / start.length;
                    if (!offset || !isFinite(offset)) continue;
                    var original:Number = bitmap[field];
                    edits.push([field, original, original + offset]);
                }
                if (!edits.length) return;
                restoreList.push({ bitmap: bitmap, edits: edits });
                for each (var edit:Array in edits) {
                    bitmap[edit[0]] = edit[2];
                    edit[2] = bitmap[edit[0]];
                }
                return;
            }
        }

        private static function beginFrame(event:Event):void {
            restore();
            tick++;
        }

        private static function restore():void {
            for each (var item:Object in restoreList) {
                for each (var edit:Array in item.edits) {
                    if (item.bitmap[edit[0]] == edit[2]) item.bitmap[edit[0]] = edit[1];
                }
            }
            restoreList.length = 0;
        }

        private static function stop():void {
            restore();
            if (stage) {
                stage.removeEventListener(Event.ENTER_FRAME, beginFrame);
                stage.removeEventListener(Event.EXIT_FRAME, draw);
            }
            stage = null;
            poses = null;
            tick = 0;
        }
    }
}
