'use strict';
// Independent Flash fixtures, never game resources. Only the test payload uses a virtual date.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..'), output = path.join(root, '.cache/fairy-probe');
fs.mkdirSync(output, { recursive: true });
const files = [];
function source(file, text) { const target = path.join(output, file + '.as'); fs.writeFileSync(target, text); files.push(target); }
source('FairyFixture', `package {
import flash.external.ExternalInterface;
import flash.utils.getDefinitionByName;
import flash.display.MovieClip;
public class FairyFixture extends MovieClip {
 public static function install():void {
  ExternalInterface.addCallback("fixtureBoot",function():String{return "booted";});
  try {var bridge:Class=getDefinitionByName("EasyFairyActivity") as Class; ExternalInterface.addCallback("easyFairyActivity",bridge["run"]);}
  catch(error:Error){var text:String=error.toString();ExternalInterface.addCallback("fixtureError",function():String{return text;});}
  var server:Class=getDefinitionByName("fixture.FairyServer") as Class; server["install"]();
 }
}}`);
source('FairyServer', `package fixture {
import flash.external.ExternalInterface;
import flash.utils.getDefinitionByName;
public class FairyServer {
 public static var clock:Number = 1795246260000;
 public static var phase:int=1;
 public static var player:int=0;
 public static var auto:Boolean=false;
 public static var busy:Boolean=false;
 public static var cross:Boolean=false;
 public static var countSignup:int=0;
 public static var countAuto:int=0;
 public static var countEnter:int=0;
 public static var open:Number=2000;
 public static var now:Number=1000;
 public static var lastCross:Boolean=false;
 public static function install():void {
  ExternalInterface.addCallback("fixtureSet",setValue);
  ExternalInterface.addCallback("fixtureStats",stats);
 }
 public static function setValue(key:String,value:Number):void {
  if(key=="phase")phase=int(value);
  if(key=="player")player=int(value);
  if(key=="clock")clock=value;
  if(key=="busy")busy=Boolean(value);
  if(key=="cross")cross=Boolean(value);
  if(key=="auto")auto=Boolean(value);
  if(key=="scene"){var a:Class=getDefinitionByName("base.ApplicationData") as Class;a["singleton"].globelInfo.sceneId=int(value);}
 }
 public static function schema():Object {return {ret:{code:0},status:phase,playerState:player,fieldState:0,autoPoll:auto,now:now,nextOpenTime:open,enterEndTime:3000,signUpTime:null,reconnectTimes:0,reconnectTooLate:false,isCross:cross};}
 public static function enter(scene:int,isCross:Boolean):void {countEnter++;lastCross=isCross;setValue("scene",scene);}
 public static function stats():String {return '{"signup":'+countSignup+',"auto":'+countAuto+',"enter":'+countEnter+',"cross":'+lastCross+'}';}
}}`);
source('ApplicationData', `package base {
import fixture.FairyServer;
public class ApplicationData {
 public static var singleton:ApplicationData=new ApplicationData();
 public var globelInfo:Object={sceneId:100,sceneToId:0};
 public var isFightLock:Boolean=false;
 public var selfInfo:Object={isBattling:false,isInDungeon:false,isEscort:false,teamId:"0",state:{getFlagByName:function(name:String):Boolean{return !FairyServer.busy;}}};
}}`);
source('SceneConfig', `package world {public class SceneConfig {
 public static function isPvpBattleField(id:int):Boolean{return id==1;}
 public static function isPvpBattleFieldArena(id:int):Boolean{return id==3;}
}}`);
source('ProtocalUtil', `package base {
import flash.utils.setTimeout;
import fixture.FairyServer;
public class ProtocalUtil {
 public static var instance:ProtocalUtil=new ProtocalUtil();
 private var waiting:Function;
 public function removeMessage(id:uint,callback:Function):void {if(waiting===callback)waiting=null;}
 public function sendMessageAndRsp(id:uint,request:Object,response:Class,callback:Function,extra:Object=null,busy:Boolean=true,errorType:int=0):void {
  if(errorType!=2||busy)throw new Error("Expected quiet raw replies");
  waiting=callback;
  setTimeout(function():void {
   if(waiting!==callback)return;waiting=null;
   var message:Object={ret:{code:0}};
   if(id%10==1)message=FairyServer.schema();
   else if(id%10==2){FairyServer.player=1;FairyServer.countSignup++;}
   else if(id%10==3){FairyServer.auto=!FairyServer.auto;FairyServer.countAuto++;}
   callback({error:0,serverMessage:message});
  },20);
 }
}}`);
source('ProtocolCmdDef', `package def {public class ProtocolCmdDef {
 public static const CMD_BATTLE_ROYALE_GET_SCHEMA:uint=11;
 public static const CMD_BATTLE_ROYALE_SIGN_UP:uint=12;
 public static const CMD_BATTLE_ROYALE_AUTO_POLL:uint=13;
 public static const CMD_BATTLE_ROYALE2_GET_SCHEMA:uint=21;
 public static const CMD_BATTLE_ROYALE2_SIGN_UP:uint=22;
 public static const CMD_BATTLE_ROYALE2_AUTO_POLL:uint=23;
}}`);
source('EmptyMessage', 'package serverProto.inc {public class EmptyMessage {}}');
for (const arena of [false, true]) {
  const pkg = arena ? 'serverProto.battleRoyal2' : 'serverProto.battleRoyale', royal = arena ? 'BattleRoyal2' : 'BattleRoyale';
  for (const name of ['ProtoGet' + royal + 'SchemaResp', ...['SignUpReq', 'SignUpResp', 'AutoPollReq', 'AutoPollResp'].map(s => 'Proto' + royal + s)]) {
    source(name, `package ${pkg} {public class ${name} {}}`);
  }
  for (const cross of [false, true]) {
    const pkg = arena ? 'pvpBattlefieldArena.command' : 'pvpBattlefield.command';
    const name = (cross ? 'OpenCross' : 'Open') + (arena ? 'PvpBattlefieldArenaCivilViewCmd' : 'PvpBattlefieldCivilViewCmd');
    source(name, `package ${pkg} {import fixture.FairyServer;public class ${name} {public function call():void {FairyServer.enter(${arena ? 3 : 1},${cross});}}}`);
  }
}
source('EasyFairyActivity', fs.readFileSync(path.join(root, 'src/flash/EasyFairyActivity.as'), 'utf8')
  .replace('new Date().time', 'Number(getDefinitionByName("fixture.FairyServer")["clock"])'));
