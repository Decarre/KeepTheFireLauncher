package base {
    public final class ApplicationData {
        public static const singleton:ApplicationData = new ApplicationData();
        public const selfInfo:Object = {isBattling:false, isInDungeon:false, level:90,
            getPosition:function():Object { return {x:1,y:2}; }};
        public const globelInfo:Object = {sceneId:1,sceneToId:0};
        private const tasks:Object = {escortRemainderNum:1,escortFreeAcceptRemainderNum:1,escortRefreshNum:0,
            getTaskInfosByType:function(id:int):Array { return []; }};
        private const player:Object = {otherPlayersBodyVisible:true};
        public function getModel(key:String):Object {
            if (key == "tasks") return tasks;
            if (key == "activities") return null;
            return key == "player.PlayerModel" ? player : {isJoined:false};
        }
    }
}
