package {
    import flash.utils.Dictionary;
    import flash.utils.getDefinitionByName;

    public class EasyBattleEffectCleanup {
        private static const MOTION:String = "com.tencent.morefun.naruto.plugin.motion.";

        public static function install():void {}

        public static function releaseOptimizedEffects(domains:Dictionary):void {
            if (!domains) return;
            try {
                var config:Class;
                for (var path:String in domains) {
                    if (!/(?:^|\/)assets\/battle\/effect\/(?:PenenPBWS_Shenfaliutianwu_texie|Banzhongyanzhizhan_pugong2|YuzhibobanZhongyanzhizhan_(?:Haohuomieshi|Weizhuangxuzuo)(?:_bao|_texie)?)\.swf(?:[?#]|$)/.test(path)) continue;
                    if (!config) config = getDefinitionByName(MOTION + "manager.effect.data.EffectConfig") as Class;
                    // Drop only the domain owned by the battle being torn down.
                    for each (var info:Object in config["getEffectMap"]()) {
                        if (info.res == path && info.domain === domains[path]) info.domain = null;
                    }
                }
            } catch (ignored:Error) {}
        }
    }
}
