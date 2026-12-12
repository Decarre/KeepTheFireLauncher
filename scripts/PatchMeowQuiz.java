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

public class PatchMeowQuiz {
    private static final String PREFIX = "com.tencent.morefun.naruto.plugin.knowledgeTest.";
    private static final String PANEL = PREFIX + "view.scene.KnowledgeTestMainView";
    private static final String EXECUTER = PREFIX + "executer.KnowledgeTestViewExecuter";
    private static final String NETWORK = PREFIX + "executer.KnowledgeTestNetExecuter";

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
            boolean panel = PANEL.equals(classPath);
            boolean network = NETWORK.equals(classPath);
            if (!panel && !network && !EXECUTER.equals(classPath)) continue;
            ABC abc = pack.abc;
            int helper = abc.constants.getPublicQnameId("EasyMeowQuiz", true);
            for (var instance : abc.instance_info) {
                if (!classPath.substring(classPath.lastIndexOf('.') + 1).equals(name(abc, instance.name_index))) continue;
                List<Trait> members = instance.instance_traits.traits;
                for (var trait : members) {
                    if (!(trait instanceof TraitMethodGetterSetter method)) continue;
                    String methodName = name(abc, trait.name_index);
                    List<AVM2Instruction> hook;
                    if (panel && "setData".equals(methodName)) {
                        hook = List.of(op(0x60, helper), op(0xd0), op(0x4f, abc.constants.getPublicQnameId("enter", true), 1));
                    } else if (panel && "showQuestionCounter".equals(methodName)) {
                        int rank = memberName(abc, members, "mRankModel");
                        int question = abc.constants.getPublicQnameId("question", true);
                        int counter = memberName(abc, members, "mTimeCounter");
                        hook = List.of(op(0x60, helper), op(0xd0), op(0xd0), op(0x66, rank), op(0x66, question),
                            op(0xd0), op(0x66, counter), op(0x4f, abc.constants.getPublicQnameId("tick", true), 3));
                    } else if (panel && "destroy".equals(methodName)) {
                        hook = List.of(op(0x60, helper), op(0xd0), op(0x4f, abc.constants.getPublicQnameId("leave", true), 1));
                    } else if (network && "onNextQuestion".equals(methodName)) {
                        int rank = memberName(abc, members, "mRankModel");
                        int question = abc.constants.getPublicQnameId("question", true);
                        hook = List.of(op(0x60, helper), op(0xd0), op(0x66, rank), op(0x66, question),
                            op(0xd1), op(0x4f, abc.constants.getPublicQnameId("reveal", true), 2));
                    } else if (!panel && !network && "gameOver".equals(methodName)) {
                        hook = List.of(op(0x60, helper), op(0x4f, abc.constants.getPublicQnameId("gameOver", true), 0));
                    } else continue;
                    var body = abc.findBody(method.method_info);
                    var code = body.getCode().code;
                    if (code.get(0).definition.instructionCode != 0xd0 || code.get(1).definition.instructionCode != 0x30) throw new IllegalStateException("Expected method scope setup in " + methodName);
                    int at = 2;
                    for (var instruction : hook) body.insertInstruction(at++, instruction);
                    body.max_stack = Math.max(body.max_stack, 4);
                    body.setModified();
                    ((DoABC2Tag) abc.parentTag).setModified(true);
                    edited++;
                }
            }
        }
        if (edited != 5) throw new IllegalStateException("Expected five Meow Quiz hooks, found " + edited);
        var helper = new DoABC2Tag(movie);
        helper.flags = 1;
        helper.name = "EasyLauncher.meowQuiz";
        helper.setABC(new ABC(new ABCInputStream(new MemoryInputStream(Files.readAllBytes(Path.of(args[1])))), movie, helper));
        int at = 0;
        while (!(movie.getTags().get(at) instanceof DoABC2Tag)) at++;
        movie.addTag(at, helper);
        movie.compression = SWFCompression.ZLIB;
        try (var output = Files.newOutputStream(Path.of(args[2]))) { movie.saveTo(output); }
    }
}
