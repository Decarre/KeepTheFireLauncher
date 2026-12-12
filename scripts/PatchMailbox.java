import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.ArrayList;
import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.SWFCompression;
import com.jpexs.decompiler.flash.abc.ABC;
import com.jpexs.decompiler.flash.abc.ABCInputStream;
import com.jpexs.decompiler.flash.abc.avm2.instructions.AVM2Instruction;
import com.jpexs.decompiler.flash.abc.types.traits.TraitMethodGetterSetter;
import com.jpexs.decompiler.flash.abc.types.traits.Trait;
import com.jpexs.decompiler.flash.tags.DoABC2Tag;
import com.jpexs.helpers.MemoryInputStream;

public class PatchMailbox {
    private static final String VIEW = "com.tencent.morefun.naruto.plugin.mail.view.";
    private static final String STORAGE = VIEW + "ItemStorageBox";
    private static final String GIFT = VIEW + "itemStorageContent.MailItemGiftRender";

    private static String name(ABC abc, int index) {
        return abc.constants.getString(abc.constants.getMultiname(index).name_index);
    }

    private static AVM2Instruction op(int opcode, int... args) {
        return new AVM2Instruction(0, opcode, args);
    }

    private static int member(ABC abc, List<Trait> traits, String name) {
        return traits.stream().filter(trait -> name.equals(name(abc, trait.name_index)))
            .mapToInt(trait -> trait.name_index).findFirst().orElseThrow();
    }

    public static void main(String[] args) throws Exception {
        SWF.initPlayer();
        SWF movie;
        try (var input = Files.newInputStream(Path.of(args[0]))) { movie = new SWF(input, false); }
        int edited = 0;
        for (var pack : movie.getAS3Packs()) {
            String path = pack.getClassPath().toString();
            boolean storage = STORAGE.equals(path);
            if (!storage && !GIFT.equals(path)) continue;
            ABC abc = pack.abc;
            for (var instance : abc.instance_info) {
                if (!path.substring(path.lastIndexOf('.') + 1).equals(name(abc, instance.name_index))) continue;
                var traits = instance.instance_traits.traits;
                for (var trait : traits) {
                    if (!(trait instanceof TraitMethodGetterSetter method)) continue;
                    String methodName = name(abc, trait.name_index);
                    var hook = new ArrayList<AVM2Instruction>();
                    int helper = abc.constants.getPublicQnameId("EasyMailAssist", true);
                    hook.add(op(0x60, helper));
                    boolean guard = false;
                    if (storage && "updateExtractAllButtonState".equals(methodName)) {
                        hook.add(op(0xd0));
                        hook.add(op(0xd1));
                        for (String field : List.of("extractAllBtn", "delAllBtn", "onExtractAllBtnClick")) {
                            hook.add(op(0xd0));
                            hook.add(op(0x66, member(abc, traits, field)));
                        }
                        hook.add(op(0x4f, abc.constants.getPublicQnameId("sync", true), 5));
                    } else if (storage && "onExtractAllBtnClick".equals(methodName)) {
                        hook.addAll(List.of(op(0xd0), op(0xd1), op(0xd0),
                            op(0x66, member(abc, traits, "lockBtn")),
                            op(0x46, abc.constants.getPublicQnameId("onExtract", true), 3)));
                        guard = true;
                    } else if (storage && "destroy".equals(methodName)) {
                        hook.addAll(List.of(op(0xd0), op(0x4f, abc.constants.getPublicQnameId("dispose", true), 1)));
                    } else if ((storage && "onDelAllBtnClick".equals(methodName)) ||
                               (!storage && "onExtractItemBtnClick".equals(methodName))) {
                        hook.add(op(0x46, abc.constants.getPublicQnameId("busy", true), 0));
                        guard = true;
                    } else continue;
                    if (guard) hook.addAll(List.of(op(0x12, 0), op(0x47)));
                    var body = abc.findBody(method.method_info);
                    var code = body.getCode().code;
                    if (code.get(0).definition.instructionCode != 0xd0 || code.get(1).definition.instructionCode != 0x30)
                        throw new IllegalStateException("Unexpected method scope: " + methodName);
                    int at = 2;
                    for (var instruction : hook) body.insertInstruction(at++, instruction);
                    if (guard) code.get(at - 2).operands[0] = 1;
                    body.max_stack = Math.max(body.max_stack, 6);
                    body.setModified();
                    ((DoABC2Tag) abc.parentTag).setModified(true);
                    edited++;
                }
            }
        }
        if (edited != 5) throw new IllegalStateException("Expected five attachment warehouse hooks, found " + edited);
        var helper = new DoABC2Tag(movie);
        helper.flags = 1;
        helper.name = "EasyLauncher.mailbox";
        helper.setABC(new ABC(new ABCInputStream(new MemoryInputStream(Files.readAllBytes(Path.of(args[1])))), movie, helper));
        int at = 0;
        while (!(movie.getTags().get(at) instanceof DoABC2Tag)) at++;
        movie.addTag(at, helper);
        movie.compression = SWFCompression.ZLIB;
        try (var output = Files.newOutputStream(Path.of(args[2]))) { movie.saveTo(output); }
    }
}
