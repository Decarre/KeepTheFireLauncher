import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.SWFCompression;
import com.jpexs.decompiler.flash.abc.ABC;
import com.jpexs.decompiler.flash.abc.avm2.instructions.AVM2Instruction;
import com.jpexs.decompiler.flash.abc.types.MethodBody;
import com.jpexs.decompiler.flash.abc.types.traits.TraitMethodGetterSetter;
import com.jpexs.decompiler.flash.abc.types.traits.Trait;
import com.jpexs.decompiler.flash.tags.DoABC2Tag;

// Keep the native filters and refresh the cached training list when its page is shown.
public class PatchNinjaPins {
    private static final String PAGES = "com.tencent.morefun.naruto.plugin.ninja.view.pages.";

    private static String name(ABC abc, int index) {
        return abc.constants.getString(abc.constants.getMultiname(index).name_index);
    }

    private static AVM2Instruction op(int opcode, int... args) {
        return new AVM2Instruction(0, opcode, args);
    }

    private static int member(ABC abc, String className, String memberName) {
        return abc.instance_info.stream().filter(type -> name(abc, type.name_index).equals(className))
            .flatMap(type -> type.instance_traits.traits.stream())
            .filter(trait -> name(abc, trait.name_index).equals(memberName))
            .findFirst().orElseThrow().name_index;
    }

    private static void insertAtTarget(MethodBody body, int at, List<AVM2Instruction> hook) {
        var code = body.getCode().code;
        var anchor = code.get(at);
        Map<Long, AVM2Instruction> byAddress = new HashMap<>();
        for (var instruction : code) byAddress.put(instruction.getAddress(), instruction);
        Map<AVM2Instruction, List<AVM2Instruction>> branches = new HashMap<>();
        for (var instruction : code) {
            var offsets = instruction.getOffsets();
            if (offsets.isEmpty()) continue;
            branches.put(instruction, offsets.stream().map(byAddress::get).toList());
        }
        // Inserting directly keeps the original instruction's width in the offset map.
        // An existing jump to that instruction must run the hook before the instruction.
        for (var instruction : hook) body.insertInstruction(at++, instruction, false);
        for (var branch : branches.entrySet()) {
            var expected = branch.getValue().stream().map(target -> {
                if (target == null) throw new IllegalStateException("Original jump was not on an instruction boundary");
                return (target == anchor ? hook.get(0) : target).getAddress();
            }).toList();
            if (!expected.equals(branch.getKey().getOffsets()))
                throw new IllegalStateException("Pin hook changed an original control-flow target");
        }
    }

    private static int hookList(ABC abc, MethodBody body, int helper, int model, int refresh, boolean training) {
        int order = abc.constants.getPublicQnameId(training ? "orderTraining" : "order", true);
        int rows = body.max_regs++;
        var code = body.getCode().code;
        int edits = 0;
        for (int i = code.size() - 1; i >= 0; i--) {
            var ins = code.get(i);
            if (ins.definition.instructionCode != 0x61 || !"dataProvider".equals(name(abc, ins.operands[0]))) continue;
            var hook = new ArrayList<>(List.of(op(0x63, rows), op(0x60, helper), op(0x62, rows), op(0xd0)));
            if (!training) hook.add(op(0x66, model));
            hook.addAll(List.of(op(0xd0), op(0x66, refresh), op(0x46, order, 3)));
            insertAtTarget(body, i, hook);
            edits++;
        }
        return edits;
    }

    private static void hookTrainingLifecycle(ABC abc, MethodBody body, int helper, int list) {
        var code = body.getCode().code;
        if (list != 0) {
            int end = code.size() - 1;
            if (code.get(end).definition.instructionCode != 0x47)
                throw new IllegalStateException("Unknown training page show method");
            int shown = abc.constants.getPublicQnameId("showTraining", true);
            insertAtTarget(body, end, List.of(op(0x60, helper), op(0xd0), op(0x66, list), op(0x4f, shown, 1)));
        } else {
            if (code.get(0).definition.instructionCode != 0xd0 || code.get(1).definition.instructionCode != 0x30)
                throw new IllegalStateException("Unknown training list dispose method");
            int dispose = abc.constants.getPublicQnameId("disposeTraining", true);
            insertAtTarget(body, 2, List.of(op(0x60, helper), op(0xd0), op(0x4f, dispose, 1)));
        }
    }

