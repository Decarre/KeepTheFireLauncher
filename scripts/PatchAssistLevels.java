import java.nio.file.*;
import java.util.*;
import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.tags.DoABC2Tag;
import com.jpexs.decompiler.flash.abc.ABC;
import com.jpexs.decompiler.flash.abc.avm2.instructions.AVM2Instruction;
import com.jpexs.decompiler.flash.abc.types.traits.*;

// Keep all original method bodies; add only calls at the UI/list lifecycle points.
public class PatchAssistLevels {
 static AVM2Instruction ins(int op,int...args){return new AVM2Instruction(0,op,args);}
 static String name(ABC abc,int index){return abc.constants.getString(abc.constants.getMultiname(index).name_index);}
 static int trait(ABC abc,int cls,String name){return abc.instance_info.get(cls).instance_traits.traits.stream().filter(t->name(abc,t.name_index).equals(name)).findFirst().orElseThrow().name_index;}
 public static void main(String[] args)throws Exception{
  SWF.initPlayer();SWF swf;try(var in=Files.newInputStream(Path.of(args[0]))){swf=new SWF(in,false);}
  int edits=0;
  for(var pack:swf.getAS3Packs()){
   String full=pack.getClassPath().toString();
   if(!full.equals("com.tencent.morefun.naruto.plugin.ninjaAid.view.render.NinjaListRender"))continue;
   ABC abc=pack.abc;
   for(int c=0;c<abc.instance_info.size();c++){
    if(!name(abc,abc.instance_info.get(c).name_index).equals("NinjaListRender"))continue;
    int view=trait(abc,c,"view");
    int helper=abc.constants.getPublicQnameId("EasyAssistLevels",true),update=abc.constants.getPublicQnameId("update",true);
    for(var t:abc.instance_info.get(c).instance_traits.traits)if(t instanceof TraitMethodGetterSetter && name(abc,t.name_index).equals("data") && t.kindType==3){
     var body=abc.findBody(((TraitMethodGetterSetter)t).method_info);
     var code=body.getCode();int at=code.code.size()-1;
     if(code.code.get(at).definition.instructionCode!=0x47)throw new IllegalStateException("Unknown setter end");
     for(var op:List.of(ins(0x60,helper),ins(0xd0),ins(0x66,view),ins(0xd1),ins(0x4f,update,2)))body.insertInstruction(at++,op);
     body.max_stack=Math.max(body.max_stack,8);body.setModified();((DoABC2Tag)abc.parentTag).setModified(true);edits++;
    }
   }
  }
  if(edits!=1)throw new IllegalStateException("Expected one card setter edit, got "+edits);
  // Separate ABC retains the game's existing scope initialization.
  DoABC2Tag helper=new DoABC2Tag(swf);helper.name="EasyLauncher.assistLevels";
  helper.setABC(new ABC(new com.jpexs.decompiler.flash.abc.ABCInputStream(new com.jpexs.helpers.MemoryInputStream(Files.readAllBytes(Path.of(args[1])))),swf,helper));
  int firstABC=0;while(firstABC<swf.getTags().size()&&!(swf.getTags().get(firstABC) instanceof DoABC2Tag))firstABC++;
  swf.addTag(firstABC,helper);
  swf.compression=com.jpexs.decompiler.flash.SWFCompression.ZLIB;
  try(var out=Files.newOutputStream(Path.of(args[2]))){swf.saveTo(out);}
  System.out.println("Patched assistance cards: "+edits+" calls");
 }
}

