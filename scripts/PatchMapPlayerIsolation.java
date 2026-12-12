import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.SWFCompression;
import com.jpexs.decompiler.flash.abc.ABC;
import com.jpexs.decompiler.flash.abc.ABCInputStream;
import com.jpexs.decompiler.flash.abc.avm2.instructions.AVM2Instruction;
import com.jpexs.decompiler.flash.abc.types.traits.TraitMethodGetterSetter;
import com.jpexs.decompiler.flash.tags.DoABC2Tag;
import com.jpexs.helpers.MemoryInputStream;

public class PatchMapPlayerIsolation {
    private static final String TARGET = "com.tencent.morefun.naruto.plugin.player.executers.PlayerProtoExecuter";
    private static final Set<String> METHODS = Set.of(
        "notfiyPlayerMove", "respondGetPlayerViewByPlayer", "notifyTeamMove", "notifyPlayerShowInfoChange"
    );

    private static AVM2Instruction ins(int opcode, int... operands) {
        return new AVM2Instruction(0, opcode, operands);
    }

    private static String name(ABC abc, int index) {
        return abc.constants.getString(abc.constants.getMultiname(index).name_index);
    }

    public static void main(String[] args) throws Exception {
        SWF.initPlayer();
        SWF movie;
        try (var in = Files.newInputStream(Path.of(args[0]))) { movie = new SWF(in, false); }
        int edited = 0;
        for (var pack : movie.getAS3Packs()) {
            if (!TARGET.equals(pack.getClassPath().toString())) continue;
            ABC abc = pack.abc;
            int helper = abc.constants.getPublicQnameId("EasyMapPlayerIsolation", true);
            for (var instance : abc.instance_info) {
                if (!"PlayerProtoExecuter".equals(name(abc, instance.name_index))) continue;
                for (var member : instance.instance_traits.traits) {
                    if (!(member instanceof TraitMethodGetterSetter method)) continue;
                    String methodName = name(abc, member.name_index);
                    if (!METHODS.contains(methodName)) continue;
                    var body = abc.findBody(method.method_info);
                    var code = body.getCode().code;
                    if (code.get(0).definition.instructionCode != 0xd0 || code.get(1).definition.instructionCode != 0x30)
                        throw new IllegalStateException("Expected normal method scope in " + methodName);
                    int at = 2;
                    if ("notifyTeamMove".equals(methodName)) {
                        int keep = abc.constants.getPublicQnameId("keepOwnTeams", true);
                        for (var opcode : List.of(ins(0x60, helper), ins(0xd1), ins(0x46, keep, 1), ins(0xd5)))
                            body.insertInstruction(at++, opcode);
                    } else {
                        boolean show = "notifyPlayerShowInfoChange".equals(methodName);
                        int skip = abc.constants.getPublicQnameId(show ? "skipShowInfo" : "skipOrdinary", true);
                        body.insertInstruction(at++, ins(0x60, helper));
                        if (show) body.insertInstruction(at++, ins(0xd1));
                        body.insertInstruction(at++, ins(0x46, skip, show ? 1 : 0));
                        var keepOriginal = ins(0x12, 0);
                        body.insertInstruction(at++, keepOriginal);
                        body.insertInstruction(at, ins(0x47));
                        keepOriginal.operands[0] = 1; // Jump past the inserted returnvoid.
                    }
                    body.max_stack = Math.max(body.max_stack, 3);
                    body.setModified();
                    ((DoABC2Tag) abc.parentTag).setModified(true);
                    edited++;
                }
            }
        }
        if (edited != METHODS.size()) throw new IllegalStateException("Missing player hooks: " + edited);
        var helper = new DoABC2Tag(movie);
        helper.flags = 1;
        helper.name = "EasyLauncher.mapPlayerIsolation";
        helper.setABC(new ABC(new ABCInputStream(new MemoryInputStream(Files.readAllBytes(Path.of(args[1])))), movie, helper));
        int at = 0;
        while (!(movie.getTags().get(at) instanceof DoABC2Tag)) at++;
        movie.addTag(at, helper);
        movie.compression = SWFCompression.ZLIB;
        try (var out = Files.newOutputStream(Path.of(args[2]))) { movie.saveTo(out); }
    }
}
