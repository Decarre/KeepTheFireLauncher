package easy.runtime {
    import flash.net.SharedObject;
    import flash.filesystem.File;
    import flash.filesystem.FileStream;
    import flash.filesystem.FileMode;
    import flash.utils.ByteArray;
    import flash.utils.setInterval;
    import flash.utils.clearInterval;

    public final class Purchases {
        private static var saved:SharedObject;
        private static var enabled:Boolean;
        private static var timer:uint;
        private static var store:Class;
        private static var login:Number;
        private static var status:String;
        private static var loader:Object;
        private static var owner:Object;
        private static var role:String;

        internal static function begin(entry:Object):void {
            clear();
            if (entry.fixture === true) return;
            role = entry.qq + ":" + entry.zone;
            try { saved = SharedObject.getLocal("easy_shop_" + entry.qq + "_" + entry.zone); }
            catch (e:Error) { return; }
            enabled = saved.data.module === true;
            status = enabled ? "请在黑市中勾选自动购买" : "未启用";
            if (enabled && saved.data.auto === true) {
                status = "等待登录后检查商人";
                timer = setInterval(restore,1000);
            }
        }

        private static function cancel():void {
            if (timer) clearInterval(timer);
            timer = 0;
            if (loader) {
                try { loader.dispose(); } catch (ignored:Error) {}
                loader = null;
            }
        }

        internal static function clear():void {
            cancel();
            try { if (store) store["potionsEnabled"] = false; } catch (ignored:Error) {}
            store = null; owner = null; login = 0; saved = null; role = ""; enabled = false;
        }

        private static function save(key:String,value:*):void {
            if (!saved) throw new Error("角色存储不可用");
            const previous:* = saved.data[key];
            saved.data[key] = value;
            try { if (saved.flush() == "flushed") return; } catch (ignored:Error) {}
            saved.data[key] = previous;
            throw new Error("保存失败，请检查设备存储");
        }

        public static function matches(key:String):Boolean {
            return saved && role === key;
        }

        public static function settings(key:String, action:String, value:*):Object {
            if (!saved || role !== key) throw new Error("角色已变化或存储不可用");
            if (action == "module") {
                save("module",value === true);
                if (value !== true) {
                    cancel();
                    if (store) store["potionsEnabled"] = false;
                    save("auto",false);
                    status = "请刷新移除黑市开关";
                } else if (!enabled) status = "请刷新，再打开黑市勾选自动购买";
            } else if (action == "plan") {
                if (!(value is String) || value.length > 2048) throw new Error("计划无效");
                JSON.parse(value);
                save("plan",value);
            }
            return {status:"ok",module:saved.data.module === true,auto:saved.data.auto === true,
                detail:status,plan:saved.data.plan || "{}",history:saved.data.history || []};
        }

        private static function sameQQ(value:*):Boolean {
            return saved && String(value).replace(/^o?0*/i,"") == role.split(":")[0];
        }

        internal static function preference(value:Boolean,qq:*):void {
            if (!sameQQ(qq) || !enabled) return;
            cancel();
            try {
                findStore();
                if (!store || saved.data.module !== true) throw new Error("请先刷新游戏");
                save("auto",value);
                status = value ? "已开启，按自然刷新检查" : "已停止";
            } catch (e:Error) {
                if (store) store["potionsEnabled"] = false;
                status = "保存失败，请刷新游戏后重试";
                DesktopFeatures.notice(status);
            }
        }

        internal static function receipt(data:Object):void {
            if (!data || !sameQQ(data.qq) || !enabled ||
                ["black-market","traveling-merchant"].indexOf(data.store)<0 ||
                [10200008,10200009,10200010].indexOf(int(data.itemId))<0 ||
                !(data.count>0 && data.coupons>0)) return;
            const list:Array = saved.data.history is Array ? saved.data.history.concat() : [];
            list.unshift({at:new Date().time,store:data.store,id:int(data.itemId),count:int(data.count),price:int(data.coupons)});
            try { save("history",list.slice(0,50)); }
            catch (e:Error) { DesktopFeatures.notice("购买已成功，记录保存失败"); }
        }

        private static function cls(name:String):Class { return Session.currentGameClass(name); }
        private static function findStore(load:Boolean=false):void {
            const manager:Object = cls("com.tencent.morefun.framework.apf.core.facade.Facade")["getInstance"]().getPluginManager();
            const name:String = cls("def.PluginDef")["RANKING_STORE"];
            const info:Object = manager.getPluginInfo(name);
            if (manager.hasPlugin(name)) {
                store = info.domain.getDefinition("com.tencent.morefun.naruto.plugin.rankingstore.exec.RankingStoreNetExec") as Class;
            } else if (load && !loader && info) {
                const factory:Class = cls("com.tencent.morefun.framework.apf.managers.plugin.NarutoAssetsLoader");
                const plugins:Object = manager.getTotalPluginInfo().slice(0,0);
                plugins.push(info);
                loader = new factory();
                loader.pushPlugins(plugins);
                loader.start(cls("com.tencent.morefun.framework.net.LoadManager")["getManager"](
                    cls("com.tencent.morefun.framework.net.def.LoaderDef")["PLUGIN"]));
            }
        }

        private static function restore():void {
            if (!saved || !enabled || saved.data.auto !== true || !saved.data.module) { cancel(); return; }
            if (login && new Date().time-login > 60000) {
                cancel(); status = "商人组件未就绪，请打开黑市核对"; DesktopFeatures.notice(status); return;
            }
            try {
                const app:Object = cls("base.ApplicationData")["singleton"];
                if (!app.selfInfo || !sameQQ(app.selfuin) || !Session.hasZoneSocket()) return;
                if (!owner) { owner = app.selfInfo; login = new Date().time; }
                if (owner !== app.selfInfo) { cancel(); return; }
                if (new Date().time-login < 3000) return;
                findStore(true);
                if (!store) return;
                if (!("enableRememberedPotions" in store)) {
                    status = "商人组件版本不匹配，未买药"; cancel(); DesktopFeatures.notice(status); return;
                }
                if (store["enableRememberedPotions"](owner) && store["potionsEnabled"]) {
                    status = "已开启，按自然刷新检查"; cancel();
                }
            } catch (ignored:Error) {}
        }

        internal static function component(body:ByteArray):Object {
            if (!enabled || !saved.data.module || body.length<900000 || body.length>1100000 ||
                DesktopFeatures.digest(body)!=="5585c56a3b58d604aa4c636c8c715f3eb6548834de5bbf3931ea8d38cd623814") return null;
            const stream:FileStream = new FileStream();
            const bytes:ByteArray = new ByteArray();
            stream.open(File.applicationDirectory.resolvePath("features/merchant.bin"),FileMode.READ);
            try { stream.readBytes(bytes); } finally { stream.close(); }
            if (DesktopFeatures.digest(bytes)!=="b999f96a3d5ee7ba014032a3f2771155667514c45d37a032794da986132e3918") return null;
            return {key:"商人体力药水",pieces:[bytes]};
        }
    }
}
