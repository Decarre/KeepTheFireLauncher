import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.SWFCompression;
import com.jpexs.decompiler.flash.abc.ABC;
import com.jpexs.decompiler.flash.abc.ABCInputStream;
import com.jpexs.decompiler.flash.abc.avm2.instructions.AVM2Instruction;
import com.jpexs.decompiler.flash.abc.types.traits.TraitMethodGetterSetter;
import com.jpexs.decompiler.flash.abc.types.traits.Trait;
import com.jpexs.decompiler.flash.tags.DoABC2Tag;
import com.jpexs.helpers.MemoryInputStream;

public class PatchSecretRollEffect {
    private static final String CARD = "com.tencent.morefun.naruto.plugin.secretRoll.views.item.SecretRollItem";
    private static final String PANEL = "com.tencent.morefun.naruto.plugin.secretRoll.views.SecretRollMainView";

    private static String name(ABC abc, int index) {
        return abc.constants.getString(abc.constants.getMultiname(index).name_index);
    }

    private static AVM2Instruction op(int opcode, int... args) { return new AVM2Instruction(0, opcode, args); }

    private static int memberName(ABC abc, List<Trait> members, String member) {
        return members.stream().filter(trait -> member.equals(name(abc, trait.name_index)))
            .mapToInt(trait -> trait.name_index).findFirst().orElseThrow();
    }

    public static void main(String[] args) throws Exception {
        SWF.initPlayer();
        SWF movie;
        try (var input = Files.newInputStream(Path.of(args[0]))) { movie = new SWF(input, false); }
        int edited = 0;
        for (var pack : movie.getAS3Packs()) {
            String classPath = pack.getClassPath().toString();
            boolean card = CARD.equals(classPath);
            if (!card && !PANEL.equals(classPath)) continue;
            ABC abc = pack.abc;
            int helper = abc.constants.getPublicQnameId("EasySecretRollEffect", true);
            for (var instance : abc.instance_info) {
                if (!(card ? "SecretRollItem" : "SecretRollMainView").equals(name(abc, instance.name_index))) continue;
                List<Trait> members = instance.instance_traits.traits;
                for (var trait : members) {
                    if (!(trait instanceof TraitMethodGetterSetter method)) continue;
                    String methodName = name(abc, trait.name_index);
                    List<AVM2Instruction> hook;
                    if (card && "setData".equals(methodName)) {
                        int update = abc.constants.getPublicQnameId("update", true);
                        int view = memberName(abc, members, "view");
                        hook = List.of(op(0x60, helper), op(0xd0), op(0x66, view), op(0xd1), op(0x4f, update, 2));
                    } else if (!card && "updateLeftDatas".equals(methodName)) {
                        int bindTotal = abc.constants.getPublicQnameId("bindTotal", true);
                        int getView = memberName(abc, members, "getView");
                        int reels = memberName(abc, members, "reelDatas");
                        hook = List.of(op(0x60, helper), op(0xd0), op(0x46, getView, 0), op(0xd0), op(0x66, reels), op(0x4f, bindTotal, 2));
                    } else if (!card && "onScreenResize".equals(methodName)) {
                        int positionTotal = abc.constants.getPublicQnameId("positionTotal", true);
                        int getView = memberName(abc, members, "getView");
                        hook = List.of(op(0x60, helper), op(0xd0), op(0x46, getView, 0), op(0x4f, positionTotal, 1));
                    } else continue;
                    var body = abc.findBody(method.method_info);
                    var code = body.getCode().code;
                    int at = code.size() - 1;
                    if (code.get(at).definition.instructionCode != 0x47) throw new IllegalStateException("Expected terminal returnvoid");
                    for (var instruction : hook) body.insertInstruction(at++, instruction);
                    body.max_stack = Math.max(body.max_stack, 3);
                    body.setModified();
                    ((DoABC2Tag) abc.parentTag).setModified(true);
                    edited++;
                }
            }
        }
        if (edited != 3) throw new IllegalStateException("Expected three secret roll hooks, found " + edited);
        var helper = new DoABC2Tag(movie);
        helper.flags = 1;
        helper.name = "EasyLauncher.secretRollEffect";
        helper.setABC(new ABC(new ABCInputStream(new MemoryInputStream(Files.readAllBytes(Path.of(args[1])))), movie, helper));
        int at = 0;
        while (!(movie.getTags().get(at) instanceof DoABC2Tag)) at++;
        movie.addTag(at, helper);
        movie.compression = SWFCompression.ZLIB;
        try (var output = Files.newOutputStream(Path.of(args[2]))) { movie.saveTo(output); }
    }
}
