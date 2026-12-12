package player.commands {
    import base.ApplicationData;
    public class SetOtherPlayersBodyVisibleCommand {
        private var visible:Boolean;
        public function SetOtherPlayersBodyVisibleCommand(value:Boolean) { visible = value; }
        public function call():void { ApplicationData.singleton.player.otherPlayersBodyVisible = visible; ApplicationData.singleton.sets++; }
    }
}
