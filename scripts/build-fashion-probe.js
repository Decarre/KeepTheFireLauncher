'use strict';
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.cache/fashion-filter-review/probe');fs.mkdirSync(out,{recursive:true});
const sources=[];function source(name,code){const p=path.join(out,name+'.as');fs.writeFileSync(p,code);sources.push(p);}
source('FashionFixture',`package {import flash.display.Sprite;import flash.events.Event;import flash.external.ExternalInterface;import flash.utils.getDefinitionByName;
public class FashionFixture extends Sprite {
 public static var singleton:FashionFixture;private static var page:Object;
 public function FashionFixture(){super();singleton=this;if(stage){stage.scaleMode="noScale";stage.align="TL";}}
 public static function install():void {ExternalInterface.addCallback("fashionOpen",open);ExternalInterface.addCallback("fashionRead",read);ExternalInterface.addCallback("fashionSelect",select);ExternalInterface.addCallback("fashionClose",close);}
 public static function open(kind:int):String{try{close();var name:String="com.tencent.morefun.naruto.plugin.tabard.view.page.fashion.FashionComposePage";if(kind==2)name="com.tencent.morefun.naruto.plugin.tabard.view.page.fashion.FashionStrongPage";if(kind==1)name="com.tencent.morefun.naruto.plugin.tabard.view.page.fashion.FashionTransformPage";var type:Class=getDefinitionByName(name) as Class;page=new type();singleton.addChild(page.ui);return "ok";}catch(e:Error){return e.toString();}}
 public static function close():void {if(page){page.destory();if(page.ui.parent)page.ui.parent.removeChild(page.ui);}}
 public static function read(key:String):String {if(!page)return "none";if(key=="rows")return page.ids();if(key=="sameSkin"){var type:Class=getDefinitionByName("naruto.component.controls.ComboBox_1") as Class;return page.ui.getChildByName("easyFashionTags") is type && page.ui.getChildByName("easyFashionAttributes") is type ? "yes":"no";}if(key=="controls")return String(page.ui.numChildren);if(key=="options"){var t:Object=page.ui.getChildByName("easyFashionTags");return t?String(t.data.length):"missing";}return "";}
 public static function select(tag:int,attribute:int,query:String):String{try{var ui:Object=page.ui;page.query=query;var t:Object=ui.getChildByName("easyFashionTags");for(var i:int=0;i<t.data.length;i++)if(t.data[i].id==tag){t.selectedIndex=i;t.dispatchEvent(new Event("change"));}var a:Object=ui.getChildByName("easyFashionAttributes");if(attribute>=0){a.selectedIndex=attribute;a.dispatchEvent(new Event("change"));}return "ok";}catch(e:Error){return e.toString();}}
}}`);
source('CFGDataEnum',`package cfgData {public class CFGDataEnum {public static const ENUM_FashionConfigCFG:String="fashion";}}`);
source('CFGDataLibs',`package cfgData {public class CFGDataLibs {public static function getAllData(key:String):Object {return [{id:1,name:"Red",showPropertys:[5,9],infoTypes:[1,6]},{id:2,name:"Blue",showPropertys:[5],infoTypes:[2]},{id:3,name:"Red coat",showPropertys:[9],infoTypes:[6]},{id:4,name:"Plain",showPropertys:[],infoTypes:[]}];}}}`);
source('NinjaDefConfig',`package ninja.conf {public class NinjaDefConfig {public static const PROPERTY:String="property";public static function getDefName(type:String,id:int):String{return "Tag "+id;}}}`);
source('NinjaPropertyData',`package com.tencent.morefun.naruto.plugin.exui.dropDownList.data {public class NinjaPropertyData {public var type:String;public var id:int;public function NinjaPropertyData(t:String="",i:int=-1){super();type=t;id=i;}}}`);
source('GridEvent',`package com.tencent.morefun.naruto.plugin.ui.base.event {import flash.events.Event;public class GridEvent extends Event {public static const ITEM_CLICK:String="itemClick";public var itemRenderer:Object;public function GridEvent(data:Object){super(ITEM_CLICK);itemRenderer={data:data};}}}`);
source('NinjaClassDropDownList',`package com.tencent.morefun.naruto.plugin.exui.dropDownList {import flash.display.Sprite;import flash.display.MovieClip;import flash.text.TextField;
public dynamic class NinjaClassDropDownList extends Sprite {public var source:Array;public var openRendererData:Object;public var openRendererItem:MovieClip=new MovieClip();public function NinjaClassDropDownList(){super();openRendererItem["skin"]={bg:{bg:{width:85}},lTf:new TextField()};addChild(openRendererItem);}public function updateCellWidthInfo(value:int):void{}public function destroy():void{}}}`);
source('ComboBox_1',`package naruto.component.controls {import flash.display.Sprite;public class ComboBox_1 extends Sprite {public var dataKey:String;public var data:Array;public var rowCount:int;public var selectedIndex:int;public function ComboBox_1(){super();graphics.beginFill(0x555555);graphics.drawRect(0,0,130,26);}public function dispose():void{}}}`);
source('FashionUI',`package fixture {import flash.display.Sprite;public dynamic class FashionUI extends Sprite {public function FashionUI(){super();}}}`);
for(const name of ['FashionComposePage','FashionTransformPage','FashionStrongPage'])source(name,`package com.tencent.morefun.naruto.plugin.tabard.view.page.fashion {
import flash.display.Sprite;import fixture.FashionUI;import cfgData.CFGDataLibs;
public class ${name} {private var m_ui:Sprite;private var _data:Array;public var query:String="";
 public function ${name}(){super();initUI();refresh();}
 public function get ui():Sprite{return m_ui;}
 private function initUI():void {m_ui=new FashionUI();m_ui["textFilterUI"]={x:700,y:15,height:26};}
 private function compareFunction(a:Object,b:Object):Number{return a.id-b.id;}
 private function refresh():void {_data=[];for each(var row:Object in CFGDataLibs.getAllData("fashion"))if(query==""||row.name.indexOf(query)>=0)_data.push(row);this._data.sort(this.compareFunction);}
 public function ids():String {var ids:Array=[];for each(var row:Object in _data)ids.push(row.id);return ids.join(",");}
 public function destory():void {query="";}
}}`);
const jar=path.join(root,'../.cache/hide-players-review/ffdec/ffdec.jar'),cp=path.join(root,'.cache/visibility-compiler')+path.delimiter+jar;
execFileSync('java',['-cp',cp,'CompileVisibility',sources[0],path.join(out,'fixture.abc'),...sources.slice(1)],{stdio:'inherit',windowsHide:true});
const {tag}=require('../src/main/visibility-swf');const attrs=Buffer.alloc(4);attrs.writeUInt32LE(8);
const body=Buffer.concat([Buffer.from([8,0,0,24,1,0]),tag(69,attrs),tag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('fashionfixture\0'),fs.readFileSync(path.join(out,'fixture.abc'))])),tag(76,Buffer.concat([Buffer.from([1,0,0,0]),Buffer.from('FashionFixture\0')])),tag(1,Buffer.alloc(0)),tag(0,Buffer.alloc(0))]);
const header=Buffer.from([70,87,83,17,0,0,0,0]);header.writeUInt32LE(body.length+8,4);fs.writeFileSync(path.join(out,'original.swf'),Buffer.concat([header,body]));
execFileSync('java',['-cp',cp,'PatchFashionFilters',path.join(out,'original.swf'),path.join(root,'src/flash/fashion-filters.abc'),path.join(out,'fixture.swf')],{stdio:'inherit',windowsHide:true});
const bootstrap=path.join(out,'Bootstrap.as');fs.writeFileSync(bootstrap,`package {import flash.display.Sprite;import flash.display.Loader;import flash.external.ExternalInterface;import flash.net.URLRequest;import flash.events.UncaughtErrorEvent;import flash.system.LoaderContext;import flash.system.ApplicationDomain;
public class Bootstrap extends Sprite {private static var error:String="";public static function install():void{ExternalInterface.addCallback("fashionError",read);}private static function read():String{return error;}public function Bootstrap(){super();if(stage){stage.scaleMode="noScale";stage.align="TL";}var loader:Loader=new Loader();loader.uncaughtErrorEvents.addEventListener(UncaughtErrorEvent.UNCAUGHT_ERROR,function(e:UncaughtErrorEvent):void{error=String(e.error);e.preventDefault();});addChild(loader);loader.load(new URLRequest("target.swf"),new LoaderContext(false,ApplicationDomain.currentDomain));}}}`);
execFileSync('java',['-cp',cp,'CompileVisibility',bootstrap,path.join(out,'bootstrap.abc')],{stdio:'inherit',windowsHide:true});
const bootBody=Buffer.concat([Buffer.from([8,0,0,24,1,0]),tag(69,attrs),tag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('bootstrap\0'),fs.readFileSync(path.join(out,'bootstrap.abc'))])),tag(76,Buffer.concat([Buffer.from([1,0,0,0]),Buffer.from('Bootstrap\0')])),tag(1,Buffer.alloc(0)),tag(0,Buffer.alloc(0))]);header.writeUInt32LE(bootBody.length+8,4);fs.writeFileSync(path.join(out,'bootstrap.swf'),Buffer.concat([header,bootBody]));
