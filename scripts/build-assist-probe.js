const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.cache/assist-level-review/probe');fs.mkdirSync(out,{recursive:true});
const main=path.join(out,'AssistFixture.as'),render=path.join(out,'NinjaListRender.as');
fs.writeFileSync(main,`package {import flash.display.Sprite;import flash.external.ExternalInterface;import flash.utils.getDefinitionByName;
public class AssistFixture extends Sprite {
 public static var instance:AssistFixture;private static var card:Object;
 public function AssistFixture(){super();instance=this;}
 public static function install():void{ExternalInterface.addCallback("assistTest",run);ExternalInterface.addCallback("assistSummary",summary);ExternalInterface.addCallback("assistRead",read);ExternalInterface.addCallback("assistQueries",queries);ExternalInterface.addCallback("assistDrop",drop);}
 private static function drop():void{if(card && card.ui.parent)card.ui.parent.removeChild(card.ui);}
 private static function queries():String{var type:Class=getDefinitionByName("ninjaAid.commands.QueryNinjaAidCommand") as Class;return String(type.calls);}
 private static function read():String{var host:Object=card.ui;return host.getChildByName("easyAssistLevel").text+"|"+host.getChildByName("easyAssistProgress").text+"|"+String(host.getChildByName("easyAssistLevel").y);}
 private static function summary(id:int):String{card.data={ninjaId:id,unlockFlag:true,propInfo:{lvl:7,nodeList:[]}};return read();}
 private static function run(lvl:int,active:int,total:int,unlocked:Boolean):String{try{
 if(!card){var type:Class=getDefinitionByName("com.tencent.morefun.naruto.plugin.ninjaAid.view.render.NinjaListRender") as Class;card=new type();instance.addChild(card.ui);}
 var nodes:Array=[];for(var i:int=0;i<total;i++)nodes.push({lightenFlag:i<active});card.data={unlockFlag:unlocked,propInfo:{lvl:lvl,nodeList:nodes}};
 var host:Object=card.ui;return host.getChildByName("easyAssistLevel").text+"|"+host.getChildByName("easyAssistProgress").text+"|"+String(host.numChildren);
 }catch(e:Error){return e.toString();}}
}}`);
fs.writeFileSync(render,`package com.tencent.morefun.naruto.plugin.ninjaAid.view.render {import flash.display.Sprite;
 public class NinjaListRender {private var skin:Sprite;public function NinjaListRender(){super();skin=new Sprite();}private function get view():Sprite{return skin;}public function get ui():Sprite{return skin;}public function set data(value:Object):void{if(!value)return;skin.visible=true;}}
}`);
const jar=path.join(root,'../.cache/hide-players-review/ffdec/ffdec.jar'),cp=path.join(root,'.cache/visibility-compiler')+path.delimiter+jar;
const run=(args)=>execFileSync('java',['-Djava.awt.headless=true','-cp',cp,...args],{stdio:'inherit',windowsHide:true});
const query=path.join(out,'QueryNinjaAidCommand.as');
fs.writeFileSync(query,`package ninjaAid.commands {import flash.events.EventDispatcher;import flash.events.Event;import flash.utils.setTimeout;
public class QueryNinjaAidCommand extends EventDispatcher {public static var calls:int=0;public var ninjaId:int;public var rsp:Object;public function QueryNinjaAidCommand(){super();}public function call():void{calls++;var id:int=ninjaId;setTimeout(function():void{var nodes:Array=[];for(var i:int=0;i<11;i++)nodes.push({lightenFlag:i<2});rsp={ninjaList:[{ninjaId:id,propInfo:{lvl:7,nodeList:nodes}}]};dispatchEvent(new Event("finish"));},30);}}
}`);
run(['CompileVisibility',main,path.join(out,'fixture.abc'),render,query]);
const {tag}=require('../src/main/visibility-swf'),attrs=Buffer.alloc(4);attrs.writeUInt32LE(8);
const body=Buffer.concat([Buffer.from([8,0,0,24,1,0]),tag(69,attrs),tag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('assistfixture\0'),fs.readFileSync(path.join(out,'fixture.abc'))])),tag(76,Buffer.concat([Buffer.from([1,0,0,0]),Buffer.from('AssistFixture\0')])),tag(1,Buffer.alloc(0)),tag(0,Buffer.alloc(0))]);
const header=Buffer.from([70,87,83,17,0,0,0,0]);header.writeUInt32LE(body.length+8,4);fs.writeFileSync(path.join(out,'original.swf'),Buffer.concat([header,body]));
run(['PatchAssistLevels',path.join(out,'original.swf'),path.join(root,'src/flash/assist-levels.abc'),path.join(out,'fixture.swf')]);
const bootstrap=path.join(out,'Bootstrap.as');fs.writeFileSync(bootstrap,`package {import flash.display.Sprite;import flash.display.Loader;import flash.external.ExternalInterface;import flash.net.URLRequest;import flash.events.UncaughtErrorEvent;import flash.system.LoaderContext;import flash.system.ApplicationDomain;
public class Bootstrap extends Sprite {private static var error:String="";public static function install():void{ExternalInterface.addCallback("assistError",read);}private static function read():String{return error;}public function Bootstrap(){super();if(stage){stage.scaleMode="noScale";stage.align="TL";}var loader:Loader=new Loader();loader.uncaughtErrorEvents.addEventListener(UncaughtErrorEvent.UNCAUGHT_ERROR,function(e:UncaughtErrorEvent):void{error=String(e.error);e.preventDefault();});addChild(loader);loader.load(new URLRequest("target.swf"),new LoaderContext(false,ApplicationDomain.currentDomain));}}}`);
execFileSync('java',['-cp',cp,'CompileVisibility',bootstrap,path.join(out,'bootstrap.abc')],{stdio:'inherit',windowsHide:true});
const bootBody=Buffer.concat([Buffer.from([8,0,0,24,1,0]),tag(69,attrs),tag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('bootstrap\0'),fs.readFileSync(path.join(out,'bootstrap.abc'))])),tag(76,Buffer.concat([Buffer.from([1,0,0,0]),Buffer.from('Bootstrap\0')])),tag(1,Buffer.alloc(0)),tag(0,Buffer.alloc(0))]);header.writeUInt32LE(bootBody.length+8,4);fs.writeFileSync(path.join(out,'bootstrap.swf'),Buffer.concat([header,bootBody]));

