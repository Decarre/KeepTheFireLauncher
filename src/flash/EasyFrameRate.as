package {
    import flash.display.Stage;

    public class EasyFrameRate {
        private static var logicalRate:Number = 0;
        private static var presentationRate:int;

        public static function install():void {}

        public static function read(stage:Stage):Number {
            return logicalRate > 0 ? logicalRate : stage.frameRate;
        }

        public static function battleFraction(stage:Stage):Number {
            return presentationRate == 60 && stage.frameRate == 60 && logicalRate >= 24 && logicalRate < 60 ? logicalRate / 60 : 0;
        }

        public static function setRate(stage:Stage, rate:int):void {
            logicalRate = rate;
            updateStage(stage);
        }

        public static function setPresentation(stage:Stage, rate:int):void {
            if (!stage) return;
            if (logicalRate <= 0) logicalRate = stage.frameRate;
            presentationRate = rate;
            updateStage(stage);
        }

        private static function updateStage(stage:Stage):void {
            // Preserve the game's deliberate slow-motion rates.
            var target:Number = presentationRate > 0 && logicalRate >= 24 ? presentationRate : logicalRate;
            if (stage.frameRate != target) stage.frameRate = target;
        }
    }
}
