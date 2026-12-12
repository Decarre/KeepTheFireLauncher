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

public class PatchMissionCards {
    private static final String PACKAGE = "com.tencent.morefun.naruto.plugin.operatingActivity.activitys.christmas.";
    private static final Set<String> REPLIES = Set.of("onGetTaskRet", "deleteTaskRet", "onSendTaskRet");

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
            boolean view = path.equals(PACKAGE + "item.ChristmasTaskView");
            if (!view && !path.equals(PACKAGE + "ChristmasProtoExecuter")) continue;
            ABC abc = pack.abc;
            String className = path.substring(path.lastIndexOf('.') + 1);
            for (var instance : abc.instance_info) {
                if (!className.equals(name(abc, instance.name_index))) continue;
                for (var member : instance.instance_traits.traits) {
                    if (!(member instanceof TraitMethodGetterSetter method)) continue;
                    String methodName = name(abc, member.name_index);
                    if (view ? !"initUI".equals(methodName) : !REPLIES.contains(methodName)) continue;
                    var body = abc.findBody(method.method_info);
                    int helper = abc.constants.getPublicQnameId("EasyMissionCards", true);
                    if (view) {
                        int content = abc.constants.getPublicQnameId("content", true);
                        int attach = abc.constants.getPublicQnameId("attach", true);
                        append(body, List.of(ins(0x60, helper), ins(0xd0), ins(0xd0), ins(0x66, content), ins(0x4f, attach, 2)));
                    } else {
                        int reply = abc.constants.getPublicQnameId("reply", true);
                        append(body, List.of(ins(0x60, helper), ins(0xd1), ins(0x4f, reply, 1)));
                        if ("onGetTaskRet".equals(methodName)) {
                            if (body.getCode().code.get(1).definition.instructionCode != 0x30)
                                throw new IllegalStateException("Expected method scope");
                            int consume = abc.constants.getPublicQnameId("consumeFull", true);
                            var skip = ins(0x12, 0);
                            int at = 2;
                            for (var instruction : List.of(ins(0x60, helper), ins(0xd1), ins(0x46, consume, 1), skip, ins(0x47)))
                                body.insertInstruction(at++, instruction);
                            skip.operands[0] = 1; // Jump past the added returnvoid if the reply was not consumed.
                        }
                    }
                    body.max_stack = Math.max(body.max_stack, 4);
                    body.setModified();
                    ((DoABC2Tag) abc.parentTag).setModified(true);
                    edits++;
                }
            }
        }
        if (edits != 4) throw new IllegalStateException("Expected four hooks, got " + edits);
        var helper = new DoABC2Tag(movie);
        helper.flags = 1;
        helper.name = "EasyLauncher.missionCards";
        helper.setABC(new ABC(new ABCInputStream(new MemoryInputStream(Files.readAllBytes(Path.of(args[1])))), movie, helper));
        int firstABC = 0;
        while (!(movie.getTags().get(firstABC) instanceof DoABC2Tag)) firstABC++;
        movie.addTag(firstABC, helper);
        movie.compression = SWFCompression.ZLIB;
        try (var out = Files.newOutputStream(Path.of(args[2]))) { movie.saveTo(out); }
    }
}
