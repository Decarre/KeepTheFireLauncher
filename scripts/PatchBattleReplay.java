import java.nio.file.*;
import java.util.*;
import com.jpexs.decompiler.flash.*;
import com.jpexs.decompiler.flash.abc.*;
import com.jpexs.decompiler.flash.abc.avm2.instructions.*;
import com.jpexs.decompiler.flash.abc.types.traits.*;
import com.jpexs.decompiler.flash.tags.*;
// Used only by the isolated replay window. The live game's battle module is untouched.
public class PatchBattleReplay {
 static String name(ABC a,int n){return a.constants.getString(a.constants.getMultiname(n).name_index);}
 public static void main(String[] args)throws Exception{
  SWF.initPlayer();SWF s;try(var in=Files.newInputStream(Path.of(args[0]))){s=new SWF(in,false);}int removed=0,prepared=0,buttons=0;
  for(var p:s.getAS3Packs())if(p.getClassPath().toString().equals("com.tencent.morefun.naruto.plugin.battle.BattlePlugin")){
   ABC a=p.abc;for(var c:a.instance_info)if(name(a,c.name_index).equals("BattlePlugin"))for(var t:c.instance_traits.traits)if(t instanceof TraitMethodGetterSetter && name(a,t.name_index).equals("initialize")){
    var b=a.findBody(((TraitMethodGetterSetter)t).method_info);var code=b.getCode();
    for(int i=code.code.size()-1;i>=1;i--){var op=code.code.get(i);if(op.definition.instructionCode!=0x5d || !Set.of("ServerExecuter","PerwarServerExecuter","TestExecuter","CosHttpExecuter").contains(name(a,op.operands[0])))continue;
     if(code.code.get(i-1).definition.instructionCode!=0xd0 || code.code.get(i+1).definition.instructionCode!=0x4a || code.code.get(i+2).definition.instructionCode!=0x4f)throw new IllegalStateException("Unknown battle initializer layout");
     for(int j=0;j<4;j++)b.removeInstruction(i-1);removed++;
    }
    int helper=a.constants.getPublicQnameId("EasyBattleReplay",true),prepare=a.constants.getPublicQnameId("preparePlayer",true);
    // After pushscope; the helper supplies the configuration normally installed by login.
    b.insertInstruction(2,new AVM2Instruction(0,0x4f,new int[]{prepare,0}));b.insertInstruction(2,new AVM2Instruction(0,0x60,new int[]{helper}));prepared++;
    b.max_stack=Math.max(b.max_stack,4);b.setModified();((DoABC2Tag)a.parentTag).setModified(true);
   }
  }
  for(var p:s.getAS3Packs())if(p.getClassPath().toString().equals("com.tencent.morefun.naruto.plugin.battle.replayer.ReplayerView")){
   ABC a=p.abc;for(var c:a.instance_info)if(name(a,c.name_index).equals("ReplayerView")){
    for(var t:c.instance_traits.traits)if(t instanceof TraitMethodGetterSetter && name(a,t.name_index).equals("switchState")){
     var b=a.findBody(((TraitMethodGetterSetter)t).method_info);var code=b.getCode();
     for(int i=code.code.size()-1;i>1;i--)if(code.code.get(i).definition.instructionCode==0x61 && name(a,code.code.get(i).operands[0]).equals("visible")){
      if(code.code.get(i-1).definition.instructionCode==0x96){b.removeInstruction(i-1);i--;}else if(code.code.get(i-1).definition.instructionCode==0xd1)b.insertInstruction(i,new AVM2Instruction(0,0x96,new int[0]));else throw new IllegalStateException("Unknown replay button layout");buttons++;
     }b.setModified();((DoABC2Tag)a.parentTag).setModified(true);
    }
    int bar=c.instance_traits.traits.stream().filter(t->name(a,t.name_index).equals("_brBar")).findFirst().orElseThrow().name_index;
    var b=a.findBody(c.iinit_index);int at=b.getCode().code.size()-1,visible=a.constants.getPublicQnameId("visible",true);
    for(var op:List.of(new AVM2Instruction(0,0xd0,new int[0]),new AVM2Instruction(0,0x66,new int[]{bar}),new AVM2Instruction(0,0x27,new int[0]),new AVM2Instruction(0,0x61,new int[]{visible})))b.insertInstruction(at++,op);
    b.max_stack=Math.max(b.max_stack,2);b.setModified();((DoABC2Tag)a.parentTag).setModified(true);
   }
  }
  if(removed!=4 || prepared!=1 || buttons!=2)throw new IllegalStateException("Replay adapter did not match: "+removed+"/"+prepared+"/"+buttons);
  s.compression=SWFCompression.ZLIB;try(var out=Files.newOutputStream(Path.of(args[1]))){s.saveTo(out);}System.out.println("Isolated replay adapter built");
 }
}
