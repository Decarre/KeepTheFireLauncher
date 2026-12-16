package com.tencent.morefun.naruto.plugin.battle.data {
 public class BattleTypeGroup {
  public static var automatic:Boolean=false;
  public static function isEnableAutoType(type:int):Boolean {return type==7;}
  public static function getAutoStatus(type:int):Boolean {return automatic;}
 }
}
