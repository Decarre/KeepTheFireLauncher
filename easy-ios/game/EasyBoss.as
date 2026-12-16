package {
    import flash.display.*;
    import flash.events.MouseEvent;
    import flash.utils.getQualifiedClassName;
    import flash.geom.Point;
    import flash.text.TextField;

    // Mobile port of scripts/activity/EasyBoss.hx and activity-battle.js.
    public final class EasyBoss {
        private var lookup:Function;
        private var pending:InteractiveObject;
        public function EasyBoss(resolve:Function) { lookup=resolve; }
        private function instance(name:String):Object {
            var type:Class=lookup(name);
            return new type();
        }
        public function run(args:Array):* {
            var kind:String=args[0], action:String=args[1];
            if (kind!="beast" && kind!="fox") return "invalid";
            var beast:Boolean=kind=="beast";
            var app:Object=lookup("base.ApplicationData")["singleton"];
            var player:Object=app.selfInfo;
            var id:int=app.globelInfo.sceneId, dest:int=app.globelInfo.sceneToId;
            if (!player || id<=0 || (dest && dest!=id)) return "moving";
            var name:String=lookup("world.SceneConfig")["getSceneInfo"](id).name;
            var inside:Boolean=beast ? name.indexOf("抓捕")>=0 && /万蛇|蛞蝓|蛤蟆|巨蛇|通灵兽/.test(name) : name=="九尾入侵";
            if (!beast) {
                var phase:int=lookup("worldBoss.model.WBModel")["getInstance"]().state;
                if (phase!=1 && phase!=2) {
                    if (action=="query") instance("worldBoss.command.GetWorldBossStatusCommand").call();
                    return "closed";
                }
            }
            if (inside) {
                if (action=="state") return "inside:"+id;
                if (id!==args[2]) return "changed";
                var battle:Object=app.getModel(lookup("def.ModelDef")["BATTLE"]);
                if (battle.isFighting && lookup("com.tencent.morefun.naruto.plugin.battle.data.BattleData")["singleton"].isReplay) return "replay";
                var state:Object={scene:id,battling:player.isBattling,fighting:battle.isFighting,type:battle.type};
                if (action=="read") return state;
                var stage:Stage=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")["singleton"].stage;
                if (!stage || state.fighting !== state.battling) return "unknown";
                var found:Object=controls(stage,beast,state.fighting);
                if (action=="frame") {
                    pending=found.button;
                    return found.view;
                }
                if (action!="press" || found.view!==args[3] || !pending || pending!==found.button ||
                    (state.fighting && state.type!==args[4])) return "changed";
                var target:InteractiveObject=pending;
                pending=null;
                target.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true,false));
                return "pressed";
            }
            if (action!="state" && action!="enter") return "changed";
            if (player.isBattling || player.isInDungeon || player.isEscort || app.isFightLock) return "busy";
            if (beast && !("guildBeastOpenFlag" in app)) return "unknown";
            if (beast && !app.guildBeastOpenFlag) return "closed";
            var entry:Class=lookup(beast ? "guildBeast.command.RequestEnterGuildBeastDungeonCommand" : "worldBoss.command.GoIntoWorldBossMapCommand");
            if (action=="state") return "open";
            if (!player.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") || !player.state.getFlagByName("ACTION_CAN_TRANSPORT")) return "busy";
            var cmd:Object=new entry();
            cmd.call();
            return "sent";
        }
        // Match the game's own display objects. No bitmap, guessed position or generic OK.
        private function usable(node:InteractiveObject,stage:Stage):Boolean {
            if (!node || node.stage!==stage || !node.mouseEnabled || !node.hasEventListener(MouseEvent.CLICK)) return false;
            var obj:Object=node;
            if (("disable" in obj && obj.disable===true) || ("enabled" in obj && obj.enabled===false)) return false;
            for (var parent:DisplayObject=node; parent && parent!==stage; parent=parent.parent)
                if (!parent.visible || parent.alpha<=0) return false;
            // A dialog covering this control must block it, even if its listener is still attached.
            var bounds:Object=node.getBounds(stage);
            var point:Point=new Point(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
            var hits:Array=stage.getObjectsUnderPoint(point);
            for (var i:int=hits.length-1;i>=0;i--) {
                var item:DisplayObject=hits[i];
                if (item===node || (node is DisplayObjectContainer && DisplayObjectContainer(node).contains(item))) return true;
                if (item is InteractiveObject && InteractiveObject(item).mouseEnabled) return false;
            }
            return false;
        }
        private function controls(stage:Stage,beast:Boolean,fighting:Boolean):Object {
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
                    if (!panel || !panel.txt || String(panel.txt.text).indexOf("确定撤退")<0) return unknown;
                    if (panel.visible) {
                        button=panel.yes as InteractiveObject;
                        if (usable(button,stage)) buttons.push({view:"confirm",button:button});
                    } else {
                        for (var j:int=0;j<box.numChildren;j++) {
                            button=box.getChildAt(j) as InteractiveObject;
                            if (button && getQualifiedClassName(button)=="com.tencent.morefun.naruto.plugin.ui.base::BaseButton" &&
                                button is DisplayObjectContainer && ui.exitBtn && DisplayObjectContainer(button).contains(ui.exitBtn) &&
                                usable(button,stage)) buttons.push({view:"fight",button:button});
                        }
                    }
                } else if (beast && !fighting) {
                    var cls:String=getQualifiedClassName(box);
                    if (cls=="com.tencent.morefun.naruto.plugin.guildBest.view::RewardPanelUI") {
                        button=ui.okBtn as InteractiveObject;
                        if (!usable(button,stage)) return unknown;
                        rewards.push({view:"reward",button:button});
                    } else if (cls=="com.tencent.morefun.naruto.plugin.guildBeast.view::SceneBeastInfoUI") {
                        var label:TextField=ui.timeUI.remainderAttackNumTxt as TextField;
                        if (!label) return unknown;
                        var match:Array=label.text.replace(/\s/g,"").match(/^剩余攻击次数[:：]([012])\/2$/);
                        if (!match) return unknown;
                        button=ui.bossUI.head as InteractiveObject;
                        if (match[1]=="0" || usable(button,stage)) buttons.push({view:"map"+match[1],button:button});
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
