'use strict';
// Small independent model/UI fixtures. No third-party SWF or launcher code is compiled here.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..'), out = path.join(root, '.cache/fragment-probe');
fs.mkdirSync(out, { recursive: true });
const files = [];
function source(name, text) { const file = path.join(out, name + '.as'); fs.writeFileSync(file, text); files.push(file); }
source('FragmentFixture', `package {
import flash.display.Sprite;
import flash.display.BitmapData;
import flash.events.MouseEvent;
import flash.external.ExternalInterface;
import flash.utils.getDefinitionByName;
public class FragmentFixture extends Sprite {
 public static var singleton:FragmentFixture;
 private static var view:Object;
 private static var skillView:Object;
 private static var wheelEvents:int;
 private static function models():Class{return getDefinitionByName("fixture.Models") as Class;}
 public function FragmentFixture(){super();singleton=this;stage.scaleMode="noScale";stage.align="TL";addEventListener(MouseEvent.MOUSE_WHEEL,function(e:MouseEvent):void{wheelEvents++;});}
 public static function install():void {
  ExternalInterface.addCallback("fixtureShow",show);
  ExternalInterface.addCallback("fixtureRead",read);
  ExternalInterface.addCallback("fixtureCount",models().changeCount);
  ExternalInterface.addCallback("fixtureStar",models().changeStar);ExternalInterface.addCallback("fixtureIncomplete",models().incomplete);ExternalInterface.addCallback("fixtureRestore",models().restoreNinja);
  ExternalInterface.addCallback("fixtureReady",models().setReady);
  ExternalInterface.addCallback("fixtureFashion",showFashion);
  ExternalInterface.addCallback("fixtureFashionReady",models().fashionReady);
  ExternalInterface.addCallback("fixtureFashionChange",models().fashionChange);
  ExternalInterface.addCallback("fixtureDiag",diag);
  ExternalInterface.addCallback("fixtureBeast",showBeast);
  ExternalInterface.addCallback("fixtureBeastReply",models().beastReply);
  ExternalInterface.addCallback("fixtureNinja",showNinja);
  ExternalInterface.addCallback("fixtureNinjaReply",models().ninjaReply);
  ExternalInterface.addCallback("fixtureSkill",showSkill);
  ExternalInterface.addCallback("fixtureSkillWheel",skillWheel);
  ExternalInterface.addCallback("fixtureSkillRead",skillRead);
  ExternalInterface.addCallback("fixtureSkillPixels",skillPixels);
 }
 public static function showSkill(lines:int):void {
  while(models().layer.numChildren)models().layer.removeChildAt(0);
  if(!lines)return;
  var type:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.exui.tooltip.NinjaItemToolTips") as Class;
  skillView=new type(lines);
  var wrapper:Sprite=new Sprite();wrapper.addChild(skillView);models().layer.addChild(wrapper);
  if(!models().layer.stage)singleton.addChild(models().layer);
 }
 public static function skillWheel(delta:int):void {
  singleton.dispatchEvent(new MouseEvent(MouseEvent.MOUSE_WHEEL,true,true,0,0,null,false,false,false,false,delta));
 }
 public static function skillRead():String {
  var panel:Object=skillView.content.skillKeyDescMC;
  var bounds:Object=panel.bg.getBounds(singleton.stage);
  var wrapped:Boolean=panel.desclb.parent!==panel;
  var clip:Object=wrapped?panel.desclb.parent.scrollRect:panel.desclb.scrollRect;
  return [bounds.top,bounds.bottom,clip?clip.y-(wrapped?panel.desclb.y:0):0,clip?panel.desclb.height-clip.height:0,wheelEvents].join(",");
 }
 public static function skillPixels():String {
  var pixels:BitmapData=new BitmapData(380,580,false,0);
  pixels.draw(singleton);
  var first:Boolean=!pixels.getColorBoundsRect(0x00FFFFFF,0x0000FF00).isEmpty();
  var last:Boolean=!pixels.getColorBoundsRect(0x00FFFFFF,0x00FF0000).isEmpty();
  pixels.dispose();
  return [first,last].join(",");
 }
 public static function diag():String {var a:Class=getDefinitionByName("base.ApplicationData") as Class;
 return String(models().ninjas)+":"+String(a["singleton"].getModel("ninja#0"));}
 public static function show():String {try {
  models().ninjaTip=false;
  while(models().layer.numChildren)models().layer.removeChildAt(0);
  models().item={id:900,val2:1,description:"Select a reward",showRandomItems:1};
  var root:Sprite=new Sprite();
  var type:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.tooltip.RewardPackageItemTooltipUI") as Class;
  view=new type();root.addChild(view);models().layer.addChild(root);
  if(!models().layer.stage)singleton.addChild(models().layer);return "ok";
 }catch(error:Error){return error.toString();}}
 public static function showFashion(id:int):String {try {
  models().ninjaTip=false;
  while(models().layer.numChildren)models().layer.removeChildAt(0);
  models().item={id:id,description:"Original fashion description"};
  var type:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.tooltip.CommonItemTooltipUI") as Class;
  view=new type();var root:Sprite=new Sprite();root.addChild(view);models().layer.addChild(root);
  if(!models().layer.stage)singleton.addChild(models().layer);return "ok";
 }catch(error:Error){return error.toString();}}
 public static function showBeast(mode:int,required:int=100):String {try {
  models().ninjaTip=false;
  while(models().layer.numChildren)models().layer.removeChildAt(0);
  models().item={id:301,beastId:41,beastFragmentNum:required,name:"TestBeast"};
  var type:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.tooltip.BeastFragmentTooltipUI") as Class;
  view=new type();models().beastUI=view;
  var rootType:Class=getDefinitionByName("fixture.BeastView") as Class;var root:Object=new rootType();root.data=models().item;
  root.addChild(view);
  // Native BagItemTooltip delegates data to an inner tooltip, leaving its own
  // inherited data getter null. The actual layer child is this empty wrapper.
  var wrapperType:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.tips.BaseTipsView") as Class;
  var wrapper:Object=new wrapperType();wrapper.addChild(root);
  if(mode==0)models().beastReply(false);
  if(mode==1)models().beastReply(true);
  if(mode==3){view.bottomBar.visible=true;view.bottomBar.txt.text="Unknown status";}
  models().layer.addChild(wrapper);if(!models().layer.stage)singleton.addChild(models().layer);return "ok";
 }catch(error:Error){return error.toString();}}
 public static function showNinja(mode:int):String {try {
  while(models().layer.numChildren)models().layer.removeChildAt(0);
  models().ninjaTip=true;models().item=null;
  models().ninjaBinding=mode!=4&&mode!=5;models().ambiguousNinja=mode==5;
  var type:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.tooltip.NinjiaItemTooltipUI") as Class;
  view=new type();models().beastUI=view;
  var wrapperType:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.tips.BaseTipsView") as Class;
  var root:Object=new wrapperType();var inner:Object=new wrapperType();inner.addChild(view);root.addChild(inner);
  if(mode<3)models().ninjaReply(mode);
  if(mode==4||mode==5)models().ninjaReply(0);
  models().layer.addChild(root);if(!models().layer.stage)singleton.addChild(models().layer);return "ok";
 }catch(error:Error){return error.toString();}}
 public static function read(key:String):String {
  if(key=="text")return view.descriptionText?view.descriptionText.text:view.bottomBar.txt.text;
  if(key=="html")return view.descriptionText?view.descriptionText.htmlText:view.bottomBar.txt.htmlText;
  if(key=="priceY")return view.price?String(view.price.y):"0";
  if(key=="height")return String(view.bg.height);
  if(key=="width")return String(view.bg.width);
  if(key=="requests")return String(models().requests);
  if(key=="fashionRequests")return String(models().fashionRequests);
  if(key=="beastListeners")return String(models().server.listeners.length);
  if(key=="beastWaiting")return view.hasEventListener("enterFrame")?"1":"0";
  var footer:Object=view.getChildByName("easyFashionFragmentDetails");
  if(key=="footer")return footer?footer.text:"";
  if(key=="footerHtml")return footer?footer.htmlText:"";
  if(key=="footerY")return footer?String(footer.y):"0";
  if(key=="footerHeight")return footer?String(footer.height):"0";
  if(key=="footerTextHeight")return footer?String(footer.textHeight):"0";
  return "";
 }
}}`);
source('Models', `package fixture {
import flash.display.Sprite;
import flash.events.Event;
public class Models {
 public static var layer:Sprite=new Sprite();
 public static var ninjas:DataModel=new DataModel();
 public static var bag:DataModel=new DataModel();
 public static var requests:int=0;
 public static var fashions:FashionModel=new FashionModel();
 public static var fashionRequests:int=0;
 public static var server:BeastServer=new BeastServer();
 public static var beastUI:Object;
 public static var ninjaTip:Boolean=false;
 public static var ninjaBinding:Boolean=true;public static var ambiguousNinja:Boolean=false;
 public static var item:Object={id:900,val2:1,description:"Select a reward",showRandomItems:1};
 public static function setReady(value:Boolean):void {ninjas.bag.available=value;ninjas.storage.available=value;}
 public static function changeCount(id:int,value:int):void {bag.counts[id]=value;bag.dispatchEvent(new Event("update"));}
 public static function restoreNinja():void {ninjas.list[0]={id:11,starLevel:3,starUpgradeInfo:{needPieceNum:200}};ninjas.dispatchEvent(new Event("packageChange"));}
 public static function incomplete():void {ninjas.list[0]={id:11,sequence:111,starLevel:2,starUpgradeInfo:{needPieceNum:0}};ninjas.dispatchEvent(new Event("packageChange"));}
 public static function changeStar(value:int):void {ninjas.list[0].starLevel=value;ninjas.dispatchEvent(new Event("packageChange"));}
 public static function fashionReady(value:Boolean):void {fashions.available=value;}
 public static function fashionChange(owned:Boolean,count:int):void {fashions.owned=owned;fashions.count=count;bag.dispatchEvent(new Event("update"));}
 public static function beastReply(owned:Boolean):void {
  server.reply();beastUI.bottomBar.txt.text=owned?"已拥有TestBeast":"收集"+item.beastFragmentNum+"个碎片可召唤TestBeast";beastUI.bottomBar.visible=true;
 }
 public static function ninjaReply(mode:int):void {
  setReady(true);
  beastUI.cardtips.visible=true;
  if(mode==0)beastUI.cardtips.txt.text="收集80个碎片可招募此忍者";
  else if(mode==1)beastUI.cardtips.txt.text="此忍者已达五星";
  else beastUI.cardtips.txt.text="此忍者已达3星，还差20个碎片可升星";
 }
}}`);
source('BeastServer', `package fixture {public class BeastServer {
 public var listeners:Array=[];public function BeastServer(){super();}
 public function addProtocolListener(id:uint,listener:Function):void {if(id!=77)throw new Error("Unexpected protocol");if(listeners.indexOf(listener)<0)listeners.push(listener);}
 public function removeProtocolListener(id:uint,listener:Function):void {var i:int=listeners.indexOf(listener);if(i>=0)listeners.splice(i,1);}
 public function reply():void {for each(var listener:Function in listeners.concat())listener({error:0,clientData:{m_beastId:41}});}
}}`);
source('Facade', `package com.tencent.morefun.framework.apf.core.facade {public class Facade {
 public static function getInstance():Facade{return new Facade();}
 public function retrievePlugin(name:String):Object{return {socketConnecter:fixture.Models.server};}
}}`);
source('ProtocolCmdDef', `package def {public class ProtocolCmdDef {public static const CMD_SUMMON_MONSTER_GET_SUMMON_MONSTER_INFO_BY_ID:uint=77;}}`);
source('BaseTipsView', `package com.tencent.morefun.naruto.plugin.ui.tips {import flash.display.Sprite;public class BaseTipsView extends Sprite {
 protected var _data:Object;public function BaseTipsView(){super();}
 public function set data(value:Object):void {_data=value;}public function get data():Object{return _data;}
}}`);
source('BeastView', `package fixture {import com.tencent.morefun.naruto.plugin.ui.tips.BaseTipsView;public class BeastView extends BaseTipsView {
 public function BeastView(){super();}override public function set data(value:Object):void {_data=value;}
}}`);
source('BeastFragmentTooltipUI', `package com.tencent.morefun.naruto.plugin.ui.tooltip {
 import flash.display.Sprite;import flash.display.MovieClip;import flash.text.TextField;
 public dynamic class BeastFragmentTooltipUI extends Sprite {
 public var bg:Sprite=new Sprite();public var bottomBar:MovieClip=new MovieClip();public var texture_right:Sprite=new Sprite();
 public function BeastFragmentTooltipUI(){super();bg.graphics.beginFill(0x172332);bg.graphics.drawRect(0,0,300,190);addChild(bg);
 bottomBar.txt=new TextField();bottomBar.txt.width=240;bottomBar.txt.height=24;bottomBar.txt.textColor=0xFFFF88;bottomBar.txt.wordWrap=true;
 bottomBar.txt.x=25;bottomBar.addChild(bottomBar.txt);bottomBar.y=145;bottomBar.visible=false;addChild(bottomBar);
 texture_right.x=285;addChild(texture_right);}
}}`);
source('FashionModel', `package fixture {public class FashionModel {
 public function FashionModel(){super();}
 public var available:Boolean=true;public var owned:Boolean=false;public var count:int=18;
 public function get fashionList():Array{return available?(owned?[{id:71}]:[]):null;}
 public function get chipList():Array{return available?[{id:201,num:count}]:null;}
 public function getProtoFashionInfo(id:int):Object{return owned&&id==71?{id:71}:null;}
 public function getChipNum(id:int):int{return id==201?count:0;}
}}`);
source('RequestNinjaDetailCommand', `package ninja.command {import flash.events.EventDispatcher;import flash.events.Event;import flash.utils.setTimeout;public class RequestNinjaDetailCommand extends EventDispatcher {public var ninjaInfos:Array;public var ninjaSeqArr:Array;public function RequestNinjaDetailCommand(ids:Array){super();ninjaSeqArr=ids;}public function call():void{setTimeout(function():void{ninjaInfos=[{id:11,sequence:111,starLevel:2,starUpgradeInfo:{needPieceNum:100}}];dispatchEvent(new Event("finish"));},30);}}}`);
source('DataModel', `package fixture {
import flash.events.EventDispatcher;
public class DataModel extends EventDispatcher {
 public var bag:Object={available:true};public var storage:Object={available:true};
 public var list:Array=[{id:11,starLevel:3,starUpgradeInfo:{needPieceNum:200}},{id:22,starLevel:4}];
 public var counts:Object={101:64,102:120,103:35,301:24};
 public function getTotalItemNumById(id:uint):Number {return counts[id]||0;}
}}`);
source('ApplicationData', `package base {public class ApplicationData {
public static var singleton:ApplicationData=new ApplicationData();
public function ApplicationData(){super();}
public var selfInfo:Object={professions:1};
public function getModel(name:String):Object {if(name=="ninja#0")return fixture.Models.ninjas;if(name=="tabard")return fixture.Models.fashions;return null;}
}}`);
source('PluginDef', `package def {public class PluginDef {public static const TABARD:String="tabard";public static const NARUTO_SERVER:String="server.INarutoServer";}}`);
source('CFGDataEnum', `package cfgData {public class CFGDataEnum {public static const ENUM_FashionConfigCFG:String="fashion";public static const ENUM_CardItemCFG:String="card";}}`);
source('CFGDataLibs', `package cfgData {public class CFGDataLibs {
 public static function getAllData(name:String):Object {if(name=="card"){if(fixture.Models.ambiguousNinja)return [{id:103},{id:105}];return [{id:103}];}return [{id:71,composeItemId:201,composeItemNum:50,career:1},{id:72,composeItemId:202,composeItemNum:80,career:0}];}
}}`);
source('LayerManager', `package com.tencent.morefun.naruto.plugin.ui.layer {import flash.utils.getDefinitionByName;public class LayerManager {
public static var singleton:LayerManager=new LayerManager();
public function findLayerByName(name:String):Object{return fixture.Models.layer;}
public function get stage():Object {var type:Class=getDefinitionByName("fixture.TipStage") as Class;return new type();}
}}`);
source('NinjiaItemTooltipUI2', `package com.tencent.morefun.naruto.plugin.ui.tooltip {
import flash.display.MovieClip;import flash.display.Sprite;
public dynamic class NinjiaItemTooltipUI2 extends Sprite {
 public var skillKeyDescMC:MovieClip;
 public var main:MovieClip;
 public function NinjiaItemTooltipUI2(){super();}
}}`);
source('NinjaItemToolTips', `package com.tencent.morefun.naruto.plugin.exui.tooltip {
import flash.display.MovieClip;import flash.display.Sprite;import flash.text.TextField;import flash.utils.getDefinitionByName;
public class NinjaItemToolTips extends Sprite {
 public var content:Object;
 public function NinjaItemToolTips(lines:int){
  super();var skin:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.tooltip.NinjiaItemTooltipUI2") as Class;
  content=new skin();addChild(content);
  content.main=new MovieClip();content.addChild(content.main);content.main.y=290;
  content.main.bg=new Sprite();content.main.addChild(content.main.bg);content.main.bg.graphics.beginFill(0);content.main.bg.graphics.drawRect(0,0,360,265);
  var panel:MovieClip=new MovieClip();content.skillKeyDescMC=panel;content.addChild(panel);
  var field:TextField=new TextField();field.y=16;field.width=320;field.multiline=true;field.wordWrap=true;
  var description:Array=[];
  for(var i:int=1;i<=lines;i++)description.push("Skill description "+i);
  description[0]='<font color="#00ff00"><b>First line</b></font>';
  description[lines-1]='<font color="#ff0000"><b>Last line</b></font>';
  field.htmlText='<font face="_sans" size="18" color="#ffffff">'+description.join("<br>")+"</font>";
  field.height=field.textHeight+4;
  var bg:Sprite=new Sprite();bg.graphics.beginFill(0);bg.graphics.drawRect(0,0,360,field.height+28);
  panel.bg=bg;panel.desclb=field;panel.addChild(bg);panel.addChild(field);panel.y=290-bg.height;
 }
}}`);
source('TipStage', `package fixture {import flash.geom.Point;public class TipStage {
 public function TipStage(){super();}
 public var mouseX:Number=0;public var mouseY:Number=0;
 public function getObjectsUnderPoint(point:Point):Array{return [Models.layer];}
}}`);
source('CommonItemTooltipUI', `package com.tencent.morefun.naruto.plugin.ui.tooltip {
 public class CommonItemTooltipUI extends RewardPackageItemTooltipUI {public function CommonItemTooltipUI(){super();}}
}`);
source('GetFashionInfoCmd', `package com.tencent.morefun.naruto.plugin.tabard.command {
import flash.events.EventDispatcher;import flash.events.Event;import flash.utils.setTimeout;
public class GetFashionInfoCmd extends EventDispatcher {
 public function GetFashionInfoCmd(){}
 public function call():void {fixture.Models.fashionRequests++;setTimeout(function():void {fixture.Models.fashionReady(true);dispatchEvent(new Event("finish"));},100);}
}}`);
source('CheckHasFashionCmd', `package tabard.command {
import flash.events.EventDispatcher;import flash.events.Event;import flash.utils.setTimeout;
public class CheckHasFashionCmd extends EventDispatcher {
 public var suipianId:int;public function CheckHasFashionCmd(){super();}
 public function call():void {if(suipianId!=201&&suipianId!=202)throw new Error("Missing fragment id");
 fixture.Models.fashionRequests++;setTimeout(function():void {fixture.Models.fashionReady(true);dispatchEvent(new Event("finish"));},100);}
}}`);
source('TipsManager', `package com.tencent.morefun.naruto.plugin.ui.tips {public class TipsManager {
public static var singleton:TipsManager=new TipsManager();
public function getTipsData(display:Object):Object{if(fixture.Models.ninjaTip){if(fixture.Models.ninjaBinding)return {id:103};return null;}return fixture.Models.item;}
}}`);
source('NinjiaItemTooltipUI', `package com.tencent.morefun.naruto.plugin.ui.tooltip {
 import flash.text.TextField;import flash.display.MovieClip;
 public dynamic class NinjiaItemTooltipUI extends BeastFragmentTooltipUI {
 public var cardtips:MovieClip;public var nameText:TextField=new TextField();
 public function NinjiaItemTooltipUI(){super();cardtips=bottomBar;nameText.text="Missing碎片";}
}}`);
source('ItemIcon', `package fixture {import flash.display.Sprite;public class ItemIcon extends Sprite {public var bg:Sprite=new Sprite();public function ItemIcon(){super();}}}`);
source('RewardPackageItemTooltipUI', `package com.tencent.morefun.naruto.plugin.ui.tooltip {
import flash.display.Sprite;import flash.text.TextField;import flash.text.TextFieldAutoSize;
public dynamic class RewardPackageItemTooltipUI extends Sprite {
 public var descriptionText:TextField=new TextField();public var extraDescriptionText:TextField=new TextField();
 public var idText:TextField=new TextField();public var icon:Sprite=new Sprite();public var price:Sprite=new Sprite();
 public var bg:Sprite=new Sprite();public var texture_right:Sprite=new Sprite();
 public function RewardPackageItemTooltipUI(){super();
  bg.graphics.beginFill(0x172332);bg.graphics.drawRect(0,0,420,240);addChild(bg);
  descriptionText.multiline=true;descriptionText.x=25;descriptionText.y=40;descriptionText.autoSize=TextFieldAutoSize.LEFT;
  descriptionText.htmlText="Original package description";addChild(descriptionText);
  extraDescriptionText.y=130;extraDescriptionText.text="Not sellable";addChild(extraDescriptionText);
  price.y=170;addChild(price);icon.addChild(new fixture.ItemIcon());addChild(icon);
  texture_right.graphics.beginFill(0xFFFFFF);texture_right.graphics.drawRect(0,0,5,5);texture_right.x=405;addChild(texture_right);
 }
}}`);
source('CardItemData', `package bag.data {public dynamic class CardItemData {
public var id:uint;public var name:String;public var title:String="";public var isFragment:Boolean=true;public var cardFragmentNum:int=80;
public function CardItemData(value:String){name=value;}
}}`);
source('BagItemConf', `package bag.conf {import bag.data.CardItemData;public class BagItemConf {
public static function findDataById(id:uint):Object {var card:CardItemData;if(id==101)card=new CardItemData("Owned");if(id==102)card=new CardItemData("Max");if(id==103||id==105)card=new CardItemData("Missing");if(card){card.id=id;return card;}return {name:"Ordinary"};}
}}`);
source('BagUtils', `package bag.utils {public class BagUtils {
public static function get model():Object{return fixture.Models.bag;}
public static function isSelGift(id:uint):Boolean{return true;}
public static function isBeastFragment(id:uint):Boolean{return false;}
public static function getColoredItemName(id:uint,suffix:String=""):String{return '<font color="#ABCDEF">'+bag.conf.BagItemConf.findDataById(id).name+suffix+'</font>';}
}}`);
source('NinjaInfoConfig', `package user.data {public class NinjaInfoConfig {
public static function getNinjaCfgInfo(id:int):Object{return {risingStarTatter:id==11?101:102};}
}}`);
source('GetRewardCfgCommand', `package reward.cmd {public class GetRewardCfgCommand {
public var cfg:Object;public function GetRewardCfgCommand(id:uint){}
public function call():void {cfg={randomType:0,items:[],randomItems:[{itemId:101,num:1},{itemId:102,num:4},{itemId:103,num:3},{itemId:104,num:9}]};}
}}`);
source('TooltipConst', `package com.tencent.morefun.naruto.plugin.exui.tooltip {public class TooltipConst {
public static const COLOR_REWARD_PACKAGE_DESCRIPTION:uint=0xFFD45C;
public static const MUST_DROP:String="Fixed";public static const RANDOM_DROP:String="Random";
public static const ITEM_NAME_WITH_NUM:String="unused";
public static const BEAST_FRAGMENT_TEXT:String="收集%1个碎片可召唤%2";
}}`);
source('StrReplacer', `package com.tencent.morefun.naruto.util {public class StrReplacer {
public static function replace(template:String,args:Array):String{if(template=="unused")return args[0]+"×"+args[1];return template.replace("%1",args[0]).replace("%2",args[1]);}
}}`);
source('CommandEvent', `package com.tencent.morefun.framework.base {public class CommandEvent {public static const FINISH:String="finish";public static const FAILD:String="fail";}}`);
source('RequestNinjaListCommand', `package ninja.command {
import flash.events.EventDispatcher;import flash.events.Event;import flash.utils.setTimeout;
public class RequestNinjaListCommand extends EventDispatcher {
public function RequestNinjaListCommand(type:int,pull:Boolean){if(type!=1||!pull)throw new Error("Unexpected request");}
public function call():void {fixture.Models.requests++;setTimeout(function():void {fixture.Models.setReady(true);dispatchEvent(new Event("finish"));},100);}
}}`);
const jar = path.join(process.env.FFDEC_HOME || path.join(root, '../.cache/hide-players-review/ffdec'), 'ffdec.jar');
const compiler = path.join(root, '.cache/visibility-compiler');
execFileSync('javac', ['-cp', jar, '-d', compiler, path.join(root, 'scripts/CompileVisibility.java')], { stdio: 'inherit', windowsHide: true });
const priority = file => ['DataModel.as', 'FashionModel.as', 'BeastServer.as','BaseTipsView.as'].includes(path.basename(file)) ? 0 : ['CommonItemTooltipUI.as','NinjiaItemTooltipUI.as'].includes(path.basename(file)) ? 2 : 1;
const coldFashion = process.argv.includes('--cold-fashion');
execFileSync('java', ['-Djava.awt.headless=true', '-cp', compiler + path.delimiter + jar, 'CompileVisibility', files[0], path.join(out, 'fixture.abc'), ...files.slice(1).filter(file => !coldFashion || path.basename(file) !== 'GetFashionInfoCmd.as').sort((a,b) => priority(a) - priority(b))], { stdio: 'inherit', windowsHide: true });
const { tag, injectBridge } = require('../src/main/visibility-swf');
const attrs = Buffer.alloc(4); attrs.writeUInt32LE(8);
const body = Buffer.concat([Buffer.from([0x08, 0, 0, 24, 1, 0]), tag(69, attrs), tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('fragmentfixture\0'), fs.readFileSync(path.join(out, 'fixture.abc'))])), tag(76, Buffer.concat([Buffer.from([1, 0, 0, 0]), Buffer.from('FragmentFixture\0')])), tag(1, Buffer.alloc(0)), tag(0, Buffer.alloc(0))]);
const header = Buffer.from([70, 87, 83, 17, 0, 0, 0, 0]); header.writeUInt32LE(body.length + 8, 4);
fs.writeFileSync(path.join(out, coldFashion ? 'fixture-cold.swf' : 'fixture.swf'), injectBridge(Buffer.concat([header, body])));
console.log('Built independent fragment detail fixture with the actual published bridge.');
