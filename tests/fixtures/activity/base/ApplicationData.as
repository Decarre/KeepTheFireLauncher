package base {
    import flash.display.Sprite;
    public class ApplicationData {
        public static var singleton:Object={selfInfo:{isBattling:false},globelInfo:{sceneId:31,sceneToId:0},getModel:function(name:String):Object{return name=="AI" ? ai : name=="player.PlayerModel" ? player : battle;}};
        public static var ai:Object;
        public static var player:Object={selfPlayer:null};
        public static var battle:Object={isFighting:false,type:7};
    }
}
