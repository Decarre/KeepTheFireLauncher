package {
    import flash.display.DisplayObject;
    import flash.display.Sprite;
    import flash.events.Event;
    import flash.events.MouseEvent;
    import flash.net.SharedObject;
    import flash.text.TextField;
    import flash.text.TextFieldType;
    import flash.text.TextFormat;
    import flash.utils.clearTimeout;
    import flash.utils.getDefinitionByName;
    import flash.utils.setTimeout;

    public class EasyMissionCards {
        private static const PACKAGE:String="com.tencent.morefun.naruto.plugin.operatingActivity.activitys.christmas.";
        private static const FRIENDS_PER_PAGE:int=7;
        private static const CARD_LIST_LIMIT:int=10;
        private static var pending:EasyMissionCards;
        private var panel:Sprite;
        private var bar:Sprite;
        private var model:Object;
        private var status:TextField;
        private var picker:Sprite;
        private var friendPage:int=0;
        private var pickerLabel:TextField;
        private var friendSearch:TextField;
        private var friend:Object;
        private var mode:String="";
        private var operation:String;
        private var command:Object;
        private var timeout:uint;
        private var countBefore:int;
        private var taken:int;
        private var removed:int;
        private var sent:int;
        private var filtering:Boolean;
        private var removedInRound:Boolean;
        private var catalog:Object;
        private var selection:Object;
        private var draft:Object;
        private var rules:Sprite;
        private var rulesGroup:int;
        private var rulesPage:int;
        private static const GROUP_NAMES:Object={
            1:"直接完成",2:"排位战",3:"竞技场",5:"挖宝",6:"押镖与被劫",7:"助人任务",
            8:"火影问答",9:"通缉任务",10:"副本",11:"神秘洞穴",12:"购物",
            13:"充值",14:"不许坑我",15:"好友任务",16:"生存演习"
        };
        private static const SURVIVAL_POINTS:Object={16001:70,16002:120,16003:170};
        private static const PRIORITY_GROUPS:Array=[1,16,9];
        private static const DEFAULT_TASKS:Array=[
            1000,16001,16002,16003,9000,9001,9002,8000,
            2000,2001,2002,3000,3001,3002,5000,5001,5002
        ];

        public static function install():void {}
        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        public static function attach(panel:Sprite, content:Object):void {
            try { new EasyMissionCards(panel,content); } catch(error:Error) {}
        }
        public static function reply(response:Object):void {
            if(pending && response && response.clientData===pending.command) pending.receive(response);
        }
        public static function consumeFull(response:Object):Boolean {
            if(!pending || !response || response.clientData!==pending.command || pending.mode!="cycle" ||
                pending.operation!="claim" || response.error==0 || !isFull(String(response.errorStr))) return false;
            pending.receive(response,true);
            return true;
        }
        private static function isFull(message:String):Boolean {
            if(/今日|每天|每日|领取次数|完成次数/.test(message)) return false;
            return /最多只能领取\s*(?:10|十)\s*[个张]任务(?:卡)?/.test(message) ||
                /(?:任务卡|任务|列表|栏位|卡槽).{0,8}(?:已满|满了|(?:达到|已达|超过|超出)上限)|(?:达到|已达|超过|超出).{0,10}(?:任务卡|列表|栏位|卡槽|任务数量).{0,8}(?:上限|限制)|任务卡.{0,8}(?:空间|位置|栏位|卡槽)不足/.test(message);
        }

        public function EasyMissionCards(view:Sprite, content:Object) {
            panel=view;
            model=cls(PACKAGE+"ChristmasModel")["getIns"]();
            bar=new Sprite();
            bar.x=16;
            bar.y=content.linklb.y-18;
            bar.graphics.beginFill(0x382315,0.95);
            bar.graphics.drawRoundRect(0,0,552,57,8,8);
            bar.graphics.endFill();
            button(6, "领取任务", function():void { start("claim"); });
            button(100, "筛选逻辑", showRules);
            button(194, "一键领取筛选", function():void { start("cycle"); },113);
            button(452, "全部赠送", function():void { start("send"); });
            status=label(9,34,533,"");
            var select:Sprite=new Sprite();
            select.x=310;
            select.y=4;
            select.graphics.beginFill(0x241a13);
            select.graphics.drawRoundRect(0,0,138,26,6,6);
            select.graphics.endFill();
            select.buttonMode=true;
            pickerLabel=label(5,3,112,"选择好友");
            select.addChild(pickerLabel);
            friendSearch=label(5,3,112,"");
            friendSearch.type=TextFieldType.INPUT;
            friendSearch.mouseEnabled=true;
            friendSearch.selectable=true;
            friendSearch.visible=false;
            friendSearch.maxChars=40;
            friendSearch.addEventListener(Event.CHANGE,function(event:Event):void { showFriends(0); });
            select.addChild(friendSearch);
            select.addChild(label(117,3,21,"▾"));
            select.addEventListener(MouseEvent.CLICK,toggleFriends);
            bar.addChild(select);
            picker=new Sprite();
            picker.x=310;
            picker.visible=false;
            picker.addEventListener(MouseEvent.MOUSE_WHEEL,function(event:MouseEvent):void {
                event.stopPropagation();
                showFriends(friendPage+(event.delta<0 ? 1 : -1));
            });
            bar.addChild(picker);
            rules=new Sprite();
            rules.x=100;
            rules.visible=false;
            rules.addEventListener(MouseEvent.MOUSE_WHEEL,function(event:MouseEvent):void {
                event.stopPropagation();
                rulesPage+=event.delta<0 ? 1 : -1;
                renderRules();
            });
            bar.addChild(rules);
            content.addChild(bar);
            panel.addEventListener(Event.REMOVED_FROM_STAGE,closed);
            panel.addEventListener(MouseEvent.CLICK,blockCardClick,true);
        }
        private function label(x:int,y:int,width:int,value:String):TextField {
            var field:TextField=new TextField();
            field.defaultTextFormat=new TextFormat("Microsoft YaHei",13,0xffe6ad,true);
            field.x=x; field.y=y; field.width=width; field.height=22;
            field.selectable=false; field.mouseEnabled=false; field.text=value;
            bar.addChild(field);
            return field;
        }
        private function button(x:int,title:String,click:Function,width:int=89):void {
            var Skin:Class=cls("christmas.ChristmasTaskItemUI");
            var skin:Object=new Skin();
            var control:Object=skin.goBtn;
            control.x=x; control.y=4; control.width=width;
            control.label=title;
            control.addEventListener(MouseEvent.CLICK,function(event:MouseEvent):void { click(); });
            bar.addChild(control as DisplayObject);
        }
        private function toggleFriends(event:MouseEvent):void {
            if(mode || rules.visible || event.target===friendSearch) return;
            if(picker.visible) { hideFriends(); return; }
            friendSearch.text="";
            showFriends(0);
            pickerLabel.visible=false;
            friendSearch.visible=true;
            picker.visible=true;
            if(panel.stage) panel.stage.focus=friendSearch;
        }
        private function hideFriends():void {
            if(panel.stage && panel.stage.focus===friendSearch) panel.stage.focus=null;
            picker.visible=false;
            friendSearch.visible=false;
            pickerLabel.visible=true;
        }
        private function showFriends(page:int):void {
            var query:String=friendSearch.text.replace(/^\s+|\s+$/g,"").toLowerCase();
            var friends:Array=[];
            for each(var entry:Object in model.friArr) {
                if(entry && (!query || friendName(entry).toLowerCase().indexOf(query)>=0 ||
                    String(entry.name).toLowerCase().indexOf(query)>=0)) friends.push(entry);
            }
            var pages:int=Math.max(1,Math.ceil(friends.length/FRIENDS_PER_PAGE));
            friendPage=int(Math.max(0,Math.min(page,pages-1)));
            var first:int=friendPage*FRIENDS_PER_PAGE;
            var visibleCount:int=Math.min(FRIENDS_PER_PAGE,friends.length-first);
            var height:int=Math.max(1,visibleCount)*23+(pages>1 ? 24 : 0)+4;
            picker.y=2-height;
            picker.graphics.clear();
            picker.graphics.beginFill(0x221a13);
            picker.graphics.drawRoundRect(0,0,230,height,6,6);
            picker.graphics.endFill();
            while(picker.numChildren) picker.removeChildAt(0);
            for(var i:int=0;i<visibleCount;i++) addFriendRow(friends[first+i],i*23);
            if(!visibleCount) picker.addChild(label(8,3,205,query ? "没有匹配的好友" : "没有可选好友"));
            if(pages>1) {
                if(friendPage>0) picker.addChild(pickerRow(4,visibleCount*23,64,"上一页",function():void { showFriends(friendPage-1); }));
                picker.addChild(label(93,visibleCount*23+3,60,(friendPage+1)+"/"+pages));
                if(friendPage+1<pages) picker.addChild(pickerRow(160,visibleCount*23,66,"下一页",function():void { showFriends(friendPage+1); }));
            }
        }
        private function addFriendRow(entry:Object,y:int):void {
            picker.addChild(pickerRow(4,y,222,"Lv"+entry.level+" "+friendName(entry),function():void {
                friend=entry;
                pickerLabel.text=friendName(entry);
                hideFriends();
            }));
        }
        private function pickerRow(x:int,y:int,width:int,title:String,choose:Function):Sprite {
            var row:Sprite=new Sprite();
            row.x=x;
            row.y=y;
            row.graphics.beginFill(0x4f3927);
            row.graphics.drawRect(0,1,width,21);
            row.graphics.endFill();
            row.buttonMode=true;
            row.addChild(label(5,2,width-8,title));
            row.addEventListener(MouseEvent.CLICK,function(event:MouseEvent):void { choose(); });
            return row;
        }
        private function friendName(entry:Object):String {
            return cls("utils.PlayerNameUtil")["standardlizeName"](entry.playerKey,entry.name);
        }
        private function loadRules():Boolean {
            if(catalog) return true;
            try {
                var kind:Object=cls("cfgData.CFGDataEnum")["ENUM_ChristmasTaskCFG"];
                var rows:Object=cls("cfgData.CFGDataLibs")["getAllData"](kind);
                var indexed:Object={};
                var count:int=0;
                for each(var row:Object in rows) {
                    if(!row || !row.id || !row.name) continue;
                    indexed[row.id]=row;
                    count++;
                }
                if(!count) return false;
                catalog=indexed;
            } catch(error:Error) { return false; }
            selection={};
            var saved:Object;
            try { saved=SharedObject.getLocal("EasyLauncherMissionCards").data.selection; }
            catch(error:Error) {}
            for each(var task:Object in catalog) {
                var id:int=task.id;
                if(saved && saved[id]===true) selection[id]=true;
            }
            if(!hasSelection(selection)) selection=defaultSelection();
            return true;
        }
        private function defaultSelection():Object {
            var defaults:Object={};
            for each(var id:int in DEFAULT_TASKS) if(id in catalog) defaults[id]=true;
            return defaults;
        }
        private function hasSelection(values:Object):Boolean {
            for each(var value:* in values) if(value===true) return true;
            return false;
        }
        private function showRules():void {
            if(mode || pending) { status.text="请先停止当前操作"; return; }
            if(!loadRules()) { status.text="无法读取任务卡目录"; return; }
            hideFriends();
            draft={};
            for(var id:String in selection) draft[id]=selection[id];
            rulesGroup=-1;
            rulesPage=0;
            renderRules();
            rules.visible=true;
        }
        private function renderRules():void {
            while(rules.numChildren) rules.removeChildAt(0);
            var entries:Array=[];
            var groups:Object={};
            for each(var task:Object in catalog) {
                var group:int=int(task.id/1000);
                groups[group]=true;
                if(group==rulesGroup) entries.push(task.id);
            }
            if(rulesGroup<0) for(var key:String in groups) entries.push(int(key));
            entries.sort(Array.NUMERIC);
            if(rulesGroup<0) {
                for(var priority:int=PRIORITY_GROUPS.length-1;priority>=0;priority--) {
                    var index:int=entries.indexOf(PRIORITY_GROUPS[priority]);
                    if(index>=0) entries.unshift(entries.splice(index,1)[0]);
                }
            }
            var pages:int=Math.max(1,Math.ceil(entries.length/FRIENDS_PER_PAGE));
            rulesPage=int(Math.max(0,Math.min(rulesPage,pages-1)));
            var first:int=rulesPage*FRIENDS_PER_PAGE;
            var count:int=Math.min(FRIENDS_PER_PAGE,entries.length-first);
            var height:int=78+count*23;
            rules.y=2-height;
            rules.graphics.clear();
            rules.graphics.beginFill(0x221a13);
            rules.graphics.drawRoundRect(0,0,392,height,8,8);
            rules.graphics.endFill();
            var title:String=rulesGroup<0 ? "筛选逻辑 · 勾选要保留的任务" : groupName(rulesGroup);
            rules.addChild(label(10,6,270,title));
            rules.addChild(pickerRow(296,4,88,"恢复默认",function():void { draft=defaultSelection(); renderRules(); }));
            for(var i:int=0;i<count;i++) addRuleRow(entries[first+i],32+i*23);
            if(rulesPage>0) rules.addChild(pickerRow(8,height-42,65,"上一页",function():void { rulesPage--; renderRules(); }));
            if(rulesPage+1<pages) rules.addChild(pickerRow(78,height-42,65,"下一页",function():void { rulesPage++; renderRules(); }));
            rules.addChild(label(151,height-40,60,(rulesPage+1)+"/"+pages));
            if(rulesGroup>=0) rules.addChild(pickerRow(212,height-42,48,"返回",function():void { rulesGroup=-1; rulesPage=0; renderRules(); }));
            rules.addChild(pickerRow(266,height-42,53,"取消",function():void { rules.visible=false; }));
            rules.addChild(pickerRow(326,height-42,58,"保存",saveRules));
        }
        private function groupName(group:int):String { return GROUP_NAMES[group] || "其他任务 "+group; }
        private function addRuleRow(id:int,y:int):void {
            if(rulesGroup<0) {
                var total:int=0;
                var selected:int=0;
                for each(var task:Object in catalog) if(int(task.id/1000)==id) {
                    total++;
                    if(draft[task.id]===true) selected++;
                }
                rules.addChild(pickerRow(8,y,376,groupName(id)+"  ·  已选 "+selected+"/"+total+"  ›",function():void {
                    rulesGroup=id;
                    rulesPage=0;
                    renderRules();
                }));
                return;
            }
            var title:String=id==1000 ? "喜从天降 · 可直接完成" : catalog[id].name;
            if(id in SURVIVAL_POINTS) title+=" · "+SURVIVAL_POINTS[id]+" 分";
            rules.addChild(pickerRow(8,y,376,(draft[id]===true ? "[✓]  " : "[  ]  ")+title,function():void {
                draft[id]=draft[id]!==true;
                renderRules();
            }));
        }
        private function saveRules():void {
            if(!hasSelection(draft)) { status.text="至少勾选一种要保留的任务卡"; return; }
            selection=draft;
            rules.visible=false;
            status.text="筛选逻辑已保存";
            try {
                var storage:SharedObject=SharedObject.getLocal("EasyLauncherMissionCards");
                storage.data.selection=selection;
                storage.flush();
            } catch(error:Error) { status.text="筛选逻辑已应用到当前游戏"; }
        }
        private function closed(event:Event):void {
            if(event.target!==panel) return;
            mode="";
            hideFriends();
            rules.visible=false;
        }
        private function blockCardClick(event:MouseEvent):void {
            if((mode && !bar.contains(event.target as DisplayObject)) ||
                (rules.visible && !rules.contains(event.target as DisplayObject))) event.stopImmediatePropagation();
        }
        private function start(action:String):void {
            if(mode=="cycle" && action=="cycle") { finish("已停止连续领取和筛选"); return; }
            if(pending || mode) { status.text="上一项操作正在处理"; return; }
            if(!panel.stage || !model.taskInfo) { status.text="正在读取任务卡"; return; }
            if(action=="send" && !friend) { status.text="请先选择好友"; return; }
            if(action=="claim") { begin(action); return; }
            if(action=="cycle" && (!loadRules() || !hasSelection(selection))) { status.text="请先设置筛选逻辑"; return; }
            hideFriends();
            var text:String=action=="send" ? "确定把当前可赠送的任务卡全部送给「"+friendName(friend)+"」？" :
                "按已保存的筛选逻辑保留任务卡。每删除一张扣 5000 铜币。连续领取时可再点一次按钮停止。继续吗？";
            var Dialog:Class=cls("ui.command.ShowTextBoxCommand");
            var flags:Class=cls("def.BoxFlagDef");
            var yes:int=flags["OK"];
            var selected:Object=friend;
            var confirm:Object=new Dialog(text,yes|flags["CANCEL"],true,null,function(choice:int,...ignored):void {
                if(choice==yes && panel.stage && !pending && !mode && friend===selected) begin(action);
            });
            confirm.call();
        }
        private function begin(action:String):void {
            mode=action;
            taken=removed=sent=0;
            removedInRound=false;
            filtering=false;
            advance();
        }
        private function cards():Array { return model.taskInfo as Array; }
        private function startFiltering():void {
            filtering=true;
            removedInRound=false;
        }
        private function shouldRemove(task:Object):Boolean {
            return task && (task.status==0 || task.status==1) && task.id in catalog && selection[task.id]!==true;
        }
        private function advance():void {
            if(!mode || !panel.stage) return;
            var list:Array=cards();
            if(!list) { finish("无法读取任务卡"); return; }
            try {
                if(mode=="send") {
                    for each(var gift:Object in list) {
                        if(gift.flag==0 && (gift.status==0 || gift.status==1)) {
                            send("send",new (cls(PACKAGE+"command.ZengSongTaskCommand"))(friend.playerKey,gift.index));
                            return;
                        }
                    }
                    finish("已赠送 "+sent+" 张任务卡");
                    return;
                }
                if(mode=="cycle" && !filtering && list.length>=CARD_LIST_LIMIT) startFiltering();
                if(filtering) {
                    for each(var task:Object in list) {
                        if(!shouldRemove(task)) continue;
                        send("delete",new (cls(PACKAGE+"command.DelteTaskCommand"))(task.index));
                        return;
                    }
                    if(!removedInRound || list.length>=CARD_LIST_LIMIT) { finish("列表已满，筛选完成"); return; }
                    filtering=false;
                }
                send("claim",new (cls("operatingActivity.command.GetChristCardCommand"))());
            } catch(error:Error) { release(); finish("无法执行任务卡操作"); }
        }
        private function send(kind:String,value:Object):void {
            operation=kind;
            command=value;
            countBefore=cards().length;
            status.text=kind=="claim" ? "正在领取任务卡…" : kind=="delete" ? "正在筛选任务卡…" : "正在赠送任务卡…";
            pending=this;
            timeout=setTimeout(function():void { release(); finish("等待游戏确认超时，请检查任务卡列表"); },10000);
            command.call();
        }
        private function release():void {
            clearTimeout(timeout);
            command=null;
            if(pending===this) pending=null;
        }
        private function receive(response:Object,full:Boolean=false):void {
            release();
            if(!mode || !panel.stage) return;
            var error:String=String(response.errorStr || "");
            if(response.error!=0) {
                if(full) {
                    startFiltering();
                } else {
                    finish(error || "游戏拒绝了操作");
                    return;
                }
            } else if(operation=="claim") {
                var received:int=int(response.serverMessage.taskCount);
                if(received<=0 || !cards() || cards().length<=countBefore) { finish("游戏未发放新任务卡"); return; }
                taken+=received;
                if(mode=="claim") { finish("领取完成"); return; }
            } else {
                if(!cards() || cards().length>=countBefore) { finish("任务卡列表未更新，请检查操作结果"); return; }
                if(operation=="delete") { removed++; removedInRound=true; }
                else sent++;
            }
            setTimeout(advance,250);
        }
        private function finish(message:String):void {
            status.text=message+(sent && mode=="send" && message.indexOf("已赠送")!=0 ? " · 已赠送 "+sent+" 张" :
                taken || removed ? " · 领取 "+taken+" 张 · 删除 "+removed+" 张" : "");
            mode="";
        }
    }
}
