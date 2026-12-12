package {
 import flash.utils.getDefinitionByName;
 import flash.utils.getQualifiedClassName;
 import flash.display.DisplayObjectContainer;
 import flash.events.MouseEvent;
 public class EasyNinjaQuiz {
  private static var session:String="";
  private static var panel:Object;
  private static var lastQuestion:String="";
  private static var claimed:Boolean=false;
  private static var closing:Boolean=false;
  private static var completed:int=0;
  private static function cls(n:String):Class {return getDefinitionByName(n) as Class;}
  private static function json(o:Object):String {return cls("JSON")["stringify"](o);}
  public static function install():void {}
  private static function findPanel():Object {
   var manager:Class=cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
   for each(var box:Object in manager["showingList"])if(getQualifiedClassName(box)=="com.tencent.morefun.naruto.plugin.quiz.view::QuizPanel")return box;
   return null;
  }
  public static function run(action:String,token:String):String {
   try {
    if(action=="stop"){if(token==session){session="";panel=null;}return json({status:"stopped"});}
    if(action=="start"){
     if(session!="")return json({status:"busy"});
     var app:Object=cls("base.ApplicationData")["singleton"];
     if(!app.selfInfo || app.selfInfo.isBattling || app.selfInfo.isInDungeon)return json({status:"blocked",message:"请在未战斗的大地图中启动"});
     panel=null;lastQuestion="";claimed=false;closing=false;completed=0;session=token;
     var c:Class=cls("quiz.command.OpenQuizPanelCommand");new c().call();
     return json({status:"ok"});
    }
    if(session=="" || token!=session)return json({status:"stopped"});
    if(!panel)panel=findPanel();
    if(!panel)return json({status:"ok",completed:completed,phase:"opening"});
    if(closing){if(!panel.parent || !panel.isShow)return json({status:"done",completed:completed});return json({status:"ok",completed:completed,phase:"closing"});}
    if(!panel.parent || !panel.isShow)return json({status:"error",message:"测验窗口已关闭"});
    var view:Object=panel.content;
    var reward:Object=view.rewardArea;
    if(reward.visible){
     completed=10;
     if(!reward.rewardButton.enabled){closing=true;panel.close();return json({status:"ok",completed:completed,phase:"closing"});}
     if(!claimed){claimed=true;reward.rewardButton.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));}
     return json({status:"ok",completed:completed,phase:"reward"});
    }
    var area:Object=view.questionArea;
    var key:String=String(view.leftText.text);
    var m:Object=/剩余题目[：:]\s*(\d+)/.exec(key);if(m)completed=Math.max(0,9-int(m[1]));
    if(area.visible && key!=lastQuestion && area.rightAnimation.currentLabel=="end" && area.wrongAnimation.currentLabel=="end" && area.timeOutAnimation.currentLabel=="end"){
     var list:DisplayObjectContainer=area as DisplayObjectContainer;
     var selected:Boolean=false;
     for(var i:int=0;i<list.numChildren;i++){
      var child:Object=list.getChildAt(i);
      if(getQualifiedClassName(child)=="com.tencent.morefun.naruto.plugin.ui.base::TabBar"){child.selectedIndex=0;selected=true;break;}
     }
     if(!selected)return json({status:"error",message:"未找到测验选项控件"});
     lastQuestion=key;area.commitButton.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));
    }
    return json({status:"ok",completed:completed,phase:"answer"});
   }catch(e:Error){if(action=="start")session="";return json({status:"error",message:e.toString()});}
  }
 }
}
