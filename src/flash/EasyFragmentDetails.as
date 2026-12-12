package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.events.Event;
    import flash.geom.Point;
    import flash.text.TextField;
    import flash.text.TextFieldAutoSize;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;
    import flash.utils.getTimer;
    import flash.utils.Dictionary;

    // Event-driven decoration of the existing package tooltip, not a second popup.
    public class EasyFragmentDetails {
        private static var enabled:Boolean = false;
        private static var layer:DisplayObjectContainer;
        private static var currentUI:Object;
        private static var currentRoot:DisplayObject;
        private static var currentItem:Object;
        private static var original:Object;
        private static var ninjaModel:Object;
        private static var bagModel:Object;
        private static var request:Object;
        private static var requestListener:Function;
        private static var requestFinish:String;
        private static var requestFail:String;
        private static var attempted:Boolean = false;
        private static var detailAttempts:Dictionary = new Dictionary(true);
        private static var detailResults:Dictionary = new Dictionary(true);
        private static var fashion:Boolean = false;
        private static var footer:Object;
        private static var fashionRequest:Object;
        private static var fashionListener:Function;
        private static var fashionAttempted:Boolean = false;
        private static var fashionDirty:Boolean = false;
        private static var beast:Boolean = false;
        private static var ninjaFragment:Boolean = false;
        private static var beastWait:Object;
        private static var beastDeadline:int;
        private static var lastError:String = "";
        private static var lastRootType:String = "";
        private static var lastUIType:String = "";
        private static var beastState:String = "idle";
        private static var beastLabel:String = "";
        public static function status():String {
            return 'build=beast-owner-4; state=' + beastState + '; root=' + lastRootType + '; ui=' + lastUIType + '; label=' + beastLabel + '; error=' + lastError;
        }
        public static function install():void {} // No work until explicitly enabled by the host.
        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function escapeHtml(value:String):String {
            return value.split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;").split('"').join("&quot;");
        }
        public static function format(name:String, owned:Boolean, stars:int, count:Number, need:Number):String {
            if (!isFinite(count) || count < 0 || count != Math.floor(count)) return "";
            if (owned && (stars < 1 || stars > 5)) return "";
            if ((!owned || stars < 5) && (!isFinite(need) || need <= 0 || need != Math.floor(need))) return "";
            return '<font color="' + (owned ? '#25A8E3' : '#FFFFFF') + '">' + escapeHtml(name) + '</font>' +
                (owned ? ' <font color="#FFD45C">(' + stars + '*)</font>' : '') +
                ' <font color="#5FD36B">(' + count + (owned && stars == 5 ? '' : '/' + need) + ')</font>';
        }
        public static function setEnabled(value:Boolean):Boolean {
            if (!value) {
                enabled = false;
                restore();
                currentUI = null; currentItem = null; currentRoot = null; original = null;
                if (layer) { layer.removeEventListener(Event.ADDED, added, true); layer.removeEventListener(Event.REMOVED, removed, true); }
                if (bagModel) bagModel.removeEventListener("update", changed);
                if (ninjaModel) { ninjaModel.removeEventListener("packageChange", changed); ninjaModel.removeEventListener("storageChange", changed); }
                clearRequest(); clearFashionRequest();
                detailAttempts = new Dictionary(true); detailResults = new Dictionary(true);
                stopBeastWait();
                layer = null; bagModel = null; ninjaModel = null; attempted = false;
                fashionAttempted = false; fashionDirty = false;
                return true;
            }
            if (enabled && layer) return true;
            try {
                lastError = "tips-layer";
                var manager:Class = cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
                var target:DisplayObjectContainer = manager["singleton"].findLayerByName("tips") as DisplayObjectContainer;
                // The game detaches an empty tips layer from the stage. It is
                // still the correct event target and is reattached on first use.
                if (!target) return false;
                layer = target; enabled = true;
                layer.addEventListener(Event.ADDED, added, true);
                layer.addEventListener(Event.REMOVED, removed, true);
                lastError = "models";
                bindModels();
                lastError = "";
                for (var i:int = 0; i < layer.numChildren; i++) show(layer.getChildAt(i));
                return true;
            } catch (error:Error) { lastError += ": " + error.toString(); return false; }
        }
        private static function bindModels():void {
            var application:Class = cls("base.ApplicationData");
            var nextNinja:Object = application["singleton"].getModel("ninja#0");
            var bag:Class = cls("bag.utils.BagUtils");
            var nextBag:Object = bag["model"];
            if (nextNinja && nextNinja !== ninjaModel) {
                if (ninjaModel) { ninjaModel.removeEventListener("packageChange", changed); ninjaModel.removeEventListener("storageChange", changed); }
                ninjaModel = nextNinja;
                ninjaModel.addEventListener("packageChange", changed);
                ninjaModel.addEventListener("storageChange", changed);
            }
            if (nextBag && nextBag !== bagModel) {
                if (bagModel) bagModel.removeEventListener("update", changed);
                bagModel = nextBag; bagModel.addEventListener("update", changed);
            }
        }
        private static function added(event:Event):void {
            if (enabled && event.target is DisplayObject && DisplayObject(event.target).parent === layer) show(event.target as DisplayObject);
        }
        private static function removed(event:Event):void {
            if (event.target === currentRoot) {
                stopBeastWait();
                restore();
                currentUI = null; currentRoot = null; currentItem = null; original = null;
            }
        }
        private static function findUI(display:DisplayObject, depth:int):Object {
            var name:String = getQualifiedClassName(display);
            if (name == "com.tencent.morefun.naruto.plugin.ui.tooltip::RewardPackageItemTooltipUI" ||
                name == "com.tencent.morefun.naruto.plugin.ui.tooltip::CommonItemTooltipUI" ||
                name == "com.tencent.morefun.naruto.plugin.ui.tooltip::NinjiaItemTooltipUI" ||
                name == "com.tencent.morefun.naruto.plugin.ui.tooltip::BeastFragmentTooltipUI") return display;
            var container:DisplayObjectContainer = display as DisplayObjectContainer;
            if (container && depth > 0) for (var i:int = 0; i < container.numChildren; i++) {
                var found:Object = findUI(container.getChildAt(i), depth - 1);
                if (found) return found;
            }
            return null;
        }
        private static function show(root:DisplayObject):void {
            try {
                lastRootType = getQualifiedClassName(root);
                var ui:Object = findUI(root, 4);
                lastUIType = ui ? getQualifiedClassName(ui) : '';
                if (ui && getQualifiedClassName(ui) == "com.tencent.morefun.naruto.plugin.ui.tooltip::NinjiaItemTooltipUI") {
                    showBeast(root, ui, true); return;
                }
                if (ui && getQualifiedClassName(ui) == "com.tencent.morefun.naruto.plugin.ui.tooltip::BeastFragmentTooltipUI") {
                    showBeast(root, ui); return;
                }
                if (!ui || !ui.descriptionText || !ui.icon || ui.icon.numChildren < 1) return;
                var icon:Object = ui.icon.getChildAt(0);
                var tips:Class = cls("com.tencent.morefun.naruto.plugin.ui.tips.TipsManager");
                var item:Object = tips["singleton"].getTipsData(icon.bg);
                var isFashion:Boolean = getQualifiedClassName(ui) == "com.tencent.morefun.naruto.plugin.ui.tooltip::CommonItemTooltipUI";
                if (!item || (isFashion ? !fashionConfig(item.id) : !item.val2)) return;
                restore();
                currentUI = ui; currentRoot = root; currentItem = item; fashion = isFashion; beast = false;
                original = {html:ui.descriptionText.htmlText, height:ui.descriptionText.height, width:ui.descriptionText.width,
                    extraY:ui.extraDescriptionText.y, priceY:ui.price.y, bgW:ui.bg.width, bgH:ui.bg.height,
                    idW:ui.idText.width, rightX:ui.texture_right.x, rightY:ui.texture_right.y, wrap:ui.descriptionText.wordWrap};
                update();
            } catch (error:Error) { lastError = error.toString(); }
        }
        private static function restore():void {
            if (footer && footer.parent) footer.parent.removeChild(footer);
            footer = null;
            if (!currentUI || !original) return;
            try {
                if (beast) {
                    var text:Object = fragmentBar().txt;
                    if (original.decorated && text.text == original.decoratedText) text.htmlText = original.beastHtml;
                    original.decorated = false;
                    text.width = original.textWidth;
                    text.wordWrap = original.textWrap;
                    currentUI.bg.width = original.bgW;
                    currentUI.texture_right.x = original.rightX;
                    return;
                }
                currentUI.descriptionText.wordWrap = original.wrap;
                currentUI.descriptionText.width = original.width;
                currentUI.descriptionText.htmlText = original.html;
                currentUI.extraDescriptionText.y = original.extraY; currentUI.price.y = original.priceY;
                currentUI.bg.width = original.bgW; currentUI.bg.height = original.bgH;
                currentUI.idText.width = original.idW; currentUI.texture_right.x = original.rightX;
                currentUI.texture_right.y = original.rightY;
            } catch (error:Error) {}
        }
        private static function changed(event:Event):void {
            if (event.currentTarget === bagModel) { fashionDirty = true; fashionAttempted = false; }
            if (enabled && currentUI && currentRoot && currentRoot.stage) update();
        }
        private static function stopBeastWait():void {
            if (beastWait) beastWait.removeEventListener(Event.ENTER_FRAME, beastFrame);
            beastWait = null;
        }
        private static function beastFrame(event:Event):void {
            if (!enabled || !beast || !currentRoot || !currentRoot.stage || getTimer() >= beastDeadline) {
                stopBeastWait(); return;
            }
            if (updateBeast()) stopBeastWait();
        }
        private static function fragmentBar():Object {
            if (ninjaFragment) return currentUI.cardtips;
            return currentUI.bottomBar;
        }
        private static function cardForTip(value:Object, ui:Object):Object {
            if (!value) return null;
            var conf:Class = cls("bag.conf.BagItemConf");
            var cardClass:Class = cls("bag.data.CardItemData");
            var id:uint;
            if (value is Number || value is String) id = uint(value);
            else if ("id" in value) id = uint(value.id);
            if (!id) return null;
            var card:Object = conf["findDataById"](id);
            if (!(card is cardClass) || card.cardFragmentNum <= 0) return null;
            if (String(card.name || '') + String(card.title || '') + '碎片' != ui.nameText.text) return null;
            return card;
        }
        private static function ninjaTipItem(root:DisplayObject, ui:Object):Object {
            beastState = "ninja-types";
            var tips:Class = cls("com.tencent.morefun.naruto.plugin.ui.tips.TipsManager");
            var manager:Class = cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
            beastState = "ninja-stage";
            try {
              var stage:Object = manager["singleton"].stage;
              if (stage) {
                beastState = "ninja-hit-test";
                var objects:Array = stage.getObjectsUnderPoint(new Point(stage.mouseX, stage.mouseY));
                for each (var display:DisplayObject in objects) {
                    var current:DisplayObject = display;
                    for (var depth:int = 0; current && depth < 12; depth++) {
                        beastState = "ninja-binding";
                        var card:Object = cardForTip(tips["singleton"].getTipsData(current), ui);
                        if (card) return card;
                        current = current.parent;
                    }
                }
              }
            } catch (unavailable:Error) {}
            // Some presenters open a tooltip without a live mouse binding.
            // Accept an exact, unique configured name; ambiguous matches stay native.
            beastState = "ninja-config";
            var libs:Class = cls("cfgData.CFGDataLibs");
            var enums:Class = cls("cfgData.CFGDataEnum");
            var rows:Object = libs["getAllData"](enums["ENUM_CardItemCFG"]);
            var found:Object;
            for each (var row:Object in rows) {
                var match:Object = cardForTip(row, ui);
                if (match) { if (found && found.id != match.id) return null; found = match; }
            }
            return found;
        }
        private static function showBeast(root:DisplayObject, ui:Object, isNinja:Boolean = false):void {
            beastState = "read-data";
            var item:Object;
            // BagItemTooltip is a data-less outer wrapper. Read the nearest
            // detail tooltip that owns this UI, rather than the layer child.
            var owner:DisplayObject = ui.parent;
            if (isNinja) item = ninjaTipItem(root, ui);
            while (!isNinja && owner) {
                try {
                    var view:Object = owner;
                    var candidate:Object = view.data;
                    if (candidate && candidate.id && candidate.beastId && candidate.beastFragmentNum > 0) {
                        item = candidate; break;
                    }
                } catch (missing:Error) {}
                if (owner === root) break;
                owner = owner.parent;
            }
            var bar:Object;
            if (isNinja) bar = ui.cardtips;
            else bar = ui.bottomBar;
            if (!item || !bar || !bar.txt) {
                beastState = "missing-data"; return;
            }
            stopBeastWait();
            restore();
            currentUI = ui; currentRoot = root; currentItem = item; fashion = false; beast = true; ninjaFragment = isNinja;
            original = {bgW:ui.bg.width, rightX:ui.texture_right.x, textWidth:bar.txt.width,
                textWrap:bar.txt.wordWrap, decorated:false};
            if (!updateBeast()) {
                // The original tooltip fills this label asynchronously. Observe
                // only this visible tooltip until the label is ready (max 10s).
                beastWait = ui; beastDeadline = getTimer() + 10000;
                beastWait.addEventListener(Event.ENTER_FRAME, beastFrame, false, 0, true);
            }
        }
        private static function updateBeast():Boolean {
            if (!currentUI || !original || !bagModel) { beastState = "missing-model"; return false; }
            try {
                restore();
                var bar:Object = fragmentBar();
                var text:Object = bar.txt;
                beastLabel = String(text.text);
                if (!bar.visible || !text.text) { beastState = "waiting-label"; return false; }
                var constants:Class = cls("com.tencent.morefun.naruto.plugin.exui.tooltip.TooltipConst");
                var replacer:Class = cls("com.tencent.morefun.naruto.util.StrReplacer");
                var need:int;
                var expected:String;
                if (ninjaFragment) {
                    need = int(currentItem.cardFragmentNum);
                    expected = '收集' + need + '个碎片可招募此忍者';
                    // The native tooltip requests the full ninja list. Wait for
                    // that result instead of decorating an asset placeholder.
                    if (!ninjaModel || !ninjaModel.bag.available || !ninjaModel.storage.available) {
                        beastState = "waiting-native-ninjas"; return false;
                    }
                } else {
                    need = int(currentItem.beastFragmentNum);
                    expected = replacer["replace"](constants["BEAST_FRAGMENT_TEXT"], [need, currentItem.name]);
                }
                // The native label is authoritative: owned and unknown states stay untouched.
                if (String(text.text).replace(/\s/g, '') != expected.replace(/\s/g, '')) { beastState = "different-label:" + expected; return true; }
                var count:Number = bagModel.getTotalItemNumById(currentItem.id);
                if (!isFinite(count) || count < 0 || count != Math.floor(count)) { beastState = "invalid-count"; return true; }
                original.beastHtml = text.htmlText;
                text.wordWrap = false;
                var html:String = original.beastHtml;
                var suffix:String = ' <font color="#5FD36B">(' + count + '/' + need + ')</font>';
                var closing:int = html.toUpperCase().lastIndexOf('</P>');
                if (closing >= 0) text.htmlText = html.substr(0, closing) + suffix + html.substr(closing);
                else text.htmlText = html + suffix;
                original.decoratedText = text.text; original.decorated = true;
                beastState = "decorated";
                text.width = Math.max(original.textWidth, text.textWidth + 6);
                currentUI.bg.width = Math.max(original.bgW, bar.x + text.x + text.width + 18);
                currentUI.texture_right.x = original.rightX + currentUI.bg.width - original.bgW;
                if (currentRoot.stage) currentRoot.x = Math.max(0, Math.min(currentRoot.x, currentRoot.stage.stageWidth - currentRoot.width));
                return true;
            } catch (error:Error) { lastError = error.toString(); beastState = "update-error"; restore(); return true; }
        }
        private static function fashionConfig(id:uint):Object {
            var libs:Class = cls("cfgData.CFGDataLibs");
            var enums:Class = cls("cfgData.CFGDataEnum");
            var rows:Object = libs["getAllData"](enums["ENUM_FashionConfigCFG"]);
            var application:Class = cls("base.ApplicationData");
            var career:int = int(application["singleton"].selfInfo.professions);
            var fallback:Object;
            for each (var row:Object in rows) if (row.composeItemId == id && row.composeItemNum > 0) {
                if (row.career == 0 || row.career == career) return row;
                if (!fallback) fallback = row;
            }
            return fallback;
        }
        private static function fashionModel():Object {
            var application:Class = cls("base.ApplicationData");
            var plugins:Class = cls("def.PluginDef");
            return application["singleton"].getModel(plugins["TABARD"]);
        }
        private static function clearFashionRequest():void {
            if (fashionRequest && fashionListener != null) {
                fashionRequest.removeEventListener(requestFinish, fashionListener);
                fashionRequest.removeEventListener(requestFail, fashionListener);
            }
            fashionRequest = null; fashionListener = null;
        }
        private static function ensureFashion():Boolean {
            var model:Object = fashionModel();
            if (!fashionDirty && model && model.fashionList != null && model.chipList != null) return true;
            if (fashionRequest || fashionAttempted) return false;
            fashionAttempted = true;
            var events:Class = cls("com.tencent.morefun.framework.base.CommandEvent");
            requestFinish = events["FINISH"]; requestFail = events["FAILD"];
            try {
                var command:Class = cls("com.tencent.morefun.naruto.plugin.tabard.command.GetFashionInfoCmd");
                fashionRequest = new command();
            } catch (missing:Error) {
                // Public command loads the fashion plugin if it has not been used yet.
                var check:Class = cls("tabard.command.CheckHasFashionCmd");
                fashionRequest = new check(); fashionRequest.suipianId = currentItem.id;
            }
            fashionListener = function(event:Object):void {
                var success:Boolean = event.type == requestFinish;
                clearFashionRequest();
                if (success) {
                    fashionDirty = false;
                    var loaded:Object = fashionModel();
                    if (loaded && loaded.fashionList != null && loaded.chipList != null) fashionAttempted = false;
                }
                if (success && enabled && currentRoot && currentRoot.stage) update();
            };
            fashionRequest.addEventListener(requestFinish, fashionListener);
            fashionRequest.addEventListener(requestFail, fashionListener);
            fashionRequest.call();
            return false;
        }
        private static function updateFashion():void {
            if (!ensureFashion()) { restore(); return; }
            var cfg:Object = fashionConfig(currentItem.id);
            if (!cfg) return;
            var model:Object = fashionModel();
            var owned:Boolean = model.getProtoFashionInfo(cfg.id) != null;
            var count:Number = model.getChipNum(currentItem.id);
            if (!isFinite(count) || count < 0 || count != Math.floor(count)) return;
            restore();
            footer = new TextField(); footer.name = "easyFashionFragmentDetails";
            footer.mouseEnabled = false; footer.multiline = false; footer.wordWrap = false;
            footer.defaultTextFormat = currentUI.descriptionText.getTextFormat();
            footer.autoSize = TextFieldAutoSize.NONE;
            footer.x = currentUI.descriptionText.x; footer.y = original.bgH - 17;
            footer.width = Math.max(100, original.bgW - footer.x - 20);
            footer.htmlText = owned ? '<font color="#5FD36B">已经拥有</font>' :
                '<font color="#FFFFFF">未获得</font> <font color="#5FD36B">(' + count + '/' + cfg.composeItemNum + ')</font>';
            currentUI.addChild(footer);
            footer.height = 24;
            currentUI.bg.height = Number(original.bgH) + 24;
            currentUI.texture_right.y = original.rightY + currentUI.bg.height - original.bgH;
            if (currentRoot.stage) currentRoot.y = Math.max(0, Math.min(currentRoot.y, currentRoot.stage.stageHeight - currentRoot.height));
        }
        private static function clearRequest():void {
            if (request && requestListener != null) {
                request.removeEventListener(requestFinish, requestListener); request.removeEventListener(requestFail, requestListener);
            }
            request = null; requestListener = null;
        }
        private static function ensureNinjas():Boolean {
            if (ninjaModel && ninjaModel.bag.available && ninjaModel.storage.available) return true;
            if (attempted || request) return false;
            attempted = true;
            var command:Class = cls("ninja.command.RequestNinjaListCommand");
            var events:Class = cls("com.tencent.morefun.framework.base.CommandEvent");
            requestFinish = events["FINISH"]; requestFail = events["FAILD"];
            request = new command(1, true);
            requestListener = function(event:Object):void {
                clearRequest();
                if (enabled && currentRoot && currentRoot.stage) update();
            };
            request.addEventListener(requestFinish, requestListener); request.addEventListener(requestFail, requestListener);
            request.call();
            return false;
        }
        private static function loadStarDetails(ninjas:Array):void {
            if (request || !ninjas.length) return;
            var sequences:Array = [];
            var targets:Array = [];
            for each (var ninja:Object in ninjas) {
                if (ninja.sequence > 0 && detailAttempts[ninja] !== ninja.starLevel) {
                    detailAttempts[ninja] = ninja.starLevel;
                    sequences.push(ninja.sequence); targets.push(ninja);
                }
            }
            if (!sequences.length) return;
            var command:Class = cls("ninja.command.RequestNinjaDetailCommand");
            var events:Class = cls("com.tencent.morefun.framework.base.CommandEvent");
            requestFinish = events["FINISH"]; requestFail = events["FAILD"];
            request = new command(sequences);
            var pending:Object = request;
            requestListener = function(event:Object):void {
                if (event.type == requestFinish && pending.ninjaInfos) {
                    for each (var result:Object in pending.ninjaInfos) {
                        for each (var target:Object in targets) {
                            if (result.sequence == target.sequence && result.id == target.id && result.starLevel == target.starLevel) detailResults[target] = result;
                        }
                    }
                }
                clearRequest();
                if (enabled && currentRoot && currentRoot.stage) update();
            };
            request.addEventListener(requestFinish, requestListener); request.addEventListener(requestFail, requestListener);
            request.call();
        }
        private static function update():void {
            if (!enabled || !currentUI || !currentItem || !original) return;
            try {
                bindModels();
                if (beast) { updateBeast(); return; }
                if (fashion) { updateFashion(); return; }
                if (!ensureNinjas() || !bagModel) return;
                var command:Class = cls("reward.cmd.GetRewardCfgCommand");
                var query:Object = new command(uint(currentItem.val2)); query.call();
                var reward:Object = query.cfg;
                if (!reward || reward.randomType == 4) return;
                var byFragment:Object = {};
                var config:Class = cls("user.data.NinjaInfoConfig");
                for each (var ninja:Object in ninjaModel.list) {
                    var cfg:Object = config["getNinjaCfgInfo"](ninja.id);
                    if (cfg && cfg.risingStarTatter > 0) {
                        var previous:Object = byFragment[cfg.risingStarTatter];
                        if (!previous || ninja.starLevel > previous.starLevel) byFragment[cfg.risingStarTatter] = ninja;
                    }
                }
                var bag:Class = cls("bag.utils.BagUtils");
                var constants:Class = cls("com.tencent.morefun.naruto.plugin.exui.tooltip.TooltipConst");
                var html:String = '<b><font color="#' + uint(constants["COLOR_REWARD_PACKAGE_DESCRIPTION"]).toString(16) + '">' + (currentItem.description || '') + '</font></b>';
                if (currentItem.description) html += '<br>';
                var touched:Boolean = false;
                var missingDetails:Array = [];
                var groups:Array = [reward.items, currentItem.showRandomItems == 0 ? null : reward.randomItems];
                for (var g:int = 0; g < groups.length; g++) {
                    var rows:Object = groups[g];
                    if (!rows || !rows.length) continue;
                    if (g == 0) html += constants["MUST_DROP"] + '<br>';
                    else { if (reward.items && reward.items.length) html += '<br>'; if (!bag["isSelGift"](currentItem.id)) html += constants["RANDOM_DROP"] + '<br>'; }
                    for each (var row:Object in rows) {
                        if (!row.itemId || row.num <= 0) continue;
                        var conf:Class = cls("bag.conf.BagItemConf");
                        var card:Object = conf["findDataById"](row.itemId);
                        var cardClass:Class = cls("bag.data.CardItemData");
                        var name:String = bag["getColoredItemName"](row.itemId, (card is cardClass || bag["isBeastFragment"](row.itemId)) ? '碎片' : '');
                        if (card is cardClass && card.isFragment) {
                            var owned:Object = byFragment[row.itemId];
                            if (owned && detailResults[owned] && detailResults[owned].starLevel == owned.starLevel) owned = detailResults[owned];
                            // NinjaInfo.starLevel is zero-based: 0 is one star,
                            // MAX_STAR_LEVEL (4) is five stars with no next upgrade.
                            var stars:int = owned ? int(owned.starLevel) + 1 : 0;
                            var need:Number = owned ? (stars == 5 ? 0 : owned.starUpgradeInfo ? owned.starUpgradeInfo.needPieceNum : NaN) : card.cardFragmentNum;
                            if (owned && stars < 5 && (!isFinite(need) || need <= 0) && missingDetails.indexOf(owned) < 0) missingDetails.push(owned);
                            var detail:String = format(String(card.name || '') + String(card.title || '') + '碎片', owned != null, stars, bagModel.getTotalItemNumById(row.itemId), need);
                            if (detail) { name = detail; touched = true; }
                        }
                        var replacer:Class = cls("com.tencent.morefun.naruto.util.StrReplacer");
                        html += replacer["replace"](constants["ITEM_NAME_WITH_NUM"], [name, row.num]) + '<br>';
                    }
                }
                loadStarDetails(missingDetails);
                if (!touched) return;
                restore();
                currentUI.descriptionText.htmlText = html;
                var delta:Number = currentUI.descriptionText.height - original.height;
                currentUI.extraDescriptionText.y = original.extraY + delta;
                currentUI.price.y = original.priceY + delta;
                var width:Number = Math.max(original.bgW, currentUI.descriptionText.x + currentUI.descriptionText.textWidth + 30);
                currentUI.bg.width = width; currentUI.bg.height = original.bgH + delta;
                currentUI.idText.width = width - 30 - currentUI.idText.x;
                currentUI.texture_right.x = width - currentUI.texture_right.width - 10;
                currentUI.texture_right.y = original.rightY + delta;
                if (currentRoot.stage) {
                    currentRoot.x = Math.max(0, Math.min(currentRoot.x, currentRoot.stage.stageWidth - currentRoot.width));
                    currentRoot.y = Math.max(0, Math.min(currentRoot.y, currentRoot.stage.stageHeight - currentRoot.height));
                }
            } catch (error:Error) { restore(); }
        }
    }
}
