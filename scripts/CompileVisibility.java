import java.io.*;
import java.nio.file.*;
import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.tags.DoABC2Tag;
import com.jpexs.decompiler.flash.abc.ABC;
import com.jpexs.decompiler.flash.abc.avm2.parser.script.ActionScript3Parser;
import com.jpexs.decompiler.flash.abc.avm2.instructions.AVM2Instruction;

// Build-time only. The launcher ships only our ABC payload, never the compiler or a game SWF.
public class CompileVisibility {
    public static void main(String[] args) throws Exception {
        SWF swf = new SWF();
        SWF.initPlayer();
        DoABC2Tag tag = new DoABC2Tag(swf);
        swf.addTag(tag);
        ABC abc = tag.getABC();
        var parser = new ActionScript3Parser(swf.getAbcIndex());
        parser.addScript(Files.readString(Path.of(args[0])), args[0], 0, 0, "", abc);
        for (int i = 2; i < args.length; i++) parser.addScript(Files.readString(Path.of(args[i])), args[i], abc.script_info.size(), abc.instance_info.size(), "", abc);
        int className = abc.instance_info.get(0).name_index;
        int install = -1;
        for (int i = 1; i < abc.constants.getMultinameCount(); i++) {
            if ("install".equals(abc.constants.getString(abc.constants.getMultiname(i).name_index))) install = i;
        }
        if (install < 0 || abc.script_info.isEmpty()) throw new IOException("Unexpected bridge layout");
        var body = abc.findBody(abc.script_info.get(0).init_index);
        var code = body.getCode();
        int end = code.code.size() - 1;
        if (code.code.get(end).definition.instructionCode != 0x47) throw new IOException("Missing returnvoid");
        body.insertInstruction(end++, new AVM2Instruction(0, 0x60, new int[]{className}));
        body.insertInstruction(end, new AVM2Instruction(0, 0x4f, new int[]{install, 0}));
        body.max_stack = Math.max(body.max_stack, 2);
        body.setModified();
        try (var out = Files.newOutputStream(Path.of(args[1]))) { abc.saveTo(out); }
        System.out.println("Compiled independent EasyLauncher visibility ABC");
    }
}