const jar = path.join(process.env.FFDEC_HOME || path.join(root, '../.cache/hide-players-review/ffdec'), 'ffdec.jar');
const compiler = path.join(root, '.cache/visibility-compiler');
execFileSync('javac', ['-cp', jar, '-d', compiler, path.join(root, 'scripts/CompileVisibility.java')], { stdio: 'inherit', windowsHide: true });
execFileSync('java', ['-Djava.awt.headless=true', '-cp', compiler + path.delimiter + jar, 'CompileVisibility', files[0], path.join(output, 'fixture.abc'), ...files.slice(1)], { stdio: 'inherit', windowsHide: true });
const { tag } = require('../src/main/visibility-swf');
const attrs = Buffer.alloc(4); attrs.writeUInt32LE(8);
const body = Buffer.concat([Buffer.from([0x08,0,0,24,1,0]), tag(69,attrs),tag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('fairyfixture\0'),fs.readFileSync(path.join(output,'fixture.abc'))])),tag(76,Buffer.concat([Buffer.from([1,0,0,0]),Buffer.from('FairyFixture\0')])),tag(1,Buffer.alloc(0)),tag(0,Buffer.alloc(0))]);
const header=Buffer.from([70,87,83,17,0,0,0,0]);header.writeUInt32LE(body.length+8,4);
fs.writeFileSync(path.join(output,'fixture.swf'),Buffer.concat([header,body]));
console.log('Built independent fairy activity Flash fixture.');
