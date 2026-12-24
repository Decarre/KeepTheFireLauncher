package {
 import flash.external.ExternalInterface;import flash.utils.getDefinitionByName;import flash.utils.ByteArray;import flash.events.UncaughtErrorEvent;
 public class EasyBattleReplay {
  private static var frozen:ByteArray;
  public static function preparePlayer():void{var app:Object=cls("base.ApplicationData")["singleton"];var pi:Object=app.getPluginInfo(cls("def.PluginDef")["BATTLE"]);cls("user.data.NinjaLargeMmeConfig")["largeMmeBin"]=pi.resObject["easy.largeMme"];cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")["singleton"].findLayerByName(cls("com.tencent.morefun.naruto.plugin.ui.layer.def.LayerDef")["FULL_LOADING"]).visible=false;}
  private static var pending:ByteArray;private static var pendingId:int=0;private static var watched:Object;private static var watchHandler:Function;private static var fightFinished:Boolean=false;
  private static function copyRecord(b:Object):ByteArray{var raw:ByteArray=b.getSharedBattleData() as ByteArray;if(!raw || raw.length<20 || raw.length>16777216)throw new Error("没有可保存的战斗数据");var result:ByteArray=new ByteArray();result.writeBytes(raw);return result;}
  private static var hooked:Boolean=false;private static var lastError:String="";
  private static function cls(n:String):Class {
   try{return getDefinitionByName(n) as Class;}catch(e:Error){}
   var a:Object=(getDefinitionByName("base.ApplicationData") as Class)["singleton"];
   var def:Class=getDefinitionByName("def.PluginDef") as Class;var info:Object=a.getPluginInfo(def["BATTLE"]);
   if(info && info.domain && info.domain.hasDefinition(n))return info.domain.getDefinition(n) as Class;
   throw new Error("回放模块尚未加载："+n);
  }
  private static function json(v:Object):String{return cls("JSON")["stringify"](v);}
  public static function install():void{ExternalInterface.addCallback("easyBattleReplay",run);}
  private static function battleUpdated(event:Object):void {
   if(!watchKeys){try{watchKeys=cls("battle.def.BattleKeyDef");}catch(error:Error){return;}}
   if(event.key==watchKeys["START"])fightFinished=false;
   if(event.key==watchKeys["FIGHT_OVER"])fightFinished=true;
   if(event.key!=watchKeys["END"] || !fightFinished)return;
   fightFinished=false;
   try{pending=copyRecord(watched);pendingId++;ExternalInterface.call("easyReportGameFeature","replay",pendingId);}catch(ignore:Error){}
  }
  private static var watchKeys:Class;
  private static var hexBytes:Array;
  // Resolve only public asset references of the selected formation, never opponents.
  // Keep IDs, never ApplicationDomain references. Compare two live observations before
  // asking the game's own skill loader to retry a missing resource in this fight.
  private static var trackedEffects:Array = [];
  private static var missing:Object = {};
  private static var requested:Object = {};
  private static var inFight:Boolean = false;
  private static function effectHealth(app:Object,effects:Class):Object {
   var battle:Object=app.getModel(cls("def.ModelDef")["BATTLE"]);
   if (!battle || !battle.isFighting || !effects || !trackedEffects.length) {
    inFight=false;
    return null;
   }
   if (!inFight) { missing={}; requested={}; inFight=true; }
   var manager:Object=null;
   try { manager=cls("com.tencent.morefun.naruto.plugin.motion.manager.FightManagerCenter")["skillMgr"]; }
   catch(noManager:Error) {}
   var ready:int=0;
   var pending:int=0;
   var retried:int=0;
   var checked:Object={};
   var next:Object={};
   for each (var entry:Object in trackedEffects) {
    try {
     var fx:Object=effects["getEffectInfoById"](entry.id);
     if (!fx || !fx.res || String(fx.res)!=entry.res || checked[entry.id]) continue;
     checked[entry.id]=true;
     var url:String=String(fx.res);
     if (!/^(?:(?:https?:\/\/res\.huoying\.qq\.com\/)?NarutoBeta[\w.]+\/)?assets\/battle\/effect\/[\w.-]+\.swf$/.test(url)) continue;
     if (fx.resComplete || fx.domain) { ready++; continue; }
     pending++;
     next[url]=true;
     if (retried>=2 || !missing[url] || requested[url] || !manager || !manager.hasEventListener("resRequest")) continue;
     requested[url]=true;
     manager.getEffectInfo(entry.id);
     retried++;
    } catch(unavailable:Error) {}
   }
   missing=next;
   return {ready:ready,pending:pending,retried:retried};
  }
  private static var lastAssetKey:String = "";
  private static var lastAssetSnapshot:String = "";
  private static function animationFile(files:Class, value:*, output:Array, priority:int=2):void {
   if (!value) return;
   var raw:String = String(value).split("\\").join("/");
   var offset:int = raw.indexOf("assets/battle/");
   if (offset < 0 || raw.indexOf(".swf") < 0) return;
   var relative:String = raw.substr(offset).split("?")[0];
   var url:String = raw;
   var bytes:uint = 0;
   try { url = files["getQualifiedUrl"](relative); } catch (ignored:Error) {}
   try { bytes = files["getFileSize"](relative); } catch (noSize:Error) {}
   output.push({path:relative,url:url,bytes:bytes,priority:priority});
  }
  private static function animationRoster(app:Object, previous:String, assist:Boolean):String {
   var model:Object = app.getModel(cls("def.ModelDef")["NINJA_SELF"]);
   if (!model) {
    try { model=cls("ninja.model.NinjaModel")["instance"].model; } catch (missing:Error) {}
   }
   // Before the ninja panel initializes, the local player's formation can already be populated.
   var formation:Object = null;
   var player:Object=null;
   try { player=app.selfInfo; } catch (missingSelf:Error) {}
   if (model) {
    try {
     var formType:Class=cls("serverProto.formation.FormationType");
     formation=model.getFormation(formType["DEFAULT_FORMATION"]);
    } catch (noFormType:Error) { try { formation=model.getFormation(0); } catch(noDefault:Error) {} }
   }
   var source:String="model";
   if ((!formation || !formation.arranges || !formation.arranges.length) && player && "formationInfo" in player && player.formationInfo && player.formationInfo.arranges && player.formationInfo.arranges.length) {
    formation=player.formationInfo;
    source="self";
   }
   var members:Array=[];
   var slots:Object=formation && formation.arranges ? formation.arranges : [];
   if (slots.length>9) return json({status:"waiting",version:String(app.globelInfo.version),stage:"formation"});
   var local:Object=null;
   var partial:Boolean=false;
   for each (var slot:Object in slots) {
    if (!slot) continue;
    var n:Object=null;
    var expected:int=("ninjaId" in slot) ? int(slot.ninjaId) : 0;
    if (model) try { n=model.getNinja(slot.sequence); } catch (noSlot:Error) {}
    if (n && expected>0 && n.id!=expected) n=null;
    if (!n && player && "ninjaInfoList" in player) {
     if (!local) {
      local={};
      for each (var own:Object in player.ninjaInfoList) if (own && own.id) local[own.sequence]=own;
     }
     n=local[slot.sequence];
     if (n && expected>0 && n.id!=expected) n=null;
    }
    if (!n && expected>0) {
     var baseCfg:Object=null;
     try { baseCfg=cls("skill.config.NinjaSkillConfig")["instance"].getNinjaSkillCfg(expected); } catch(noBase:Error) {}
     n={id:expected,fashionId:("fashionId" in slot ? slot.fashionId : 0),majorSpecialSkill:0,beastKathaSkillId:0,ninjaSkillCFG:baseCfg};
     partial=true;
    }
    if (n && n.id) members.push(n);
    else return json({status:"waiting",version:String(app.globelInfo.version),stage:"members"});
   }
   if (!members.length && player && "ninjaInfoList" in player && player.ninjaInfoList) {
    for each (var active:Object in player.ninjaInfoList) {
     if (active && active.id && "isInFormation" in active && active.isInFormation) members.push(active);
    }
    if (members.length) source="self";
   }
   if (!members.length && model) {
    try {
     for each (var candidate:Object in model.list) {
      if (candidate && candidate.id && candidate.isInFormation) members.push(candidate);
     }
    } catch (noMembers:Error) {}
   }
   if (!members.length || members.length>9) return json({status:"waiting",version:String(app.globelInfo.version),stage:model ? "formation" : "model"});
   var files:Class = cls("com.tencent.morefun.framework.loader.FileManager");
   var roles:Class; var skills:Class; var effects:Class;
   var prefix:String = "com.tencent.morefun.naruto.plugin.motion.manager.";
   try { roles=cls(prefix+"ninja.NinjaConfig"); } catch (noRoles:Error) {}
   try { skills=cls(prefix+"skill.SkillConfig"); effects=cls(prefix+"effect.data.EffectConfig"); } catch (noSkills:Error) {}
   var roleReady:Boolean = roles && roles["inited"];
   var skillReady:Boolean = skills && effects && skills["inited"] && effects["inited"];
   var key:String = String(assist)+":"+String(app.globelInfo.version)+":"+source+":"+partial+":"+(formation ? formation.formationIndex : -1)+":"+roleReady+":"+skillReady;
   for each (var unit:Object in members) {
    key += ":"+unit.id+"-"+unit.fashionId+"-"+unit.majorSpecialSkill;
    if (skillReady) {
     try {
      var signature:Object=unit.ninjaSkillCFG;
      key += "-"+unit.beastKathaSkillId;
      if (signature) key += "/"+signature.specials+"/"+signature.normals+"/"+signature.skills;
     } catch(noSignature:Error) { key += "/pending"; }
    }
   }
   if (lastAssetKey == key && lastAssetSnapshot.length) {
    if (previous == key) return json({status:"same",health:assist ? effectHealth(app,skillReady ? effects : null) : null});
    return lastAssetSnapshot;
   }
   trackedEffects=[]; inFight=false;
   var rows:Array = [];
   for each (var member:Object in members) {
    var output:Array = [];
    var label:String = "";
    try { label=cls("user.data.NinjaInfoConfig")["getNinjaCfgInfo"](member.id).name; } catch (noName:Error) {}
    var res:Object = null;
    if (roleReady) {
     try { res=roles["getNinjaInfoById"](member.id).resCfgInfo; } catch (noRes:Error) {}
    }
    if (res) {
     animationFile(files,res.leftRes,output);
     animationFile(files,res.rightRes,output);
    } else animationFile(files,"assets/battle/role/left/"+member.id+".swf",output);
    if (skillReady) {
     var cfg:Object = null;
     try { cfg=member.ninjaSkillCFG; } catch (noCfg:Error) {}
     var ids:Array = [member.majorSpecialSkill,member.beastKathaSkillId];
     var priorityIds:Object={};
     priorityIds[member.majorSpecialSkill]=true;
     priorityIds[member.beastKathaSkillId]=true;
     if (cfg) for each (var special:int in cfg.specials) priorityIds[special]=true;
     var priorityEffects:Object={};
     if (cfg) ids=ids.concat(cfg.specials,cfg.normals,cfg.skills);
     var effectIds:Array = [];
     if (res) effectIds.push(res.skillActionEffect,res.beHitEffectId);
     var visited:Object = {};
     for (var index:int=0; index<ids.length && index<64; index++) {
      var sid:int = int(ids[index]);
      if (sid<=0 || visited[sid]) continue;
      visited[sid]=true;
      try {
       var info:Object=skills["getSkillInfo"](sid);
       effectIds=effectIds.concat(info.fullScreenEffectIdList,info.skillEffectIdList,info.skillIdleEffectId);
       if (priorityIds[sid]) for each (var part:int in info.skillEffectIdList) {
        if (!(part in priorityEffects)) priorityEffects[part]=1;
       }
       for each (var full:int in info.fullScreenEffectIdList) priorityEffects[full]=0;
       for each (var hit:Object in info.hitPointInfoList) {
        if (hit) effectIds.push(hit.majorHitEffectId,hit.minorHitEffectId);
       }
       if (info.specialSkillMapIds) for each (var follow:int in info.specialSkillMapIds) {
        if (follow>0 && !visited[follow]) { priorityIds[follow]=true; ids.push(follow); }
       }
       if (info.closeRefId>0 && !visited[info.closeRefId]) {
        priorityIds[info.closeRefId]=true;
        ids.push(info.closeRefId);
       }
      } catch (noSkill:Error) {}
     }
     var done:Object={};
     for each (var eid:int in effectIds) {
      if (eid<=0 || done[eid]) continue;
      done[eid]=true;
      try {
       var fx:Object=effects["getEffectInfoById"](eid);
       if (fx && fx.res) {
        var priority:int=(eid in priorityEffects)?int(priorityEffects[eid]):2;
        animationFile(files,fx.res,output,priority);
        if (assist) trackedEffects.push({id:eid,res:String(fx.res),priority:priority});
       }
      } catch (noEffect:Error) {}
     }
    }
    rows.push({id:String(member.id),name:label,files:output});
   }
   var shared:Array = [];
   for each (var file:String in ["battleRoleCommondRes","bitmapShare","vectorgraphShare","fightOverText"])
    animationFile(files,"assets/battle/share/"+file+".swf",shared);
   rows.push({id:"shared",name:"公共战斗资源",files:shared});
   if (assist) {
    trackedEffects.sortOn("priority",Array.NUMERIC);
    var unique:Array=[];
    var seenIds:Object={};
    for each (var tracked:Object in trackedEffects) {
     if (seenIds[tracked.id]) continue;
     seenIds[tracked.id]=true;
     unique.push(tracked);
     if (unique.length>=128) break;
    }
    trackedEffects=unique;
   }
   lastAssetSnapshot=json({status:"ok",key:key,source:source,partial:partial,skillReady:skillReady,version:String(app.globelInfo.version),rows:rows});
   lastAssetKey=key;
   return lastAssetSnapshot;
  }

  public static function run(action:String,value:String=""):String {
   try {
    var app:Object=cls("base.ApplicationData")["singleton"];
    if (action=="effectHealth") {
     if (!lastAssetKey.length || value!=lastAssetKey) return json({status:"refresh"});
     if (!trackedEffects.length) return json({status:"same",health:null});
     var config:Class=cls("com.tencent.morefun.naruto.plugin.motion.manager.effect.data.EffectConfig");
     return json({status:"same",health:effectHealth(app,config)});
    }
    if(action=="animationRoster" || action=="effectAssist")return animationRoster(app,value,action=="effectAssist");var b:Object=app.getModel(cls("def.ModelDef")["BATTLE"]);
    if(action=="watch"){
     if(!watched){
      if(!b)return json({status:"unsupported"});
      watchHandler=battleUpdated;
      b.addEventListener(cls("com.tencent.morefun.naruto.model.event.ModelEvent")["UPDATE"],watchHandler);watched=b;
     }
     return json({status:"ok",sequence:pendingId,bytes:pending?pending.length:0});
    }
    if(action=="watchStop"){if(watched)watched.removeEventListener(cls("com.tencent.morefun.naruto.model.event.ModelEvent")["UPDATE"],watchHandler);watched=null;watchHandler=null;fightFinished=false;pending=null;return json({status:"ok"});}
    if(action=="pendingFreeze"){if(!pending)return json({status:"empty"});frozen=pending;return json({status:"ok",bytes:frozen.length,sequence:pendingId});}
    if(action=="ack"){if(int(value)==pendingId)pending=null;return json({status:"ok"});}
    if(["playerReady","playerSpeed","loadBegin","loadChunk","play"].indexOf(action)>=0){var params:Object=cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")["singleton"].stage.getChildAt(0).loaderInfo.parameters;if(params.source!="replay" || params.ip!="127.0.0.1" || String(params.port)!="1")return json({status:"blocked",message:"只能在独立回放窗口播放录像"});}
    if(action=="playerSpeed"){var rate:int=int(value);if([1,2,4,8].indexOf(rate)<0)return json({status:"error"});var speed:Class=cls("com.tencent.morefun.naruto.plugin.battle.notice.SpeedUpNotice");new speed(rate).send();return json({status:"ok"});}
    if(action=="playerReady"){
     var info:Object=app.getPluginInfo(cls("def.PluginDef")["BATTLE"]);var sound:Object=app.getPluginInfo(cls("def.PluginDef")["SOUND"]);
     if(!hooked){try{var stage:Object=cls("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")["singleton"].stage;stage.getChildAt(0).loaderInfo.uncaughtErrorEvents.addEventListener(UncaughtErrorEvent.UNCAUGHT_ERROR,function(e:UncaughtErrorEvent):void{lastError=String(e.error);if(e.error is Error)lastError+=(e.error as Error).getStackTrace();});hooked=true;}catch(noStage:Error){}}
     var facade:Object=cls("com.tencent.morefun.framework.apf.core.facade.Facade")["getInstance"]();var loader:Object=facade.commandManager.loader;
     return json({status:info && sound && sound.status==6?"ok":"loading",battle:info?info.status:0,sound:sound?sound.status:0,error:lastError,loader:loader?{loaded:loader.loadedCount,total:loader.totalCount,percent:loader.percent,fails:String(loader.fails)}:null});
    }
    if(action=="loadBegin"){frozen=new ByteArray();return json({status:"ok"});}
    if(action=="loadChunk"){
     if(!frozen || value.length>65536 || value.length%2!=0 || frozen.length+value.length/2>16777216)return json({status:"error"});
     frozen.position=frozen.length;for(var h:int=0;h<value.length;h+=2)frozen.writeByte(parseInt(value.substr(h,2),16));return json({status:"ok"});
    }
    if(action=="play"){
     if(!frozen || frozen.length<20)return json({status:"error"});frozen.position=0;
     if(frozen.readUTFBytes(6)!="Noruto")return json({status:"error"});var version:String=frozen.readUTF();
     if(version!=app.globelInfo.version)return json({status:"error",message:"录像版本与当前资源不一致"});
     var size:Number=frozen.readDouble();if(size!=frozen.bytesAvailable)return json({status:"error"});
     var record:ByteArray=new ByteArray();frozen.readBytes(record);record.uncompress();
     record.position=0;var meta:Object=record.readObject();record.position=0;app.selfuin=meta.uin;app.selfRole=meta.role;app.selfSrv=meta.srv;
     var command:Class=cls("battle.command.OpenSharedBattleCommond");var cmd:Object=new command();cmd.recordData=record;cmd.call();
     return json({status:"ok",version:version});
    }
    if(action=="inspect"){
     var bytes:ByteArray=b.replayData as ByteArray;
     var replay:Boolean=false;try{replay=Boolean(cls("com.tencent.morefun.naruto.plugin.battle.data.BattleData")["singleton"].isReplay);if(replay)bytes=cls("com.tencent.morefun.naruto.plugin.battle.replayer.ReplayModel")["getInstance"]().replayData;}catch(missing:Error){}
     var frame:int=-1;var state:int=-1;try{var cm:Object=cls("com.tencent.morefun.framework.apf.core.facade.Facade")["getInstance"]().commandManager;frame=cm.retrieveExecuter("battleLogic").motionPlayer.rendererIndex;state=cls("com.tencent.morefun.naruto.plugin.battle.replayer.ReplayModel")["getInstance"]().state;}catch(noFrame:Error){}
     return json({status:"ok",frame:frame,state:state,replay:replay,fighting:b.isFighting,type:b.type,win:b.isWin,bytes:bytes?bytes.length:0,version:app.globelInfo.version});
    }
    if(action=="freeze"){
     if(b.isFighting || app.selfInfo.isBattling)return json({status:"blocked",message:"请等待战斗结束后保存"});
     frozen=copyRecord(b);return json({status:"ok",bytes:frozen.length,version:app.globelInfo.version,type:b.type,win:b.isWin});
    }
    if(action=="chunk"){
     if(!frozen)return json({status:"error"});var offset:int=int(value);if(offset<0 || offset>=frozen.length)return json({status:"error"});
     if(!hexBytes){
      hexBytes=[];
      for(var byteValue:uint=0;byteValue<256;byteValue++){
       var digits:String=byteValue.toString(16);
       hexBytes[byteValue]=digits.length==1?"0"+digits:digits;
      }
     }
     var end:int=Math.min(offset+32768,frozen.length);
     var hex:Array=new Array(end-offset);
     for(var i:int=offset;i<end;i++)hex[i-offset]=hexBytes[uint(frozen[i])];
     return json({status:"ok",hex:hex.join("")});
    }
    if(action=="release"){frozen=null;return json({status:"ok"});}
    return json({status:"unsupported"});
   }catch(e:Error){return json({status:"error",message:e.toString()});}
  }
 }
}