    private static void hookPainter(ABC abc, MethodBody body, int helper, String className, boolean carried) {
        int at = body.getCode().code.size() - 1;
        if (body.getCode().code.get(at).definition.instructionCode != 0x47)
            throw new IllegalStateException("Unknown candidate tile setter");
        int paint = abc.constants.getPublicQnameId(carried ? "paintCarried" : "paint", true);
        var hook = new ArrayList<>(List.of(op(0x60, helper), op(0xd0), op(0xd1)));
        if (className.equals("StrengthenNinjaItemRender")) {
            int inner = member(abc, className, "upgradeNinjaItemRender");
            int skin = abc.constants.getPublicQnameId("skin", true);
            hook.addAll(List.of(op(0xd0), op(0x66, inner), op(0x66, skin)));
        } else {
            var view = body.getCode().code.stream()
                .filter(ins -> ins.definition.instructionCode == 0x60 && "view".equals(name(abc, ins.operands[0])))
                .findFirst().orElseThrow();
            hook.add(op(0x60, view.operands[0]));
        }
        hook.add(op(0x4f, paint, 3));
        insertAtTarget(body, at, hook);
    }

    public static void main(String[] args) throws Exception {
        SWF.initPlayer();
        SWF movie;
        try (var source = Files.newInputStream(Path.of(args[0]))) { movie = new SWF(source, false); }
        int edits = 0;
        for (var pack : movie.getAS3Packs()) {
            String fullName = pack.getClassPath().toString();
            if (!fullName.startsWith(PAGES)) continue;
            String path = fullName.substring(PAGES.length());
            boolean trainingPage = path.equals("strengthen.NinjaStrengthenPage");
            boolean trainingList = path.equals("strengthen.components.ninjaListSection.NinjaListSection");
            boolean list = path.equals("formation.storage.NinjaStorageView") || trainingList;
            boolean carried = path.equals("formation.pkg.PackageInnerNinjaItemRender");
            boolean tile = path.equals("formation.storage.StorageNinjaItemRender") ||
                path.equals("strengthen.components.ninjaListSection.StrengthenNinjaItemRender");
            if (!list && !carried && !tile && !trainingPage) continue;
            ABC abc = pack.abc;
            for (var type : abc.instance_info) {
                String className = name(abc, type.name_index);
                if (!path.endsWith("." + className)) continue;
                for (var trait : type.instance_traits.traits) {
                    String methodName = name(abc, trait.name_index);
                    boolean filtering = methodName.equals("filterGridNinja") || methodName.equals("filterTuPoNinja");
                    boolean lifecycle = (trainingPage && methodName.equals("show")) ||
                        (trainingList && methodName.equals("dispose"));
                    if (!(trait instanceof TraitMethodGetterSetter method) ||
                        !(lifecycle || (list ? filtering : methodName.equals("data") && trait.kindType == Trait.TRAIT_SETTER))) continue;
                    var body = abc.findBody(method.method_info);
                    int helper = abc.constants.getPublicQnameId("EasyNinjaPins", true);
                    if (lifecycle) {
                        hookTrainingLifecycle(abc, body, helper, trainingPage ? member(abc, className, "ninjaListSection") : 0);
                        edits++;
                    } else if (list) {
                        int model = trainingList ? 0 : member(abc, className, "_data");
                        int count = hookList(abc, body, helper, model,
                            member(abc, className, "filterGridNinja"), trainingList);
                        if (count != (methodName.equals("filterTuPoNinja") ? 2 : 1))
                            throw new IllegalStateException("Unexpected candidate list assignments in " + path + "." + methodName);
                        edits += count;
                    } else {
                        hookPainter(abc, body, helper, className, carried);
                        edits++;
                    }
                    body.max_stack = Math.max(body.max_stack, 6);
                    body.setModified();
                    ((DoABC2Tag)abc.parentTag).setModified(true);
                }
            }
        }
        if (edits != 9) throw new IllegalStateException("Expected nine ninja pin hooks, found " + edits);
        movie.compression = SWFCompression.ZLIB;
        try (var output = Files.newOutputStream(Path.of(args[1]))) { movie.saveTo(output); }
    }
}
