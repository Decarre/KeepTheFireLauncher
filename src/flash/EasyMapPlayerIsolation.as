package {
    import flash.events.DataEvent;
    import flash.utils.getDefinitionByName;

    public class EasyMapPlayerIsolation {
        private static var isolated:Boolean = false;
        private static var listening:Boolean = false;
        public static function install():void {}

        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function app():Object { return cls("base.ApplicationData")["singleton"]; }

        private static function worldMap():Boolean {
            try {
                var data:Object=app();
                var sceneId:int=int(data.globelInfo.sceneToId);
                if(!sceneId) sceneId=int(data.globelInfo.sceneId);
                return sceneId>0 && cls("world.SceneConfig")["isSceneType"](sceneId,cls("world.data.SceneType")["WORLD_SCENE"]);
            } catch(error:Error) { return false; }
        }

        public static function skipOrdinary():Boolean {
            if (!listening) {
                try {
                    var model:Object = app().getModel("player.PlayerModel");
                    model.addEventListener("easyMapPlayerIsolation", onPreference);
                    listening = true;
                    var preference:DataEvent = new DataEvent("easyReadMapPlayerPreference");
                    model.dispatchEvent(preference);
                    if (preference.data != "") isolated = preference.data == "true";
                } catch (error:Error) { return false; }
            }
            return isolated && worldMap();
        }

        private static function onPreference(event:DataEvent):void {
            var options:Array = event.data.split(",");
            event.data = apply(options[0] == "true", options[1] == "true", options[2]);
        }

        public static function apply(value:Boolean, sync:Boolean, nativeEye:String):String {
            var previous:Boolean = isolated;
            try {
                var data:Object = app();
                if (!data.selfInfo || (!sync && data.selfInfo.isBattling)) return "busy";
                isolated = value;
                if (previous != value && !data.selfInfo.isBattling && worldMap()) {
                    // Restored views inherit this setting when the native player list rebuilds.
                    if (!value && (nativeEye == "hide" || nativeEye == "show")) {
                        var model:Object = data.getModel("player.PlayerModel");
                        model.otherPlayersBodyVisible = nativeEye == "show";
                    }
                    var refresh:Class = cls("player.commands.RequestGetPlayerViewListCommand");
                    new refresh(false).call();
                }
                return "ok";
            } catch (error:Error) {
                isolated = previous;
                return "apply-error-" + error.errorID;
            }
        }

        private static function isSelf(key:Object, self:Object):Boolean {
            return key && self.equeal(key.uin,key.roleId,key.svrId);
        }

        public static function keepOwnTeams(rows:Array):Array {
            if(!rows || !rows.length || !skipOrdinary()) return rows;
            try {
                var data:Object=app();
                var teamId:String=data.getModel("player.PlayerModel").selfTeamId;
                var kept:Array=[];
                for each(var row:Object in rows) {
                    if(row && isOwnTeam(row,teamId,data.selfInfo)) kept.push(row);
                }
                return kept;
            } catch(error:Error) { return rows; }
        }

        private static function isOwnTeam(row:Object,teamId:String,self:Object):Boolean {
            if(teamId && String(row.teamId)==teamId) return true;
            if(row.captain && isSelf(row.captain.playerKey,self)) return true;
            for each(var member:Object in row.followMember) {
                if(member && isSelf(member.playerKey,self)) return true;
            }
            return false;
        }

        public static function skipShowInfo(response:Object):Boolean {
            if(!response || !response.serverMessage || !skipOrdinary()) return false;
            try {
                var payload:Object=response.serverMessage;
                var data:Object=app();
                var model:Object=data.getModel("player.PlayerModel");
                if(payload.hasTeamInfo && model.selfTeamId && String(payload.teamInfo.teamId)==model.selfTeamId) return false;
                if(payload.hasPlayerInfo){
                    var key:Object=payload.playerInfo.playerKey;
                    if(isSelf(key,data.selfInfo) || model.getGroupPlayer(key.uin,key.roleId,key.svrId)) return false;
                    var members:Object=cls("team.utils.TeamUtils")["model"].members;
                    for each(var member:Object in members) {
                        if(member.uin==key.uin && member.roleId==key.roleId && member.svrId==key.svrId) return false;
                    }
                }
                return true;
            } catch(error:Error) { return false; }
        }
    }
}
