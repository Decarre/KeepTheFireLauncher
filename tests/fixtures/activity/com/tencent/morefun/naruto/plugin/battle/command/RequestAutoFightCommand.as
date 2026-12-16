package com.tencent.morefun.naruto.plugin.battle.command {
 import com.tencent.morefun.naruto.plugin.battle.data.BattleTypeGroup;
 public class RequestAutoFightCommand {
  public function call():void {BattleTypeGroup.automatic=!BattleTypeGroup.automatic;}
 }
}
