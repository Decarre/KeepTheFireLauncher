package easy.runtime {
    import flash.utils.ByteArray;
    import flash.utils.Endian;

    // Redirect browser APIs and skip the entry's desktop-only context menu.
    // Each rewritten tag is emitted with its new size.
    public final class SwfImports {
        private static const API:Object = {
            "flash.external:ExternalInterface": "Browser",
            "flash.display:Loader": "GameLoader",
            "flash.net:URLLoader": "GameURLLoader",
            "flash.net:Socket": "GameSocket",
            "flash.system:Security": "GameSecurity",
            "flash.utils:setTimeout": "gameSetTimeout",
            "flash.utils:clearTimeout": "gameClearTimeout",
            "flash.utils:setInterval": "gameSetInterval",
            "flash.utils:clearInterval": "gameClearInterval",
            "flash.net:sendToURL": "sendGameRequest"
        };
        private static const MAX_BYTES:uint = 64 * 1024 * 1024;

        public static function adapt(source:ByteArray):ByteArray {
            if (source.length < 14) throw new Error("Incomplete SWF");
            var movie:ByteArray = output();
            movie.writeBytes(source);
            movie.position = 0;
            var type:String = movie.readUTFBytes(3);
            var version:uint = movie.readUnsignedByte(), size:uint = movie.readUnsignedInt();
            if ((type != "FWS" && type != "CWS" && type != "ZWS") || size < 14 || size > MAX_BYTES)
                throw new Error("Unsupported SWF format: " + type + ", length " + size);
            var body:ByteArray = output();
            if (type == "ZWS") {
                if (movie.length <= 17) throw new Error("Truncated LZMA movie");
                // ZWS puts the LZMA parameters after a four-byte compressed size.
                // The AIR decompressor accepts an LZMA stream with an eight-byte size.
                body.writeBytes(movie, 12, 5);
                body.writeUnsignedInt(size - 8);
                body.writeUnsignedInt(0);
                body.writeBytes(movie, 17);
                body.uncompress("lzma");
            } else {
                body.writeBytes(movie, 8);
                if (type == "CWS") body.uncompress();
            }
            if (body.length != size - 8) throw new Error("Incorrect SWF size");
            var first:uint = Math.ceil((5 + 4 * (body[0] >> 3)) / 8) + 4;
            if (first > body.length) throw new Error("SWF frame bounds are invalid");
            var merchant:Object;
            try { merchant = Purchases.component(body); }
            catch (failure:Error) { DesktopFeatures.notice("商人组件不可用"); }
            var map:Object;
            if (size > 130000 && size < 150000) {
                try { map = DesktopFeatures.mapComponent(source); }
                catch (ignored:Error) { DesktopFeatures.notice("地图组件不可用，使用游戏内显示开关"); }
            }
            var converted:ByteArray = output();
            converted.writeUTFBytes("FWS");
            converted.writeByte(version);
            converted.writeUnsignedInt(0);
            converted.writeBytes(body, 0, first);
            body.position = first;
            while (body.bytesAvailable > 0) {
                var start:uint = body.position, header:uint = body.readUnsignedShort();
                var length:uint = (header & 63) == 63 ? body.readUnsignedInt() : header & 63;
                var tag:uint = header >> 6, payload:uint = body.position;
                if (length > body.bytesAvailable) throw new Error("Truncated SWF tag");
                var end:uint = payload + length;
                if (tag != 72 && tag != 82) {
                    converted.writeBytes(body, start, end - start);
                } else {
                    if (merchant && tag == 82 && appendFeatures(converted,body,first,payload,length,merchant)) {
                        merchant = null;
                        body.position = end;
                        continue;
                    }
                    if (map && tag == 82 && length > 100000 && appendFeatures(converted,body,first,payload,length,map)) {
                        DesktopFeatures.mapActive = true;
                        map = null;
                        body.position = end;
                        continue;
                    }
                    if (tag == 82 && (length >= 300000 || DesktopFeatures.testing) && appendFeatures(converted,body,first,payload,length)) {
                        body.position = end;
                        continue;
                    }
                    var abcAt:uint = payload;
                    if (tag == 82) {
                        body.position = payload + 4;
                        while (body.position < end && body.readUnsignedByte() != 0) {}
                        abcAt = body.position;
                    }
                    if (abcAt >= end) throw new Error("Missing SWF bytecode");
                    var bytes:ByteArray = output();
                    bytes.writeBytes(body, abcAt, end - abcAt);
                    var rewritten:ByteArray = rename(bytes);
                    converted.writeShort((tag << 6) | 63);
                    converted.writeUnsignedInt(abcAt - payload + rewritten.length);
                    if (abcAt > payload) converted.writeBytes(body, payload, abcAt - payload);
                    converted.writeBytes(rewritten);
                }
                body.position = end;
            }
            converted.position = 4;
            converted.writeUnsignedInt(converted.length);
            converted.position = 0;
            return converted;
        }

        private static function appendFeatures(dest:ByteArray,body:ByteArray,first:uint,at:uint,size:uint,component:Object = null):Boolean {
            try {
                const match:Object = component || DesktopFeatures.match(body,first,at,size);
                if (!match) return false;
                const temp:ByteArray = output();
                for each (var piece:ByteArray in match.pieces) {
                    piece.position = 4;
                    while (piece.bytesAvailable && piece.readUnsignedByte() != 0) {}
                    if (!piece.bytesAvailable) throw new Error("Empty feature");
                    const start:uint = piece.position;
                    const code:ByteArray = output();
                    code.writeBytes(piece,start);
                    const renamed:ByteArray = rename(code);
                    temp.writeShort((82 << 6) | 63);
                    temp.writeUnsignedInt(start + renamed.length);
                    temp.writeBytes(piece,0,start);
                    temp.writeBytes(renamed);
                }
                DesktopFeatures.notice(match.key);
                dest.writeBytes(temp);
                return true;
            } catch (error:Error) {
                DesktopFeatures.notice("辅助组件不兼容，已使用原版");
                return false;
            }
            return false;
        }

        private static function rename(abc:ByteArray):ByteArray {
            abc.position = 0;
            var minor:uint = abc.readUnsignedShort(), major:uint = abc.readUnsignedShort();
            if (!((major == 46 && minor == 16) || (major == 47 && minor == 16)))
                throw new Error("Unsupported ABC version: " + major + "." + minor);
            for (var pool:uint = 0; pool < 2; pool++) {
                var total:uint = readVar(abc);
                for (var i:uint = 1; i < total; i++) readVar(abc);
            }
            skipNumericPool(abc, 8);
            if (major == 47) skipNumericPool(abc, 4);
            var stringsAt:uint = abc.position, count:uint = Math.max(1, readVar(abc));
            var stringData:uint = abc.position, strings:Array = [""];
            for (i = 1; i < count; i++) {
                var length:uint = readVar(abc);
                if (length > abc.bytesAvailable) throw new Error("Truncated ABC string");
                strings.push(abc.readUTFBytes(length));
            }
            var namespacesAt:uint = abc.position, spaces:uint = Math.max(1, readVar(abc));
            var namespaceData:uint = abc.position, packages:Array = [""];
            for (i = 1; i < spaces; i++) {
                var kind:uint = abc.readUnsignedByte();
                var value:uint = readVar(abc);
                packages.push(kind == 0x16 ? strings[value] : "");
            }
            var setsAt:uint = abc.position;
            total = readVar(abc);
            for (i = 1; i < total; i++) {
                length = readVar(abc);
                while (length--) readVar(abc);
            }
            var namesAt:uint = abc.position, names:uint = readVar(abc), namesData:uint = abc.position;
            var rebuilt:ByteArray = output(), changed:Boolean = false;
            var menuNames:Object = strings.indexOf("addBuildVersion") >= 0 && strings.indexOf("ContextMenu") >= 0 ? {} : null;
            for (i = 1; i < names; i++) {
                var start:uint = abc.position;
                kind = abc.readUnsignedByte();
                if (kind == 7 || kind == 13) {
                    var space:uint = readVar(abc), name:uint = readVar(abc);
                    if (menuNames) menuNames[i] = strings[name];
                    var replacement:String = API[String(packages[space]) + ":" + strings[name]];
                    if (replacement) {
                        var index:int = strings.indexOf(replacement);
                        if (index < 0) { index = strings.length; strings.push(replacement); }
                        rebuilt.writeByte(kind);
                        var dest:int = strings.indexOf("easy.runtime");
                        if (dest < 0) strings.push("easy.runtime");
                        writeVar(rebuilt, spaces);
                        writeVar(rebuilt, index);
                        changed = true;
                        continue;
                    }
                } else if (kind == 0x09 || kind == 0x0E) {
                    readVar(abc); readVar(abc);
                } else if (kind == 0x0F || kind == 0x10 || kind == 0x1B || kind == 0x1C) {
                    readVar(abc);
                } else if (kind == 0x1D) {
                    readVar(abc);
                    length = readVar(abc);
                    while (length--) readVar(abc);
                } else if (kind != 0x11 && kind != 0x12) throw new Error("Unsupported ABC multiname");
                rebuilt.writeBytes(abc, start, abc.position - start);
            }
            var tail:uint = abc.position;
            if (menuNames) patchDesktopMenu(abc, menuNames);
            if (!changed) return abc;
            var result:ByteArray = output();
            result.writeBytes(abc, 0, stringsAt);
            writeVar(result, strings.length);
            if (namespacesAt > stringData) result.writeBytes(abc, stringData, namespacesAt - stringData);
            for (i = count; i < strings.length; i++) {
                var text:ByteArray = output();
                text.writeUTFBytes(strings[i]);
                writeVar(result, text.length);
                result.writeBytes(text);
            }
            writeVar(result, spaces + 1);
            if (setsAt > namespaceData) result.writeBytes(abc, namespaceData, setsAt - namespaceData);
            result.writeByte(0x16);
            writeVar(result, strings.indexOf("easy.runtime"));
            result.writeBytes(abc, setsAt, namesData - setsAt);
            if (rebuilt.length) result.writeBytes(rebuilt);
            if (tail < abc.length) result.writeBytes(abc, tail);
            return result;
        }

        private static function patchDesktopMenu(abc:ByteArray, names:Object):void {
            // The public entry labels its desktop context menu with gameVersion.
            // Keep that assignment because the game also displays the build elsewhere.
            var count:uint = readVar(abc);
            for (var i:uint = 0; i < count; i++) {
                var parameters:uint = readVar(abc);
                skipIntegers(abc, parameters + 2);
                var flags:uint = abc.readUnsignedByte();
                if (flags & 8) {
                    var options:uint = readVar(abc);
                    while (options--) { readVar(abc); abc.readUnsignedByte(); }
                }
                if (flags & 128) skipIntegers(abc, parameters);
            }
            count = readVar(abc);
            for (i = 0; i < count; i++) {
                readVar(abc);
                skipIntegers(abc, readVar(abc) * 2);
            }

            const classes:uint = readVar(abc);
            var target:int = -1;
            for (i = 0; i < classes; i++) {
                const owner:String = names[readVar(abc)];
                readVar(abc);
                if (abc.readUnsignedByte() & 8) readVar(abc);
                skipIntegers(abc, readVar(abc));
                readVar(abc);
                const traits:uint = readVar(abc);
                for (var j:uint = 0; j < traits; j++) {
                    var name:String = names[readVar(abc)];
                    var trait:uint = abc.readUnsignedByte();
                    var method:int = skipTrait(abc, trait);
                    if (owner == "entry" && name == "addBuildVersion" && (trait & 15) == 1) target = method;
                }
            }
            if (target < 0) return;
            for (i = 0; i < classes; i++) skipTraitTable(abc);
            count = readVar(abc);
            for (i = 0; i < count; i++) skipTraitTable(abc);

            count = readVar(abc);
            for (i = 0; i < count; i++) {
                const body:uint = readVar(abc);
                skipIntegers(abc, 4);
                const length:uint = readVar(abc);
                if (length > abc.bytesAvailable) throw new Error("Truncated ABC method");
                const start:uint = abc.position, end:uint = start + length;
                abc.position = end;
                const exceptions:uint = readVar(abc);
                if (body == target) {
                    if (exceptions || length < 16 || abc[end - 1] != 0x47 ||
                        abc[start] != 0xD0 || abc[start + 1] != 0x30 || abc[start + 2] != 0xD0 ||
                        abc[start + 3] != 0xD1 || (abc[start + 4] != 0x68 && abc[start + 4] != 0x61)) return;
                    abc.position = start + 5;
                    if (names[readVar(abc)] != "gameVersion") return;
                    const menu:uint = abc.position;
                    if (abc.readUnsignedByte() != 0x5E || names[readVar(abc)] != "contextMenu" ||
                        abc.readUnsignedByte() != 0x5D || names[readVar(abc)] != "ContextMenu") return;
                    abc.position = menu;
                    abc.writeByte(0x47);
                    while (abc.position < end) abc.writeByte(0x02);
                    return;
                }
                skipIntegers(abc, exceptions * 5);
                const bodyTraits:uint = readVar(abc);
                for (j = 0; j < bodyTraits; j++) {
                    readVar(abc);
                    skipTrait(abc, abc.readUnsignedByte());
                }
            }
        }

        private static function skipIntegers(input:ByteArray, count:uint):void {
            while (count--) readVar(input);
        }

        private static function skipTraitTable(abc:ByteArray):void {
            readVar(abc);
            var count:uint = readVar(abc);
            while (count--) {
                readVar(abc);
                skipTrait(abc, abc.readUnsignedByte());
            }
        }

        private static function skipTrait(abc:ByteArray, flags:uint):int {
            var kind:uint = flags & 15, reference:int = -1;
            readVar(abc);
            if (kind == 0 || kind == 6) {
                readVar(abc);
                if (readVar(abc)) abc.readUnsignedByte();
            } else if (kind >= 1 && kind <= 5) {
                reference = readVar(abc);
            } else throw new Error("Unsupported ABC trait");
            if (flags & 64) skipIntegers(abc, readVar(abc));
            return reference;
        }

        private static function skipNumericPool(abc:ByteArray, width:uint):void {
            const count:uint = readVar(abc);
            const bytes:Number = count ? Number(count - 1) * width : 0;
            if (bytes > abc.bytesAvailable) throw new Error("Truncated ABC numeric pool");
            abc.position += bytes;
        }

        private static function output():ByteArray {
            const data:ByteArray = new ByteArray();
            data.endian = Endian.LITTLE_ENDIAN;
            return data;
        }

        private static function readVar(input:ByteArray):uint {
            var value:uint = 0;
            for (var i:uint = 0; i < 5; i++) {
                var byte:uint = input.readUnsignedByte();
                value |= (byte & 127) << (7 * i);
                if (!(byte & 128)) return value;
            }
            throw new Error("Invalid ABC integer");
        }

        private static function writeVar(out:ByteArray, value:uint):void {
            while (value >= 128) {
                out.writeByte((value & 127) | 128);
                value >>>= 7;
            }
            out.writeByte(value);
        }
    }
}
