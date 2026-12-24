package {
    import flash.display.*;
    import flash.events.MouseEvent;
    import flash.events.Event;
    import flash.utils.getDefinitionByName;
    import com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager;
    import def.PluginDef;
    import flash.external.ExternalInterface;
    import flash.text.TextField;
    import base.ApplicationData;
    import worldBoss.model.WBModel;
    import worldBoss.command.GoIntoWorldBossMapCommand;
    import com.tencent.morefun.naruto.plugin.battle.command.RequestAutoFightCommand;
    import com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup;
    import world.SceneConfig;
    import def.ModelDef;
    import com.tencent.morefun.naruto.plugin.battle.data.BattleData;
    import com.tencent.morefun.naruto.plugin.ui.layer.LayerManager;
    import com.tencent.morefun.naruto.plugin.ui.base.BaseButton;
    import com.tencent.morefun.naruto.plugin.guildBeast.view.SceneBeastInfoUI;
    import com.tencent.morefun.naruto.plugin.guildBest.view.RewardPanelUI;

    public class Buttons extends Sprite {
        private var linked:Array=[PluginDef,SceneConfig,ModelDef,BattleData,BattleTypeGroup,RequestAutoFightCommand];
        private var clicks:Array=[];
        public function Buttons() {
            LayerManager.singleton.stage=stage;
            LayoutManager.singleton.stage=stage;
            ExternalInterface.addCallback("mockRate",function(op:String):int {
                var rates:Class=getDefinitionByName("EasyFrameRate") as Class;
                if (op=="init") {
                    ApplicationData.ai=new MovieClip();
                    ApplicationData.ai.isTrusteeshipping=false;
                    rates["setRate"](stage,30);
                }
                if (op=="slow") rates["setRate"](stage,12);
                if (op=="normal") rates["setRate"](stage,30);
                if (op=="on" || op=="off") {
                    ApplicationData.ai.isTrusteeshipping=op=="on";
                    ApplicationData.ai.dispatchEvent(new Event("update"));
                }
                return int(stage.frameRate);
            });
            ExternalInterface.addCallback("mockFox",function(id:int,phase:int):int {
                ApplicationData.singleton.globelInfo.sceneId=id;
                ApplicationData.singleton.selfInfo.state={getFlagByName:function(key:String):Boolean{return true;}};
                WBModel.getInstance().state=phase;
                return GoIntoWorldBossMapCommand.calls;
            });
            ExternalInterface.addCallback("mockControls",show);
            ExternalInterface.addCallback("mockClicks",function():String{return clicks.join(",");});
        }
        private function add(box:Sprite,button:Sprite,label:String,x:int):Sprite {
            button.graphics.beginFill(0x336699);
            button.graphics.drawRect(0,0,50,30);
            button.x=x; button.y=30;
            box.addChild(button);
            button.addEventListener(MouseEvent.CLICK,function(e:MouseEvent):void{clicks.push(label);});
            return button;
        }
        private function show(mode:String):void {
            removeChildren();
            var fight:Boolean=mode=="fight" || mode=="confirm" || mode=="watch" || mode=="loading";
            ApplicationData.singleton.selfInfo.isBattling=ApplicationData.battle.isFighting=fight;
            if (fight) {
                var area:MovieClip=new MovieClip();
                addChild(area);
                area.watchExitBtn=new Sprite();
                area.watchExitBtn.visible=mode=="watch";
                BattleData.singleton.isWatch=mode=="watch";
                BattleData.singleton.fightState=mode=="loading"?1:3;
                area.exitBtn=new MovieClip();
                add(area,new BaseButton(),"fight",50).addChild(area.exitBtn);
                var panel:MovieClip=new MovieClip();
                area.exitAskPanel=panel;
                area.addChild(panel);
                panel.visible=mode=="confirm";
                panel.txt={text:"确定撤退吗？"};
                panel.yes=add(panel,new Sprite(),"confirm",120);
                add(area,new Sprite(),"overlay",50);
                add(area,new Sprite(),"overlay",120);
            } else if (mode=="reward") {
                var reward:RewardPanelUI=new RewardPanelUI();
                addChild(reward);
                reward.okBtn=add(reward,new Sprite(),"reward",55);
                add(reward,new Sprite(),"overlay",55);
            } else {
                for (var n:int=0;n<(mode=="duplicate"?2:1);n++) {
                    var ui:SceneBeastInfoUI=new SceneBeastInfoUI();
                    addChild(ui);
                    ui.bossUI.head=add(ui,new Sprite(),"head",15+90*n);
                    ui.timeUI.remainderAttackNumTxt=new TextField();
                    ui.timeUI.remainderAttackNumTxt.text="剩余攻击次数:"+(mode=="empty"?"0":"2")+"/2";
                    var label:TextField=ui.timeUI.remainderAttackNumTxt;
                    if (mode=="rich") label.htmlText="<b><font color='#E9E499'>剩余攻击次数:</font><font color='#FF0000'>2/2</font></b>";
                    if (mode=="fraction") label.text="\u200b1／2";
                    if (mode=="invalid") label.text="剩余攻击次数:2/3";
                    if (mode=="blocked") add(ui,new Sprite(),"overlay",15);
                    if (mode=="disabled") ui.bossUI.head.mouseEnabled=false;
                    if (mode=="noListener") ui.bossUI.head=ui.addChild(new Sprite());
                    if (mode=="detached") ui.bossUI.head=add(this,new Sprite(),"other",110);
                    if (mode=="hiddenHead") ui.bossUI.head.visible=false;
                    if (mode=="hollow") {
                        var head:Sprite=ui.bossUI.head;
                        head.graphics.clear();
                        head.graphics.beginFill(0x336699);
                        head.graphics.drawRect(0,0,16,30);
                        head.graphics.drawRect(34,0,16,30);
                    }
                    if (mode=="hidden") ui.visible=false;
                }
            }
        }
    }
}
