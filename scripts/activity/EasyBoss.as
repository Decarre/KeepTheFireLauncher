package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.display.InteractiveObject;
    import flash.display.MovieClip;
    import flash.display.Stage;
    import flash.external.ExternalInterface;
    import flash.utils.getDefinitionByName;
    import flash.events.MouseEvent;
    import flash.utils.getQualifiedClassName;
    import flash.text.TextField;

    public final class EasyBoss {
        private static var pending:InteractiveObject;
        private static function lookup(name:String):Class { return getDefinitionByName(name) as Class; }
        public static function install():void {
            try { ExternalInterface.addCallback("easyBossActivity", invoke); } catch (ignored:Error) {}
        }
        private static function invoke(kind:String,action:String,scene:int=0,view:String="",type:int=0):String {
            if (action=="control") pending=null;
            try { return run([kind,action,scene,view,type]); }
            catch (ignored:Error) { pending=null; }
            return "unknown";
        }
        private static function instance(name:String):Object {
            var type:Class=lookup(name);
            return new type();
        }
        private static function run(args:Array):String {
            var kind:String=args[0], action:String=args[1];
            if (kind!="beast" && kind!="fox") return "invalid";
            var beast:Boolean=kind=="beast";
            var app:Object=lookup("base.ApplicationData")["singleton"];
            var player:Object=app.selfInfo;
            var id:int=app.globelInfo.sceneId, dest:int=app.globelInfo.sceneToId;
            if (!player || id<=0 || (dest && dest!=id)) return "moving";
            var name:String=lookup("world.SceneConfig")["getSceneInfo"](id).name;
            var inside:Boolean=beast ? name.indexOf("抓捕")>=0 && /万蛇|蛞蝓|蛤蟆|巨蛇|通灵兽/.test(name) : (id==1602001 || name=="九尾入侵");
            if (!beast) {
                var phase:int=lookup("worldBoss.model.WBModel")["getInstance"]().state;
                // The native entry command initializes PREHEAT and checks the server.
                // A standalone status query fails locally while the model is still at zero.
                if (phase==3) return "closed";
                if (phase<0 || phase>2) return "unknown";
                if (inside && phase==0) return "loading";
                if (!inside && app.getModel(lookup("def.ModelDef")["BATTLE"]).isFighting) return "busy";
            }
            if (inside) {
                if (action=="state") return "inside:"+id;
                if (id!==args[2]) return "changed";
                var battle:Object=app.getModel(lookup("def.ModelDef")["BATTLE"]);
                if (battle.isFighting) {
                    var live:Object=lookup("com.tencent.morefun.naruto.plugin.battle.data.BattleData")["singleton"];
                    if (live.isReplay || ("isWatch" in live && live.isWatch)) return "replay";
                }
                var state:Object={scene:id,battling:player.isBattling,fighting:battle.isFighting,type:battle.type};
                // Read one consistent snapshot from the same movie that owns the controls.
                if (action=="snapshot") {
                    if (state.fighting && state.type<=0) return "loading";
                    return "live:"+id+":"+(state.battling?1:0)+":"+(state.fighting?1:0)+":"+(state.fighting?int(state.type):0);
                }
                if (action=="auto" || action=="autoStatus") {
                    if (!state.fighting || !state.battling || args[4]<=0 || state.type!==args[4]) return "changed";
                    var bd:Class=lookup("com.tencent.morefun.naruto.plugin.battle.data.BattleData");
                    if (bd["singleton"].fightState!=bd["FIGHT_STATE_FIGHTING"]) return "loading";
                    var types:Class=lookup("com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup");
                    if (!types["isEnableAutoType"](state.type)) return "unsupported";
                    if (types["getAutoStatus"](state.type)) return "enabled";
                    if (action=="autoStatus") return "disabled";
                    instance("com.tencent.morefun.naruto.plugin.battle.command.RequestAutoFightCommand").call();
                    return "requested";
                }
                if (action!="control" && action!="press") return "unknown";
                var stage:Stage=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")["singleton"].stage;
                if (!stage || state.fighting !== state.battling) return "unknown";
                var found:Object=controls(stage,beast,state.fighting);
                if (action=="control") {
                    pending=found.button;
                    return found.view;
                }
                var target:InteractiveObject=pending;
                pending=null;
                if (action!="press" || found.view=="map0" || found.view!==args[3] || !target || target!==found.button ||
                    (state.fighting && state.type!==args[4])) return "changed";
                target.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true,false));
                return "pressed";
            }
            if (action!="state" && action!="enter") return "changed";
            if (player.isBattling || player.isInDungeon || player.isEscort || app.isFightLock) return "busy";
            if (beast && !("guildBeastOpenFlag" in app)) return "unknown";
            if (beast && !app.guildBeastOpenFlag) return "closed";
            var entry:Class=lookup(beast ? "guildBeast.command.RequestEnterGuildBeastDungeonCommand" : "worldBoss.command.GoIntoWorldBossMapCommand");
            if (action=="state") return !beast && phase==0 ? "uninitialized" : "open";
            if (!player.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") || !player.state.getFlagByName("ACTION_CAN_TRANSPORT")) return "busy";
            var cmd:Object=new entry();
            cmd.call();
            return "sent";
        }
        // Match the game's own display objects. No bitmap, guessed position or generic OK.
        private static function ready(node:InteractiveObject,stage:Stage):Boolean {
            if (!node || node.stage!==stage || !node.mouseEnabled || !node.hasEventListener(MouseEvent.CLICK)) return false;
            var obj:Object=node;
            if (("disable" in obj && obj.disable===true) || ("enabled" in obj && obj.enabled===false)) return false;
            for (var parent:DisplayObject=node; parent && parent!==stage; parent=parent.parent)
                if (!parent.visible || parent.alpha<=0) return false;
            return true;
        }
        // Resolve native targets by ownership and identity, independently of pixel hits.
        private static function portraitReady(ui:DisplayObjectContainer,node:InteractiveObject,stage:Stage):Boolean {
            return ready(node,stage) && ui.contains(node) && node!==ui;
        }
        private static function controls(stage:Stage,beast:Boolean,fighting:Boolean):Object {
            const unknown:Object={view:"unknown",button:null};
            var stack:Array=[stage], buttons:Array=[], rewards:Array=[];
            var visited:int=0;
            while (stack.length && ++visited<=18000) {
                var node:DisplayObject=stack.pop();
                if (node!==stage && (!node.visible || node.alpha<=0)) continue;
                var box:DisplayObjectContainer=node as DisplayObjectContainer;
                if (!box) continue;
                var ui:Object=box;
                var button:InteractiveObject;
                if (fighting && box is MovieClip && "exitAskPanel" in ui && "exitBtn" in ui && "watchExitBtn" in ui) {
                    var panel:Object=ui.exitAskPanel;
                    if (!panel || !panel.txt || (ui.watchExitBtn && ui.watchExitBtn.visible)) return unknown;
                    var prompt:String=String(panel.txt.text).replace(/\s/g,"");
                    if (prompt.indexOf("确定撤退")<0 || prompt.indexOf("观战")>=0) return unknown;
                    if (panel.visible) {
                        button=panel.yes as InteractiveObject;
                        if (ready(button,stage) && panel is DisplayObjectContainer && DisplayObjectContainer(panel).contains(button)) buttons.push({view:"confirm",button:button});
                    } else {
                        for (var j:int=0;j<box.numChildren;j++) {
                            button=box.getChildAt(j) as InteractiveObject;
                            if (button && getQualifiedClassName(button)=="com.tencent.morefun.naruto.plugin.ui.base::BaseButton" &&
                                button is DisplayObjectContainer && ui.exitBtn && DisplayObjectContainer(button).contains(ui.exitBtn) &&
                                ready(button,stage)) buttons.push({view:"fight",button:button});
                        }
                    }
                } else if (beast && !fighting) {
                    var cls:String=getQualifiedClassName(box);
                    if (cls=="com.tencent.morefun.naruto.plugin.guildBest.view::RewardPanelUI") {
                        button=ui.okBtn as InteractiveObject;
                        if (!ready(button,stage) || !box.contains(button)) return unknown;
                        rewards.push({view:"reward",button:button});
                    } else if (cls=="com.tencent.morefun.naruto.plugin.guildBeast.view::SceneBeastInfoUI" ||
                        (box.parent && getQualifiedClassName(box.parent)=="com.tencent.morefun.naruto.plugin.guildBeast.view.scene::GuildBeastSceneBeastInfo" &&
                         "timeUI" in ui && "bossUI" in ui)) {
                        var timer:Object=("timeUI" in ui) ? ui.timeUI : null;
                        var boss:Object=("bossUI" in ui) ? ui.bossUI : null;
                        var label:TextField=(timer && "remainderAttackNumTxt" in timer) ? timer.remainderAttackNumTxt as TextField : null;
                        var value:String=label ? label.text.replace(/[\s\u00a0\u200b-\u200f\u3000\ufeff]/g,"") : "";
                        // Only accept a fraction on the game's dedicated remaining-attempts field.
                        var match:Array=value.match(/^(?:剩余攻击次数[:：]?)?([012])[\/／]2$/);
                        button=(boss && "head" in boss) ? boss.head as InteractiveObject : null;
                        var status:String="countMissing";
                        if (match) status=(match[1]=="0" || portraitReady(box,button,stage)) ? "map"+match[1] : "headBlocked"+match[1];
                        buttons.push({view:status,button:status.indexOf("map")==0 ? button : null});
                    }
                }
                for (var i:int=0;i<box.numChildren;i++) {
                    var child:DisplayObject=box.getChildAt(i);
                    if (child is DisplayObjectContainer) stack.push(child);
                }
            }
            if (stack.length || rewards.length>1) return unknown;
            if (rewards.length) return rewards[0];
            return buttons.length==1 ? buttons[0] : unknown;
        }
    }
}

EasyBoss.install();
