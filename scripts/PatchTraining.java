import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.SWFCompression;
import com.jpexs.decompiler.flash.abc.ABC;
import com.jpexs.decompiler.flash.abc.ABCInputStream;
import com.jpexs.decompiler.flash.abc.avm2.instructions.AVM2Instruction;
import com.jpexs.decompiler.flash.abc.types.MethodBody;
import com.jpexs.decompiler.flash.abc.types.traits.TraitMethodGetterSetter;
import com.jpexs.decompiler.flash.tags.DoABC2Tag;
import com.jpexs.helpers.MemoryInputStream;

public class PatchTraining {
    private static AVM2Instruction ins(int opcode, int... operands) {
        return new AVM2Instruction(0, opcode, operands);
    }

    private static String name(ABC abc, int index) {
        return abc.constants.getString(abc.constants.getMultiname(index).name_index);
    }

    private static void append(MethodBody body, List<AVM2Instruction> instructions) {
        var code = body.getCode().code;
        int at = code.size() - 1;
        if (code.get(at).definition.instructionCode != 0x47) throw new IllegalStateException("Expected returnvoid");
        for (var instruction : instructions) body.insertInstruction(at++, instruction);
    }

    public static void main(String[] args) throws Exception {
        SWF.initPlayer();
        SWF movie;
        try (var in = Files.newInputStream(Path.of(args[0]))) { movie = new SWF(in, false); }
        int edits = 0;
        for (var pack : movie.getAS3Packs()) {
            String path = pack.getClassPath().toString();
            if (!path.endsWith(".ninjaPropsTraining2.NinjaPropsTrainingView2") &&
                !path.endsWith(".ninjaPropsTraining.NinjaPropsTrainingView")) continue;
            ABC abc = pack.abc;
            String className = path.substring(path.lastIndexOf('.') + 1);
            for (var instance : abc.instance_info) {
                if (!className.equals(name(abc, instance.name_index))) continue;
                var fields = new java.util.HashMap<String,Integer>();
                for (var field : instance.instance_traits.traits)
                    fields.put(name(abc,field.name_index),field.name_index);
                for (var member : instance.instance_traits.traits) {
                    if (!(member instanceof TraitMethodGetterSetter method)) continue;
                    String methodName = name(abc, member.name_index);
                    String hook=switch(methodName){
                        case "initUI" -> "bind";
                        case "gameEnd" -> "finish";
                        case "gameLoop" -> "tick";
                        case "refresh" -> "refresh";
                        case "destroy" -> "unbind";
                        default -> null;
                    };
                    if(hook==null)continue;
                    var body=abc.findBody(method.method_info);
                    var argsToLoad=new java.util.ArrayList<String>();
                    argsToLoad.add("_ui");
                    if(hook.equals("bind"))argsToLoad.add("_startBtn");
                    if(hook.equals("tick")){argsToLoad.add("_lockTarget");argsToLoad.add("_pauseThumb");}
                    if(hook.equals("refresh"))argsToLoad.add("_rsp");
                    var add=new java.util.ArrayList<AVM2Instruction>();
                    add.add(ins(0x60,abc.constants.getPublicQnameId("EasyWeaponTraining",true)));
                    for(String field:argsToLoad){add.add(ins(0xd0));add.add(ins(0x66,fields.get(field)));}
                    add.add(ins(0x4f,abc.constants.getPublicQnameId(hook,true),argsToLoad.size()));
                    if(hook.equals("finish")||hook.equals("unbind")){
                        if(body.getCode().code.get(1).definition.instructionCode!=0x30)throw new IllegalStateException("scope");
                        int offset=2;
                        for(var instruction:add)body.insertInstruction(offset++,instruction);
                    }else append(body,add);
                    body.max_stack = Math.max(body.max_stack, 4);
                    body.setModified();
                    ((DoABC2Tag) abc.parentTag).setModified(true);
                    edits++;
                }
            }
        }
        if (edits != 10) throw new IllegalStateException("Expected ten hooks, got " + edits);
        var helper = new DoABC2Tag(movie);
        helper.flags = 1;
        helper.name = "EasyLauncher.weaponTraining";
        helper.setABC(new ABC(new ABCInputStream(new MemoryInputStream(Files.readAllBytes(Path.of(args[1])))), movie, helper));
        int firstABC = 0;
        while (!(movie.getTags().get(firstABC) instanceof DoABC2Tag)) firstABC++;
        movie.addTag(firstABC, helper);
        movie.compression = SWFCompression.ZLIB;
        try (var out = Files.newOutputStream(Path.of(args[2]))) { movie.saveTo(out); }
    }
}
