package {
    import flash.utils.getDefinitionByName;
    import flash.utils.setTimeout;
    import flash.utils.clearTimeout;

    public class EasyFestivalGifts {
        private static const PROTO:String="serverProto.activityFestival.";
        private static var session:String;
        private static var owner:Object;
        private static var state:Object;
        private static var available:Array;
        private static var listener:Function;
        private static var activeProtocol:uint;
        private static var timeout:uint;

        public static function install():void {}
        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function player():Object { return cls("base.ApplicationData")["singleton"].selfInfo; }
        private static function network():Object { return cls("base.ProtocalUtil")["instance"]; }
        private static function clear():void {
            clearTimeout(timeout);
            if(listener==null) return;
            var callback:Function=listener;
            listener=null;
            try { network().removeMessage(activeProtocol,callback); } catch(error:Error) {}
        }
        private static function queryResult(message:Object):Object {
            var rows:Array=message && message.info ? message.info.awardInfo as Array : null;
            if(!rows) return message && !message.info ? {status:"ok",count:0} : {status:"error"};
            for each(var row:Object in rows) {
                if(row && row.awardStats==1 && uint(row.awardId)>0 && available.indexOf(uint(row.awardId))<0)
                    available.push(uint(row.awardId));
            }
            return {status:"ok",count:available.length};
        }
        private static function send(action:String):void {
            var query:Boolean=action=="query";
            var Request:Class=cls(PROTO+(query ? "ProtoActivityFestivalInfoQueryReq" : "ProtoActivityFestivalGetAwardReq"));
            var response:Class=cls(PROTO+(query ? "ProtoActivityFestivalInfoQueryRsp" : "ProtoActivityFestivalGetAwardRsp"));
            var request:Object=new Request();
            if(!query) request.awardId=available.shift();
            var defs:Class=cls("def.ProtocolCmdDef");
            activeProtocol=defs[query ? "CMD_ACTIVITY_FESTIVAL_QUERY" : "CMD_ACTIVITY_FESTIVAL_AWARD"];
            if(!activeProtocol) throw new Error("Missing festival command");
            var marker:Object={};
            state={status:"pending"};
            var callback:Function=function(reply:Object):void {
                if(listener!==callback) return;
                listener=null;
                clearTimeout(timeout);
                try {
                    if(!reply || reply.clientData!==marker || player()!==owner) state={status:"error"};
                    else if(reply.error!=0) state={status:"denied"};
                    else state=query ? queryResult(reply.serverMessage) : {status:"ok"};
                } catch(error:Error) { state={status:"error"}; }
            };
            listener=callback;
            timeout=setTimeout(function():void { clear(); state={status:"error"}; },12000);
            network().sendMessageAndRsp(activeProtocol,request,response,callback,marker,false,2);
        }
        public static function run(action:String,token:String):String {
            try {
                if(action=="query" && token!==session) {
                    if(!player()) return '{"status":"unsupported"}';
                    clear();
                    session=token;
                    owner=player();
                    available=[];
                    send(action);
                } else if(token!==session) {
                    return '{"status":"unsupported"}';
                } else if(action=="cancel") {
                    clear();
                    owner=null;
                    available=[];
                    state={status:"error"};
                } else if(action=="claim") {
                    if(!owner || player()!==owner || !available.length) return '{"status":"error"}';
                    if(listener!=null) return '{"status":"pending"}';
                    send(action);
                }
                return cls("JSON")["stringify"](state);
            } catch(error:Error) {
                clear();
                state={status:"error"};
                return '{"status":"error"}';
            }
        }
    }
}
