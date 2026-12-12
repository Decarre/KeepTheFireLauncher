import java.nio.file.*;
import java.util.*;
import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.tags.DoABC2Tag;
import com.jpexs.decompiler.flash.abc.ABC;
import com.jpexs.decompiler.flash.abc.avm2.instructions.AVM2Instruction;
import com.jpexs.decompiler.flash.abc.types.traits.*;

// Keep all original method bodies; add only calls at the UI/list lifecycle points.
public class PatchFashionFilters {
 static AVM2Instruction ins(int op,int...args){return new AVM2Instruction(0,op,args);}
 static String name(ABC abc,int index){return abc.constants.getString(abc.constants.getMultiname(index).name_index);}
 static int trait(ABC abc,int cls,String name){return abc.instance_info.get(cls).instance_traits.traits.stream().filter(t->name(abc,t.name_index).equals(name)).findFirst().orElseThrow().name_index;}
 public static void main(String[] args)throws Exception{
  SWF.initPlayer();SWF swf;try(var in=Files.newInputStream(Path.of(args[0]))){swf=new SWF(in,false);}
  int edits=0;
  for(var pack:swf.getAS3Packs()){
   String full=pack.getClassPath().toString();
   if(!full.endsWith(".FashionComposePage")&&!full.endsWith(".FashionTransformPage")&&!full.endsWith(".FashionStrongPage"))continue;
   ABC abc=pack.abc;
   for(int c=0;c<abc.instance_info.size();c++){
    if(!name(abc,abc.instance_info.get(c).name_index).equals(full.substring(full.lastIndexOf('.')+1)))continue;
    int ui=trait(abc,c,"m_ui"),data=trait(abc,c,"_data"),refresh=trait(abc,c,"refresh");
    int helper=abc.constants.getPublicQnameId("EasyFashionFilters",true);
    int attach=abc.constants.getPublicQnameId("attach",true),filter=abc.constants.getPublicQnameId("filter",true),detach=abc.constants.getPublicQnameId("detach",true);
    for(var t:abc.instance_info.get(c).instance_traits.traits)if(t instanceof TraitMethodGetterSetter){
     var method=(TraitMethodGetterSetter)t;String n=name(abc,t.name_index);var body=abc.findBody(method.method_info);if(body==null)continue;
     var code=body.getCode();List<AVM2Instruction> patch=new ArrayList<>();int at=-1;
     if(n.equals("initUI")){
      at=code.code.size()-1;
      patch=List.of(ins(0x60,helper),ins(0xd0),ins(0x66,ui),ins(0xd0),ins(0x66,refresh),ins(0x4f,attach,2));
     }else if(n.equals("refresh")){
      for(int i=0;i<code.code.size();i++){var op=code.code.get(i);if((op.definition.instructionCode==0x46||op.definition.instructionCode==0x4f)&&name(abc,op.operands[0]).equals("sort")){
       // Original stack builder: this._data.sort(this.compareFunction).
       at=i-4;if(code.code.get(at).definition.instructionCode!=0xd0||code.code.get(at+1).definition.instructionCode!=0x66||code.code.get(at+1).operands[0]!=data)throw new IllegalStateException("Unknown sort shape");break;
      }}
      patch=List.of(ins(0xd0),ins(0x60,helper),ins(0xd0),ins(0x66,ui),ins(0xd0),ins(0x66,data),ins(0x46,filter,2),ins(0x61,data));
     }else if(n.equals("destory")){
      at=2; // after getlocal0/pushscope, before any UI is destroyed
      if(code.code.get(1).definition.instructionCode!=0x30)throw new IllegalStateException("Unknown method scope");
      patch=List.of(ins(0x60,helper),ins(0xd0),ins(0x66,ui),ins(0x4f,detach,1));
     }
     if(at>=0){for(var op:patch)body.insertInstruction(at++,op);body.max_stack=Math.max(body.max_stack,8);body.setModified();((DoABC2Tag)abc.parentTag).setModified(true);edits++;}
    }
   }
  }
  if(edits!=9)throw new IllegalStateException("Expected nine lifecycle edits, got "+edits);
  // Separate ABC retains the game's existing scope initialization.
  DoABC2Tag helper=new DoABC2Tag(swf);helper.name="EasyLauncher.fashionFilters";
  helper.setABC(new ABC(new com.jpexs.decompiler.flash.abc.ABCInputStream(new com.jpexs.helpers.MemoryInputStream(Files.readAllBytes(Path.of(args[1])))),swf,helper));
  int firstABC=0;while(firstABC<swf.getTags().size()&&!(swf.getTags().get(firstABC) instanceof DoABC2Tag))firstABC++;
  swf.addTag(firstABC,helper);
  swf.compression=com.jpexs.decompiler.flash.SWFCompression.ZLIB;
  try(var out=Files.newOutputStream(Path.of(args[2]))){swf.saveTo(out);}
  System.out.println("Patched fashion lifecycle: "+edits+" calls");
 }
}

