package {
    import flash.display.Sprite;
    import flash.events.Event;
    import flash.events.MouseEvent;
    import flash.text.TextField;
    import flash.text.TextFormat;
    import flash.utils.getDefinitionByName;

    public class EasyFilteredPractice {
        private static const TITLE:String = "按收集属性修行";
        private static const TYPES:Array = ["HP", "ATTACK", "DEFENSE", "NINJA_ATTACK", "NINJA_DEFENSE"];
        private static const KEYS:Array = ["life", "attack", "defense", "ninjaAttack", "ninjaDefense"];
        private static const NAMES:Array = ["生命", "体术", "防御", "忍术", "抗性"];
        private static const PAGE_SIZE:int = 10;
        private static var section:Object;
        private static var entry:Object;
        private static var overlay:Sprite;
        private static var pane:Sprite;
        private static var list:TextField;
        private static var status:TextField;
        private static var tabs:Array;
        private static var runButton:Sprite;
        private static var previousButton:Sprite;
        private static var nextButton:Sprite;
        private static var matches:Array = [];
        private static var attribute:int;
        private static var page:int;
        private static var index:int;
        private static var lastLevel:int;
        private static var running:Boolean;
        private static var pending:Object;
        private static var done:Function;

        public static function install():void {}
        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function sprite():Sprite {
            var SpriteClass:Class = cls("flash.display.Sprite");
            return new SpriteClass() as Sprite;
        }

        public static function bind(anchor:Object, owner:Object):void {
            try {
                if (section !== owner || (entry && entry.parent !== anchor.parent)) {
                    if (entry) detach(null);
                    section = owner;
                }
                if (!anchor.visible) {
                    if (entry) entry.visible = false;
                    close(null);
                    return;
                }
                if (!entry) {
                    var ButtonLittle:Class = cls("naruto.component.controls.ButtonLittle");
                    entry = new ButtonLittle();
                    entry.label = TITLE;
                    entry.addEventListener(MouseEvent.CLICK,open);
                    entry.addEventListener(Event.REMOVED_FROM_STAGE, detach);
                    anchor.parent.addChild(entry);
                }
                entry.width = anchor.width;
                entry.height = anchor.height;
                entry.x = anchor.x - entry.width - 5;
                entry.y = anchor.y;
                entry.visible = true;
            } catch (error:Error) {}
        }

        private static function detach(event:Event):void {
            close(null);
            var button:Object=event ? event.currentTarget : entry;
            if(!button) return;
            button.removeEventListener(Event.REMOVED_FROM_STAGE,detach);
            button.removeEventListener(MouseEvent.CLICK,open);
            if(button.parent) button.parent.removeChild(button);
            button.dispose();
            if(entry===button){section=null;entry=null;}
        }

        private static function text(parent:Sprite, value:String, x:int, y:int, width:int, height:int, size:int=14):TextField {
            var field:TextField = new TextField();
            field.defaultTextFormat = new TextFormat("_sans", size, 0xF8EFDA);
            field.selectable = false;
            field.mouseEnabled = false;
            field.x=x; field.y=y; field.width=width; field.height=height;
            field.text=value;
            parent.addChild(field);
            return field;
        }

        private static function button(label:String, x:int, y:int, width:int, height:int, click:Function):Sprite {
            var control:Sprite=sprite();
            control.x=x; control.y=y;
            control.graphics.lineStyle(1,0x8B805E);
            control.graphics.beginFill(0x194B69);
            control.graphics.drawRoundRect(0,0,width,height,6,6);
            control.graphics.endFill();
            text(control,label,8,(height-20)/2,width-12,20);
            control.mouseChildren=false;
            control.buttonMode=true;
            control.addEventListener(MouseEvent.CLICK,click);
            return control;
        }

        private static function open(event:MouseEvent):void {
            if (overlay || !entry.stage) return;
            try {
                overlay=sprite(); pane=sprite(); overlay.addChild(pane);
                pane.graphics.lineStyle(1,0xBDA678);
                pane.graphics.beginFill(0x13283D);
                pane.graphics.drawRoundRect(0,0,500,370,12,12);
                pane.graphics.endFill();
                text(pane,TITLE,18,12,320,26,19);
                pane.addChild(button("关闭",425,12,54,26,close));
                tabs=[];
                for(var i:int=0;i<NAMES.length;i++) {
                    var tab:Sprite=button(i==1?"攻击（体术）":NAMES[i],18+i*94,49,86,26,select);
                    tabs.push(tab); pane.addChild(tab);
                }
                list=text(pane,"",18,87,458,208);
                list.multiline=true;
                status=text(pane,"",18,298,460,22);
                previousButton=button("上一页",18,331,67,26,changePage); pane.addChild(previousButton);
                nextButton=button("下一页",92,331,67,26,changePage); pane.addChild(nextButton);
                runButton=button("一键修行",356,331,123,26,toggle); pane.addChild(runButton);
                entry.stage.addChild(overlay);
                entry.stage.addEventListener(Event.RESIZE,resize);
                resize(null);
                attribute=0;
                filter();
            } catch(error:Error) { close(null); }
        }

        private static function resize(event:Event):void {
            var stage:Object=overlay.stage;
            overlay.graphics.clear();
            overlay.graphics.beginFill(0,0.52);
            overlay.graphics.drawRect(0,0,stage.stageWidth,stage.stageHeight);
            overlay.graphics.endFill();
            var scale:Number=Math.min(1,stage.stageWidth/520,stage.stageHeight/390);
            pane.scaleX=pane.scaleY=scale;
            pane.x=(stage.stageWidth-500*scale)/2;
            pane.y=(stage.stageHeight-370*scale)/2;
        }

        private static function close(event:MouseEvent):void {
            running=false;
            // Let an already submitted native command settle before another batch can start.
            if (overlay) {
                if(overlay.stage) overlay.stage.removeEventListener(Event.RESIZE,resize);
                if(overlay.parent) overlay.parent.removeChild(overlay);
            }
            overlay=null; pane=null; list=null; status=null; tabs=null; runButton=null;
            previousButton=null; nextButton=null; matches=[];
        }

        private static function select(event:MouseEvent):void {
            if(running) return;
            attribute=tabs.indexOf(event.currentTarget);
            filter();
        }

        private static function filter():void {
            matches=[]; page=0;
            var star:Class=cls("com.tencent.morefun.naruto.plugin.ninja.view.pages.strengthen.components.starUpgrade.StarUpgradePanelView");
            var all:Object=star["upgradeStarAttributeDic"];
            if(!all || !section.dataSource) { status.text="忍者数据尚未加载"; draw(); return; }
            var byId:Object={};
            for each(var config:Object in all) {
                if(config.ninjaId>0 && !byId[config.ninjaId]) byId[config.ninjaId]=config;
            }
            var seen:Object={};
            for each(var row:Object in section.dataSource) {
                if(!row || !row.recurited || !row.ninjaInfo) continue;
                var ninja:Object=row.ninjaInfo;
                var info:Object=ninja.starUpgradeInfo;
                var collection:Object=info ? all[info.pieceId] : null;
                if(!collection) collection=byId[ninja.id];
                if(!collection || (collection.getAttributeName(0)!=NAMES[attribute] && collection.getAttributeName(1)!=NAMES[attribute])) continue;
                var sequence:Number=Number(ninja.sequence);
                if(!isFinite(sequence) || sequence<0 || int(sequence)!=sequence || seen[sequence]) continue;
                seen[sequence]=true;
                var name:String=ninja.cfg ? String(ninja.cfg.name || "")+String(ninja.cfg.title || "") : "忍者 "+ninja.id;
                matches.push({sequence:sequence,name:name,level:ninja.level});
            }
            status.text=matches.length ? "匹配 "+matches.length+" 名已招募忍者 · 仅修行所选属性" : "没有符合条件的已招募忍者";
            draw();
        }

        private static function changePage(event:MouseEvent):void {
            var next:int=page+(event.currentTarget===previousButton?-1:1);
            if(next>=0 && next*PAGE_SIZE<matches.length){page=next;draw();}
        }
        private static function draw():void {
            var lines:Array=[];
            for(var i:int=page*PAGE_SIZE;i<Math.min(matches.length,(page+1)*PAGE_SIZE);i++) {
                var row:Object=matches[i];
                lines.push((i+1)+".  "+row.name+"　Lv "+row.level);
            }
            list.text=lines.join("\n");
            for(i=0;i<tabs.length;i++) tabs[i].alpha=i==attribute ? 1 : 0.65;
            previousButton.alpha=page>0 ? 1 : 0.45;
            nextButton.alpha=(page+1)*PAGE_SIZE<matches.length ? 1 : 0.45;
            runButton.alpha=matches.length ? 1 : 0.45;
            (runButton.getChildAt(0) as TextField).text=running?"停止":"一键修行";
        }

        private static function toggle(event:MouseEvent):void {
            if(running){ finish("已停止"); return; }
            if(pending){status.text="正在等待上一条修行请求结束";return;}
            if(!matches.length) return;
            running=true; index=0; lastLevel=-1;
            draw();
            try { nextNinja(); } catch(error:Error) { finish("修行组件不可用，已停止"); }
        }

        private static function finish(message:String):void {
            running=false;
            if(overlay){status.text=message;draw();}
        }

        private static function issue(command:Object, callback:Function):void {
            pending=command;
            done=function(event:Event):void {
                command.removeEventListener("finish",done);
                command.removeEventListener("faild",done);
                pending=null;done=null;
                if(!running || !overlay) return;
                try {
                    if(event.type!="finish" || (("ecode" in command) && int(command.ecode)!=0) || (("errorCode" in command) && int(command.errorCode)!=0)) {
                        finish("游戏未确认本次修行，已停止"); return;
                    }
                    callback(command);
                } catch(error:Error) { finish("无法核对修行结果，已停止"); }
            };
            command.addEventListener("finish",done);
            command.addEventListener("faild",done);
            try { command.call(); }
            catch(error:Error) {
                command.removeEventListener("finish",done);command.removeEventListener("faild",done);
                pending=null;done=null;finish("修行请求失败，已停止");
            }
        }

        private static function nextNinja():void {
            if(!overlay || !running) return;
            if(index>=matches.length){finish("修行完成 · 已处理 "+index+" 名忍者");return;}
            var row:Object=matches[index];
            status.text="正在核对 "+(index+1)+"/"+matches.length+" · "+row.name;
            var detail:Class=cls("ninja.command.RequestNinjaDetailCommand");
            var command:Object=new detail([row.sequence]);
            issue(command,verify);
        }

        private static function verify(command:Object):void {
            var row:Object=matches[index];
            if(!command.ninjaInfos || command.ninjaInfos.length!=1){finish("无法读取忍者修行详情，已停止");return;}
            var ninja:Object=command.ninjaInfos[0];
            if(!ninja || ninja.sequence!=row.sequence || !ninja.propertyStrengthenInfoList){finish("修行详情与当前忍者不匹配，已停止");return;}
            var stat:Object=ninja.propertyStrengthenInfoList[KEYS[attribute]];
            if(!stat){finish("无法读取所选属性，已停止");return;}
            if(ninja.level<stat.needNinjaLevel || stat.level>=stat.maxLevel || (!stat.currentBuff && !stat.nextBuff)) {
                index++;lastLevel=-1;nextNinja();return;
            }
            if(!isFinite(Number(command.xiuxingNum)) || !isFinite(Number(stat.needItemNum)) || stat.needItemNum<=0) {
                finish("无法确认修行符消耗，已停止");return;
            }
            if(stat.needItemNum>command.xiuxingNum){finish("修行符不足 · 已处理 "+index+" 名忍者");return;}
            if(lastLevel>=0 && stat.level<=lastLevel){finish("修行等级没有变化，已停止");return;}
            lastLevel=stat.level;
            var nativeCommand:Class=cls("com.tencent.morefun.naruto.plugin.ninja.command.RequestStrengthenPropertyCommand");
            var types:Class=cls("serverProto.ninjaSystem.ProtoStrengthenPropertyType");
            var train:Object=new nativeCommand();
            train.ninjaSeq=row.sequence;
            var key:String="PROTO_STRENGTHEN_PROPERTY_TYPE_"+TYPES[attribute];
            if(!(key in types)){finish("无法确认所选属性，已停止");return;}
            train.type=types[key];
            train.oneKey=1;
            status.text="正在修行 "+(index+1)+"/"+matches.length+" · "+row.name;
            issue(train,function(result:Object):void{nextNinja();});
        }
    }
}
