package {
    import flash.external.ExternalInterface;
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.display.Bitmap;
    import flash.display.BitmapData;
    import flash.display.MovieClip;
    import flash.display.Stage;
    import flash.events.Event;
    import flash.events.DataEvent;
    import flash.events.MouseEvent;
    import flash.geom.Point;
    import flash.geom.Rectangle;
    import flash.geom.Matrix;
    import flash.geom.ColorTransform;
    import flash.display.Sprite;
    import flash.text.TextField;
    import flash.text.TextFieldAutoSize;
    import flash.text.TextFormat;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;
    import flash.utils.Dictionary;
    import flash.utils.getTimer;
    import flash.utils.setTimeout;
    import flash.utils.clearTimeout;

    // Fixed callbacks for game readiness and launcher features.
    public class EasyPlayerVisibility {
        private static var potionBag:Object;
        private static var potionCounts:Object;
        private static const MONEY_BAR:String = "com.tencent.morefun.naruto.plugin.hud.ui::UserMoneyBarUI";
        private static var potionHudRoot:DisplayObjectContainer;
        private static var potionHudBag:Object;
        private static var potionHudViews:Dictionary = new Dictionary(true);
        private static var potionStrength:String = "—";
        private static var potionIconSource:Object;
        private static var potionIconData:BitmapData;
        private static const USER_INFO_VIEW:String = "com.tencent.morefun.naruto.plugin.hud.view.userinfo::UserInfoView";
        private static var combatHudRoot:DisplayObjectContainer;
        private static var combatButtons:Dictionary = new Dictionary(true);
        private static var fpsStage:Stage;
        private static var fpsFrames:uint;
        private static var lastTick:int;
        private static var intervals:Array = [];
        private static var fpsSampleTime:Number;
        public static function install():void {
            if (!ExternalInterface.available) return;
            ExternalInterface.addCallback("easyVisibilityReady", ready);
            ExternalInterface.addCallback("easyVisibilityRead", read);
            ExternalInterface.addCallback("easyWatchPotionGains", watchPotionGains);
            ExternalInterface.addCallback("easyStopPotionGains", stopPotionGains);
            ExternalInterface.addCallback("easyWatchPotionHud", watchPotionHud);
            ExternalInterface.addCallback("easyStopPotionHud", stopPotionHud);
            ExternalInterface.addCallback("easyOnlineGift", onlineGift);
            ExternalInterface.addCallback("easyFestivalGift", festivalGift);
            ExternalInterface.addCallback("easyFairyActivity", fairyActivity);
            ExternalInterface.addCallback("easySealedNinja", sealedNinja);
            ExternalInterface.addCallback("easyTeamDungeon", teamDungeon);
            ExternalInterface.addCallback("easyNinjaQuiz", ninjaQuiz);
            ExternalInterface.addCallback("easyMeowQuiz", meowQuiz);
            ExternalInterface.addCallback("easySurvival", survival);
            ExternalInterface.addCallback("easyRankedBattle", rankedBattle);
            ExternalInterface.addCallback("easyArena", arena);
            ExternalInterface.addCallback("easyShop", shop);
            ExternalInterface.addCallback("easyMerchantPotions", merchantPotions);
            ExternalInterface.addCallback("easyMapPlayerIsolation", mapPlayers);
            ExternalInterface.addCallback("easyBefall", befall);
            ExternalInterface.addCallback("easyWanted", wanted);
            ExternalInterface.addCallback("easyEscort", escort);
            ExternalInterface.addCallback("easyFragmentDetails", fragmentDetails);
            ExternalInterface.addCallback("easyFragmentDetailsStatus", fragmentDetailsStatus);
            ExternalInterface.addCallback("easySkillTooltipScroll", setSkillTooltipScroll);
            ExternalInterface.addCallback("easyCombatChangeDetails", setCombatChangeDetails);
            ExternalInterface.addCallback("easyGameFrameRate", setGameFrameRate);
            ExternalInterface.addCallback("easyWatchFps", watchFps);
        }
        private static function watchFps(enabled:Boolean):Boolean {
            if (!enabled) {
                if (fpsStage) fpsStage.removeEventListener(Event.ENTER_FRAME, countFrame);
                fpsStage = null;
                return true;
            }
            if (fpsStage) return true;
            try {
                var stage:Stage = gameStage();
                if (!stage) return false;
                fpsFrames = 0;
                lastTick = getTimer();
                intervals.length = 0;
                fpsSampleTime = new Date().time;
                stage.addEventListener(Event.ENTER_FRAME, countFrame);
                fpsStage = stage;
                return true;
            } catch (error:Error) { return false; }
        }
        private static function countFrame(event:Event):void {
            var tick:int = getTimer();
            var delta:int = tick - lastTick;
            lastTick = tick;
            if (intervals.length < 256) intervals.push(delta);
            if (++fpsFrames % 4 != 0) return;
            var now:Number = new Date().time;
            // The host calculates FPS with its own monotonic clock, outside the speed hook.
            if (now >= fpsSampleTime && now - fpsSampleTime < 900) return;
            fpsSampleTime = now;
            var batch:String = intervals.join(",");
            intervals.length = 0;
            try { ExternalInterface.call("easyReportGameFeature", "fps", fpsFrames, batch); }
            catch (error:Error) {}
        }
        private static function gameStage():Stage {
            var layout:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
            var root:DisplayObjectContainer = layout["singleton"]["stage"] as DisplayObjectContainer;
            if (!root) return null;
            var stage:Stage = root as Stage;
            return stage ? stage : root.stage;
        }
        private static function setGameFrameRate(rate:int):Boolean {
            try {
                var adapter:Class = getDefinitionByName("EasyFrameRate") as Class;
                var stage:Stage = gameStage();
                if (!stage) return false;
                adapter["setPresentation"](stage, rate);
                var movement:Class = getDefinitionByName("EasyMovementInterpolation") as Class;
                movement["configure"](rate == 60 ? stage : null, rate == 60 ? model() : null);
                return true;
            } catch (error:Error) { return rate == 0; }
        }
        private static function merchantPotions(qq:String):Boolean {
            var player:Object;
            var manager:Object;
            var loader:Object;
            try {
                var application:Class = getDefinitionByName("base.ApplicationData") as Class;
                player = application.singleton.selfInfo;
                if (!player || String(application.singleton.selfuin).replace(/^o?0*/i,"") != qq) return false;
                var facade:Class = getDefinitionByName("com.tencent.morefun.framework.apf.core.facade.Facade") as Class;
                manager = facade.getInstance().getPluginManager();
                var pluginDef:Class = getDefinitionByName("def.PluginDef") as Class;
                var name:String = pluginDef["RANKING_STORE"];
                var info:Object = manager.getPluginInfo(name);
                if (manager.hasPlugin(name)) return enableMerchantPotions(info, player);

                var loaderClass:Class = getDefinitionByName("com.tencent.morefun.framework.apf.managers.plugin.NarutoAssetsLoader") as Class;
                var loadManager:Class = getDefinitionByName("com.tencent.morefun.framework.net.LoadManager") as Class;
                var loaderDef:Class = getDefinitionByName("com.tencent.morefun.framework.net.def.LoaderDef") as Class;
                var plugins:Object = manager.getTotalPluginInfo().slice(0, 0);
                plugins.push(info);
                loader = new loaderClass();
                var finished:Function = function(event:Event):void {
                    loader.removeEventListener("naruto.allComplete", finished);
                    try {
                        if (manager.hasPlugin(name)) enableMerchantPotions(info, player);
                    } catch (error:Error) {}
                    finally { loader.dispose(); }
                };
                loader.pushPlugins(plugins);
                loader.addEventListener("naruto.allComplete", finished);
                loader.start(loadManager.getManager(loaderDef["PLUGIN"]));
                return true;
            } catch (error:Error) {
                if (loader) loader.dispose();
                return false;
            }
        }
        private static function enableMerchantPotions(info:Object, player:Object):Boolean {
            var store:Class = info.domain.getDefinition("com.tencent.morefun.naruto.plugin.rankingstore.exec.RankingStoreNetExec") as Class;
            return store["enableRememberedPotions"](player);
        }
        private static function escort(action:String, value:String, token:String):String {
            try {
                var helper:Class = getDefinitionByName("EasyEscort") as Class;
                return helper["run"](action, value, token);
            } catch (error:Error) { return '{"status":"unsupported"}'; }
        }
        private static var pendingMapPreference:Boolean;
        private static function meowQuiz(action:String, data:String = ""):String {
            try {
                var application:Class = getDefinitionByName("base.ApplicationData") as Class;
                var info:Object = application["singleton"].globelInfo;
                if (info.hasEventListener("easyMeowQuizControl")) {
                    info.addEventListener("easyMeowQuizState", reportMeowQuiz);
                    var request:DataEvent = new DataEvent("easyMeowQuizControl", false, false, action + "\n" + data);
                    info.dispatchEvent(request);
                    return request.data;
                }
                var scene:Class = getDefinitionByName("world.SceneConfig") as Class;
                var sceneId:int = int(info.sceneToId);
                if (!sceneId) sceneId = int(info.sceneId);
                var inside:Boolean = sceneId > 0 && scene["isKnowledge"](sceneId);
                return inside ? '{"error":"已在喵问答场地，但活动辅助组件未连接"}' :
                    '{"error":"请先手动报名并进入喵问答场地"}';
            } catch (error:Error) {
                return '{"error":"暂时无法读取喵问答场地状态（' + error.errorID + '）"}';
            }
        }
        private static function reportMeowQuiz(event:DataEvent):void {
            try { ExternalInterface.call("easyLauncherMeowQuizState", event.data); } catch (error:Error) {}
        }
        private static function readMapPreference(event:DataEvent):void {
            event.currentTarget.removeEventListener(event.type, readMapPreference);
            event.data = String(pendingMapPreference);
        }
        private static function mapPlayers(hidden:Boolean, sync:Boolean):String {
            try {
                var player:Object = model();
                if (!player) return "player-not-ready";
                if (!player.hasEventListener("easyMapPlayerIsolation")) {
                    if (sync) {
                        pendingMapPreference = hidden;
                        player.addEventListener("easyReadMapPlayerPreference", readMapPreference);
                    }
                    return sync ? "pending" : "plugin-not-ready";
                }
                var change:DataEvent = new DataEvent("easyMapPlayerIsolation", false, false, [hidden, sync, hidden ? "" : nativePlayerEye()].join(","));
                player.dispatchEvent(change);
                return change.data;
            } catch (error:Error) { return "bridge-error-" + error.errorID; }
        }
        private static function nativePlayerEye():String {
            try {
                var layout:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
                var root:DisplayObjectContainer = layout["singleton"]["stage"] as DisplayObjectContainer;
                if (!root) return "";
                var stateBar:DisplayObjectContainer = find(root, "com.tencent.morefun.naruto.plugin.hud.view.stateBar::StateBarView", "") as DisplayObjectContainer;
                if (!stateBar) return "";
                var eye:MovieClip = find(stateBar, "", "otherPlayerVisibleBtn") as MovieClip;
                if (eye && (eye.currentLabel == "hide" || eye.currentLabel == "show")) return eye.currentLabel;
            } catch (error:Error) {}
            return "";
        }
        private static function setCombatChangeDetails(enabled:Boolean):Boolean {
            try {
                if (!enabled) {
                    if (combatHudRoot) combatHudRoot.removeEventListener(Event.ADDED, combatHudAdded, true);
                    combatHudRoot = null;
                    for (var button:Object in combatButtons) button.visible = combatButtons[button];
                    combatButtons = new Dictionary(true);
                    return true;
                }
                if (combatHudRoot) return true;
                var layout:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
                combatHudRoot = layout["singleton"]["stage"] as DisplayObjectContainer;
                if (!combatHudRoot) return false;
                combatHudRoot.addEventListener(Event.ADDED, combatHudAdded, true);
                showCombatChangeButton(combatHudRoot);
                return true;
            } catch (error:Error) { return false; }
        }
        private static function combatHudAdded(event:Event):void {
            var container:DisplayObjectContainer = event.target as DisplayObjectContainer;
            if (container && (container.parent === combatHudRoot || getQualifiedClassName(container) == USER_INFO_VIEW))
                showCombatChangeButton(container);
        }
        private static function showCombatChangeButton(root:DisplayObjectContainer):void {
            var view:DisplayObjectContainer = find(root, USER_INFO_VIEW, "") as DisplayObjectContainer;
            if (!view) return;
            var button:DisplayObject = find(view, "", "combatChange_mc");
            if (!button || !button.hasEventListener(MouseEvent.CLICK)) return;
            if (!(button in combatButtons)) combatButtons[button] = button.visible;
            button.visible = true;
        }
        private static function setSkillTooltipScroll(value:Boolean = true):Boolean {
            try {
                var scroller:Class = getDefinitionByName("EasySkillTooltipScroll") as Class;
                return scroller["setEnabled"](value);
            } catch (error:Error) { return false; }
        }
        public static function fragmentDetails(value:Boolean):Boolean {
            try {
                var details:Class = getDefinitionByName("EasyFragmentDetails") as Class;
                return details["setEnabled"](value);
            } catch (error:Error) { return false; }
        }
        public static function fragmentDetailsStatus():String {
            try {
                var details:Class = getDefinitionByName("EasyFragmentDetails") as Class;
                return details["status"]();
            } catch (error:Error) { return error.toString(); }
        }
        public static function sealedNinja(action:String, scene:int, npc:int, token:String):String {
            try {return clsSealed()["run"](action,scene,npc,token);} catch(e:Error){return '{"status":"unsupported"}';}
        }
        private static function clsSealed():Class {return getDefinitionByName("EasySealedNinja") as Class;}
        private static function arena(action:String, mode:String, token:String, formation:int = 0, requireKillBoxes:Boolean = false, allowHalfRewards:Boolean = false, attemptCount:Number = 0, firstWinLeader:Boolean = false, teamMode:String = "premade"):String {
            try {
                var task:Class = getDefinitionByName(mode == "double" ? "EasyDoubleArena" : "EasyArena") as Class;
                if (mode == "double") return task["run"](action, mode, token, formation, requireKillBoxes, teamMode);
                return task["run"](action, mode, token, allowHalfRewards, attemptCount, firstWinLeader);
            } catch (error:Error) { return '{"status":"unsupported"}'; }
        }
        public static function wanted(action:String, value:String, token:String):String {
            try {var task:Class=getDefinitionByName("EasyWanted") as Class;return task["run"](action,value,token);} catch(e:Error){return '{"status":"unsupported"}';}
        }
        private static function shop(action:String, value:String, token:String):String {
            try {
                var bridge:Class=getDefinitionByName("EasyShop") as Class;
                return bridge["run"](action,value,token);
            } catch(error:Error) { return '{"status":"unsupported"}'; }
        }
        public static function befall(action:String, value:String, token:String):String {
            try {var task:Class=getDefinitionByName("EasyBefall") as Class;return task["run"](action,value,token);} catch(e:Error){return '{"status":"unsupported"}';}
        }
        public static function rankedBattle(action:String, value:int, token:String):String {
            try {var task:Class=getDefinitionByName("EasyRankedBattle") as Class;return task["run"](action,value,token);} catch(e:Error){return '{"status":"unsupported"}';}
        }
        public static function survival(action:String, value:int, token:String):String {
            try {var task:Class=getDefinitionByName("EasySurvival") as Class;return task["run"](action,value,token);} catch(e:Error){return '{"status":"unsupported"}';}
        }
        public static function ninjaQuiz(action:String, token:String):String {
            try {var task:Class=getDefinitionByName("EasyNinjaQuiz") as Class;return task["run"](action,token);} catch(e:Error){return '{"status":"unsupported"}';}
        }
        public static function teamDungeon(action:String, value:String, token:String):String {
            try {var task:Class=getDefinitionByName("EasyTeamDungeon") as Class;return task["run"](action,value,token);} catch(e:Error){return '{"status":"unsupported"}';}
        }
        public static function fairyActivity(kind:String, action:String, token:String):String {
            try {
                var fairy:Class = getDefinitionByName("EasyFairyActivity") as Class;
                return fairy["run"](kind, action, token);
            } catch (error:Error) { return '{"status":"unsupported"}'; }
        }
        private static var giftToken:String = "";
        private static var giftResult:String = '{"status":"unsupported"}';
        private static var giftCommand:Object;
        private static var giftListener:Function;
        private static var giftFinish:String;
        private static var giftFail:String;
        private static const WELFARE_HALL:String = "com.tencent.morefun.naruto.plugin.welfare.views::WelfareHallPanel";
        private static var giftPopupEvents:Object;
        private static var giftPopupStage:DisplayObjectContainer;
        private static var giftPopup:Object;
        private static var giftPopupTimer:uint;
        private static var giftPopupConfirmed:Boolean;
        private static function stopGiftPopupWatch():void {
            if (giftPopupTimer) clearTimeout(giftPopupTimer);
            giftPopupTimer = 0;
            if (giftPopupEvents) giftPopupEvents.removeEventListener("boxShow", onGiftPopup);
            if (giftPopupStage) giftPopupStage.removeEventListener(MouseEvent.MOUSE_DOWN, onGiftInteraction, true);
            giftPopupEvents = null;
            giftPopupStage = null;
            giftPopup = null;
            giftPopupConfirmed = false;
        }
        private static function watchGiftPopup():void {
            // Continue watching across consecutive claims. A welfare tab-state reply can arrive after the award reply.
            if (!giftPopupEvents) {
                var manager:Class;
                var layout:Class;
                try {
                    manager = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.box.BoxManager") as Class;
                    layout = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
                } catch (error:Error) { return; }
                for each (var box:Object in manager["showingList"])
                    if (getQualifiedClassName(box) == WELFARE_HALL) return;
                giftPopupEvents = manager["dispathcer"];
                giftPopupStage = layout["singleton"]["stage"] as DisplayObjectContainer;
                if (!giftPopupEvents || !giftPopupStage) { stopGiftPopupWatch(); return; }
                giftPopupEvents.addEventListener("boxShow", onGiftPopup);
                giftPopupStage.addEventListener(MouseEvent.MOUSE_DOWN, onGiftInteraction, true);
            }
            resetGiftPopupTimeout(15000);
        }
        private static function resetGiftPopupTimeout(delay:int):void {
            if (giftPopupTimer) clearTimeout(giftPopupTimer);
            giftPopupTimer = setTimeout(stopGiftPopupWatch, delay);
        }
        private static function onGiftInteraction(event:MouseEvent):void {
            // An intervening manual action can also open the hall. Leave that window alone.
            stopGiftPopupWatch();
        }
        private static function onGiftPopup(event:Object):void {
            var box:Object = event.box;
            if (!box || getQualifiedClassName(box) != WELFARE_HALL) return;
            giftPopup = box;
            if (giftPopupConfirmed) setTimeout(closeGiftPopup, 0, box);
        }
        private static function confirmGiftPopup():void {
            if (!giftPopupEvents) return;
            giftPopupConfirmed = true;
            resetGiftPopupTimeout(4000);
            if (giftPopup) setTimeout(closeGiftPopup, 0, giftPopup);
        }
        private static function closeGiftPopup(box:Object):void {
            if (!giftPopupConfirmed || box !== giftPopup) return;
            giftPopup = null;
            // BoxManager finishes adding the modal and assigning focus after boxShow.
            if (box.isShow) box.close();
        }
        private static function clearGiftCommand():void {
            if (giftCommand && giftListener != null) {
                giftCommand.removeEventListener(giftFinish, giftListener);
                giftCommand.removeEventListener(giftFail, giftListener);
            }
            giftCommand = null;
            giftListener = null;
        }
        public static function festivalGift(action:String, token:String):String {
            try {
                var gifts:Class=getDefinitionByName("EasyFestivalGifts") as Class;
                return gifts["run"](action,token);
            } catch(error:Error) { return '{"status":"unsupported"}'; }
        }
        public static function onlineGift(action:String, index:int, token:String):String {
            if (action == "state") return token == giftToken ? giftResult : '{"status":"unsupported"}';
            if (action != "query" && action != "claim") return '{"status":"error"}';
            if (token == giftToken) return giftResult;
            if (action == "claim" && (index < 0 || index > 2)) return '{"status":"error"}';
            try {
                var player:Object = model();
                if (!player || !player.selfPlayer) return '{"status":"unsupported"}';
                var commandClass:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.welfare.commands.NewOnlineGiftCommand") as Class;
                var eventClass:Class = getDefinitionByName("com.tencent.morefun.framework.base.CommandEvent") as Class;
                clearGiftCommand();
                giftToken = token;
                giftResult = '{"status":"pending"}';
                giftFinish = eventClass["FINISH"];
                giftFail = eventClass["FAILD"];
                var cmd:Object = new commandClass(action == "query" ? 0 : 1);
                if (action == "claim") cmd.index = index;
                giftCommand = cmd;
                giftListener = function(event:Object):void {
                    if (giftToken != token || giftCommand !== cmd) return;
                    try {
                        if (event.type != giftFinish) {
                            if (action == "claim") stopGiftPopupWatch();
                            giftResult = '{"status":"error"}';
                        } else if (action == "claim") {
                            confirmGiftPopup();
                            giftResult = '{"status":"ok"}';
                        }
                        else {
                            var info:Object = cmd.data;
                            var values:Array = [];
                            for each (var item:Object in info.gift) {
                                values.push('{"state":' + int(item.giftStats) + ',"seconds":' + int(item.needOnlineSec) + '}');
                            }
                            giftResult = '{"status":"ok","onlineTime":' + int(info.onlineTime) + ',"gifts":[' + values.join(",") + ']}';
                        }
                    } catch (error:Error) { giftResult = '{"status":"error"}'; }
                    clearGiftCommand();
                };
                cmd.addEventListener(giftFinish, giftListener);
                cmd.addEventListener(giftFail, giftListener);
                if (action == "claim") watchGiftPopup();
                cmd.call();
                return giftResult;
            } catch (error:Error) {
                if (action == "claim") stopGiftPopupWatch();
                clearGiftCommand();
                giftResult = '{"status":"unsupported"}';
                return giftResult;
            }
        }
        public static function stopPotionGains():void {
            if (!potionBag) return;
            potionBag.removeEventListener("update", onBagUpdate);
            potionBag = null;
            potionCounts = null;
        }
        public static function watchPotionHud():Boolean {
            try {
                if (potionHudRoot) return true;
                var layout:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
                var root:DisplayObjectContainer = layout["singleton"]["stage"] as DisplayObjectContainer;
                if (!root) return false;
                var bar:DisplayObjectContainer = find(root, MONEY_BAR, "") as DisplayObjectContainer;
                if (!bar) return false;
                var bagUtils:Class = getDefinitionByName("bag.utils.BagUtils") as Class;
                var bag:Object = bagUtils["model"];
                if (!bag) return false;
                var items:Object = bag.items;
                if (items) updatePotionStrength(items);
                bag.addEventListener("update", onPotionHudBagUpdate);
                potionHudBag = bag;
                potionHudRoot = root;
                root.addEventListener(Event.ADDED, potionHudAdded, true);
                attachPotionHud(bar);
                return true;
            } catch (error:Error) { return false; }
        }
        public static function stopPotionHud():void {
            if (potionHudRoot) potionHudRoot.removeEventListener(Event.ADDED, potionHudAdded, true);
            if (potionHudBag) potionHudBag.removeEventListener("update", onPotionHudBagUpdate);
            potionHudRoot = null;
            potionHudBag = null;
            for (var key:Object in potionHudViews) {
                var bar:DisplayObjectContainer = key as DisplayObjectContainer;
                removePotionHud(bar);
            }
            potionHudViews = new Dictionary(true);
            if (potionIconSource) {
                potionIconSource.removeEventListener(Event.COMPLETE, potionIconLoaded);
                potionIconSource.removeEventListener("LoadError", potionIconLoaded);
                potionIconSource.dispose();
                potionIconSource = null;
            }
            if (potionIconData) potionIconData.dispose();
            potionIconData = null;
            potionStrength = "—";
        }
        private static function potionHudAdded(event:Event):void {
            var view:DisplayObjectContainer = event.target as DisplayObjectContainer;
            if (!view) return;
            var type:String = getQualifiedClassName(view);
            if (type == MONEY_BAR) attachPotionHud(view);
            else if (type == USER_INFO_VIEW || view.parent === potionHudRoot)
                attachPotionHud(find(view, MONEY_BAR, "") as DisplayObjectContainer);
        }
        private static function attachPotionHud(bar:DisplayObjectContainer):void {
            if (!bar || potionHudViews[bar]) return;
            try {
                var existing:DisplayObjectContainer = bar.getChildByName("easyPotionStrength") as DisplayObjectContainer;
                if (existing) {
                    bindPotionHud(bar, existing.getChildByName("strengthAmount") as TextField);
                    return;
                }
                var ui:Object = bar;
                var coinIcon:DisplayObject = ui.moneyIcon;
                var coinText:TextField = ui.moneyText as TextField;
                if (!coinIcon || !coinText) return;
                var coinBounds:Rectangle = coinIcon.getBounds(bar);
                var rowOffset:Number = Math.ceil(coinBounds.height) - 4;
                var display:Sprite = new Sprite();
                display.name = "easyPotionStrength";
                display.mouseEnabled = display.mouseChildren = false;
                display.x = coinBounds.left;
                display.y = coinBounds.top + rowOffset;
                var icon:Bitmap = new Bitmap();
                icon.name = "potionIcon";
                display.addChild(icon);
                var amount:TextField = new TextField();
                amount.name = "strengthAmount";
                amount.defaultTextFormat = coinText.length ? coinText.getTextFormat(0, 1) : coinText.defaultTextFormat;
                amount.filters = coinText.filters;
                amount.x = coinText.x - display.x;
                amount.y = coinText.y - coinBounds.top;
                amount.autoSize = TextFieldAutoSize.LEFT;
                var background:Bitmap = copyCurrencyBackground(bar, amount.x + 51);
                if (background) display.addChildAt(background, 0);
                display.addChild(amount);
                bar.addChild(display);
                bindPotionHud(bar, amount);
                loadPotionIcon();
            } catch (error:Error) {}
        }
        private static function copyCurrencyBackground(bar:DisplayObjectContainer, width:Number):Bitmap {
            var source:DisplayObject = bar.parent ? bar.parent.getChildByName("bg") : null;
            if (!source) return null;
            var bounds:Rectangle = source.getBounds(source);
            if (bounds.width <= 0 || bounds.height < 27) return null;

            // In the 452 px HUD symbol, the clean strip ends in its own fade from x=320 to x=373.
            // Use that undecorated section and omit the bright one-pixel trim along the bottom.
            var top:Number = bounds.bottom - 27;
            var fadeStart:Number = bounds.left + bounds.width * 320 / 452;
            var fadeSourceWidth:Number = bounds.width * 53 / 452;
            var stripWidth:int = Math.ceil(width);
            var solidWidth:int = stripWidth - 20;
            var pixels:BitmapData = new BitmapData(stripWidth, 22, true, 0);
            pixels.draw(source, new Matrix(1, 0, 0, 1, solidWidth - fadeStart, -top),
                null, null, new Rectangle(0, 0, solidWidth, pixels.height));
            var fadeScale:Number = 20 / fadeSourceWidth;
            pixels.draw(source, new Matrix(fadeScale, 0, 0, 1, solidWidth - fadeStart * fadeScale, -top),
                null, null, new Rectangle(solidWidth, 0, 20, pixels.height), true);
            for (var x:int = 0; x < 8; x++) {
                pixels.colorTransform(new Rectangle(x, 0, 1, pixels.height), new ColorTransform(1, 1, 1, x / 8));
            }
            var background:Bitmap = new Bitmap(pixels);
            background.name = "currencyBackground";
            background.x = -3;
            background.y = 2;
            background.smoothing = true;
            return background;
        }
        private static function loadPotionIcon():void {
            if (potionIconSource || potionIconData) return;
            var iconType:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.exui.base.Image") as Class;
            var bagUtils:Class = getDefinitionByName("bag.utils.BagUtils") as Class;
            var url:String = bagUtils["getItemResUrl"](10200009);
            if (!url) return;
            potionIconSource = new iconType();
            potionIconSource.addEventListener(Event.COMPLETE, potionIconLoaded);
            potionIconSource.addEventListener("LoadError", potionIconLoaded);
            potionIconSource.load(url);
        }
        private static function potionIconLoaded(event:Event):void {
            var source:Object = event.currentTarget;
            source.removeEventListener(Event.COMPLETE, potionIconLoaded);
            source.removeEventListener("LoadError", potionIconLoaded);
            potionIconSource = null;
            try {
                var bitmap:Bitmap = source.numChildren ? source.getChildAt(0) as Bitmap : null;
                if (!bitmap || !bitmap.bitmapData || bitmap.bitmapData.width != 64 || bitmap.bitmapData.height != 64) return;
                // The 64x64 bag texture has a baked-in frame and flat dark matte.
                var body:BitmapData = new BitmapData(48, 53, true, 0);
                var origin:Point = new Point();
                body.copyPixels(bitmap.bitmapData, new Rectangle(8, 6, 48, 53), origin);
                for each (var matte:uint in [0x0F1315, 0x0E1113, 0x0F1416])
                    body.threshold(body, body.rect, origin, "==", matte, 0, 0xFFFFFF);
                potionIconData = body;
                for each (var amount:TextField in potionHudViews) showPotionIcon(amount);
            } finally { source.dispose(); }
        }
        private static function showPotionIcon(amount:TextField):void {
            if (!potionIconData) return;
            var icon:Bitmap = amount.parent.getChildByName("potionIcon") as Bitmap;
            var bar:Object = amount.parent.parent;
            var coinIcon:DisplayObject = bar.moneyIcon;
            if (!coinIcon) return;
            var bounds:Rectangle = coinIcon.getBounds(bar as DisplayObjectContainer);
            icon.bitmapData = potionIconData;
            icon.smoothing = true;
            icon.scaleX = icon.scaleY = 0.81 * Math.min(bounds.width / potionIconData.width, bounds.height / potionIconData.height);
            icon.x = bounds.width - icon.width;
            icon.y = (bounds.height - icon.height) / 2;
        }
        private static function bindPotionHud(bar:DisplayObjectContainer, amount:TextField):void {
            potionHudViews[bar] = amount;
            bar.addEventListener(Event.REMOVED_FROM_STAGE, potionHudRemoved);
            writePotionAmount(amount);
            showPotionIcon(amount);
        }
        private static function potionHudRemoved(event:Event):void {
            var bar:DisplayObjectContainer = event.currentTarget as DisplayObjectContainer;
            removePotionHud(bar);
            delete potionHudViews[bar];
        }
        private static function removePotionHud(bar:DisplayObjectContainer):void {
            bar.removeEventListener(Event.REMOVED_FROM_STAGE, potionHudRemoved);
            var display:DisplayObjectContainer = bar.getChildByName("easyPotionStrength") as DisplayObjectContainer;
            if (!display) return;
            var background:Bitmap = display.getChildByName("currencyBackground") as Bitmap;
            if (background) background.bitmapData.dispose();
            bar.removeChild(display);
        }
        private static function onPotionHudBagUpdate(event:Object):void {
            if (event.key == "itemsUpdate" && event.newValue) updatePotionStrength(event.newValue);
        }
        private static function updatePotionStrength(items:Object):void {
            var counts:Object = countPotions(items);
            var text:String = String((counts[10200008] || 0) * 100 + (counts[10200009] || 0) * 50 + (counts[10200010] || 0) * 10);
            if (text == potionStrength) return;
            potionStrength = text;
            for each (var amount:TextField in potionHudViews) writePotionAmount(amount);
        }
        private static function writePotionAmount(amount:TextField):void {
            amount.scaleX = 1;
            amount.text = potionStrength;
            if (amount.width > 43) amount.scaleX = 43 / amount.width;
        }
        public static function watchPotionGains():Boolean {
            try {
                var bagUtils:Class = getDefinitionByName("bag.utils.BagUtils") as Class;
                var bag:Object = bagUtils["model"];
                if (!bag) return false;
                if (potionBag !== bag) {
                    stopPotionGains();
                    bag.addEventListener("update", onBagUpdate);
                    potionBag = bag;
                    // Read the normal inventory once after confirmed login. Its
                    // first update can also supply the baseline if still loading.
                    var items:Object = bag.items;
                    if (items && !potionCounts) potionCounts = countPotions(items);
                }
                return true;
            } catch (error:Error) { return false; }
        }
        private static function countPotions(items:Object):Object {
            var counts:Object = {};
            for each (var item:Object in items) {
                var id:uint = item.id;
                if (id == 10200008 || id == 10200009 || id == 10200010) {
                    counts[id] = (counts[id] || 0) + Number(item.num);
                }
            }
            return counts;
        }
        private static function onBagUpdate(update:Object):void {
            try {
                if (update.key !== "itemsUpdate" || !update.newValue) return;
                var counts:Object = countPotions(update.newValue);
                var previous:Object = potionCounts;
                potionCounts = counts;
                if (!previous) return;
                var gains:Array = [];
                for (var id:String in counts) {
                    var count:Number = counts[id] - (previous[id] || 0);
                    if (count > 0) gains.push([Number(id), count]);
                }
                if (!gains.length) return;
                var application:Class = getDefinitionByName("base.ApplicationData") as Class;
                var qq:uint = application["singleton"].selfuin;
                if (qq) ExternalInterface.call("easyReportPotionGains", String(qq), gains);
            } catch (error:Error) {}
        }
        public static function ready():String { return "EasyLauncher.visibility.1"; }
        private static function model():Object {
            var application:Class = getDefinitionByName("base.ApplicationData") as Class;
            return application["singleton"].getModel("player.PlayerModel");
        }
        private static function find(root:DisplayObjectContainer, className:String, instanceName:String):DisplayObject {
            var queue:Array = [root];
            var index:int = 0;
            // Semantic display-tree lookup, bounded to avoid scanning arbitrary game scenes indefinitely.
            while (index < queue.length && index < 4096) {
                var item:DisplayObject = queue[index++] as DisplayObject;
                if (className != "" && getQualifiedClassName(item) == className) return item;
                if (instanceName != "" && item.name == instanceName) return item;
                var container:DisplayObjectContainer = item as DisplayObjectContainer;
                if (container) {
                    for (var i:int = 0; i < container.numChildren && queue.length < 4096; i++) queue.push(container.getChildAt(i));
                }
            }
            return null;
        }
        public static function read():String {
            try {
                var player:Object = model();
                if (player && player.selfPlayer) return '{"status":"ready"}';
            } catch (error:Error) {}
            return '{"status":"loading"}';
        }
    }
}
