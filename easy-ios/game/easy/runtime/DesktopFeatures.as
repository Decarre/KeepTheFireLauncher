package easy.runtime {
    import flash.filesystem.File;
    import flash.filesystem.FileMode;
    import flash.filesystem.FileStream;
    import flash.net.SharedObject;
    import flash.utils.ByteArray;
    import flash.utils.Endian;

    public final class DesktopFeatures {
        public static var digest:Function;
        public static var notify:Function;
        private static var options:Object;
        private static var pins:SharedObject;
        internal static var testing:Boolean;
        public static var mapActive:Boolean;
        public static var mapHidden:Boolean;
        internal static function begin(entry:Object):void {
            options = entry.display || {};
            mapActive = false;
            mapHidden = options.mapPlayersHidden === true;
            testing = entry.fixture === true;
            pins = null;
            if (options.ninjaPins !== false) {
                try { pins = SharedObject.getLocal("easy_pins_" + entry.qq + "_" + entry.zone); }
                catch (error:Error) { notice("忍者置顶存储不可用"); }
            }
        }
        internal static function clear():void {
            testing = false;
            options = null;
            pins = null;
        }
        internal static function read(formation:int):Array {
            if (!pins || formation < 0 || formation >= 8) return null;
            const list:Array = pins.data["f"+formation] as Array;
            return list ? list.concat() : [];
        }
        internal static function setPin(formation:int,id:uint,value:Boolean):Boolean {
            const list:Array = read(formation);
            if (!list || !id) return false;
            const index:int = list.indexOf(id);
            if ((index >= 0) == value) return false;
            const before:Array = list.concat();
            if (value) list.push(id); else list.splice(index,1);
            pins.data["f"+formation] = list;
            try { if (pins.flush() == "flushed") return true; } catch (error:Error) {}
            pins.data["f"+formation] = before;
            return false;
        }
        internal static function notice(text:String):void {
            if (notify != null) notify(text);
        }

        internal static function mapComponent(source:ByteArray):Object {
            // Only hash movies in the player component's size range.
            if (!options || options.isolateMapPlayers === false || !digest ||
                source.length < 48000 || source.length > 150000) return null;
            const signature:String = "629ccbb3ea6e592afbe19b44c573667189f45beef6479daf1fcdea26f9f66121";
            if (digest(source) !== signature) return null;
            const file:File = File.applicationDirectory.resolvePath("features/"+signature+(mapHidden ? "-hidden.bin":"-visible.bin"));
            const stream:FileStream = new FileStream();
            const bytes:ByteArray = new ByteArray();
            bytes.endian = Endian.LITTLE_ENDIAN;
            stream.open(file,FileMode.READ);
            try {
                const expected:String = stream.readUTFBytes(64);
                stream.readBytes(bytes);
                if (digest(bytes) !== expected) return null;
            } finally { stream.close(); }
            const pieces:Array = [];
            for (var i:int=0; i<2; ++i) {
                const piece:ByteArray = new ByteArray();
                bytes.readBytes(piece,0,bytes.readUnsignedInt());
                pieces.push(piece);
            }
            return {key:"世界地图玩家屏蔽",pieces:pieces};
        }

        private static function symbols(body:ByteArray, first:uint):ByteArray {
            const result:ByteArray = new ByteArray();
            const saved:uint = body.position;
            body.position = first;
            try {
                while (body.bytesAvailable >= 2) {
                    const start:uint = body.position;
                    const hdr:uint = body.readUnsignedShort();
                    const kind:uint = hdr >> 6;
                    const size:uint = (hdr & 63) == 63 ? body.readUnsignedInt() : hdr & 63;
                    if (size > body.bytesAvailable) throw new Error("Invalid tag");
                    body.position += size;
                    if (kind == 56 || kind == 76) result.writeBytes(body,start,body.position-start);
                }
            } finally { body.position = saved; }
            return result;
        }

        // Select only exact desktop DoABC hashes. Unknown game versions pass through.
        internal static function match(body:ByteArray,first:uint,at:uint,size:uint):Object {
            if ((!testing && size < 300000) || !options || digest == null) return null;
            const activity:String = (options.autoDamo ? "d":"") + (options.autoNinjaJigsaw ? "j":"") +
                (options.missionCardsAssist !== false ? "m":"") + (options.weaponTrainingAssist !== false ? "w":"");
            if (!pins && !activity) return null;
            const src:ByteArray = new ByteArray();
            src.writeBytes(body,at,size);
            const hash:String = digest(src);
            if (!hash || hash.length != 64) return null;
            var file:File;
            for each (var key:String in [pins ? "pins" : "",activity]) {
                if (!key) continue;
                file = File.applicationDirectory.resolvePath("features/"+hash+"-"+key+".bin");
                if (file.exists) break;
                file = null;
            }
            if (!file) return null;
            const stream:FileStream = new FileStream();
            stream.endian = Endian.LITTLE_ENDIAN;
            stream.open(file,FileMode.READ);
            try {
                const symbolHash:String = stream.readUTFBytes(64);
                if (key != "pins" && digest(symbols(body,first)) !== symbolHash) return null;
                const expected:String = stream.readUTFBytes(64);
                const result:ByteArray = new ByteArray();
                var cursor:uint = 0;
                var count:uint = stream.readUnsignedInt();
                while (count--) {
                    const offset:uint = stream.readUnsignedInt();
                    const remove:uint = stream.readUnsignedInt();
                    const insert:uint = stream.readUnsignedInt();
                    if (offset < cursor || offset + remove > size) return null;
                    if (offset > cursor) result.writeBytes(src,cursor,offset-cursor);
                    if (insert) stream.readBytes(result,result.length,insert);
                    result.position = result.length;
                    cursor = offset + remove;
                }
                if (cursor < size) result.writeBytes(src,cursor,size-cursor);
                if (digest(result) !== expected) throw new Error("Feature checksum mismatch");
                const pieces:Array = [];
                count = stream.readUnsignedInt();
                while (count--) {
                    const helper:ByteArray = new ByteArray();
                    stream.readBytes(helper,0,stream.readUnsignedInt());
                    pieces.push(helper);
                }
                pieces.push(result);
                return {key:key, pieces:pieces};
            } finally { stream.close(); }
            return null;
        }
    }
}
