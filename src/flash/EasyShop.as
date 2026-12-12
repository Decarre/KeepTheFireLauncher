package {
    import flash.display.DisplayObject;
    import flash.external.ExternalInterface;
    import flash.geom.Rectangle;
    import flash.utils.getDefinitionByName;
    import flash.utils.getTimer;

    public class EasyShop {
        // Tab order and wallet sources match VarietyShopView and StockItemRender.
        private static const CATALOG:Array = [
            ["day-refine",0,12300010], ["day-charm",0,10190070], ["day-luck",0,10190313],
            ["day-seal-fragment",0,10800050], ["day-trial-reagent",0,10190261],
            ["moon-potion",1,10190675], ["moon-scroll",1,10190903], ["moon-mantra",1,10190904],
            ["moon-voucher",1,10190602],
            ["moon-myoboku-gift",1,10840044], ["moon-myoboku-insight",1,10840052],
            ["moon-myoboku-experience",1,10190618], ["moon-myoboku-harvest",1,10191227],
            ["moon-myoboku-training",1,10191229], ["moon-myoboku-orb",1,10191226],
            ["sign-refine",3,12300010], ["sign-grilled-meat",3,10800038],
            ["mystery-protect",2,10190312]
        ];
        private static var token:String="";
        private static var owner:Object;
        private static var view:Object;
        private static var orders:Array;
        private static var limits:Object;
        private static var results:Array;
        private static var status:String;
        private static var message:String;
        private static var phase:String;
        private static var offer:Object;
        private static var pendingId:uint;
        private static var pendingReply:Function;
        private static var deadline:int;
        private static var spent:Number;
        private static var submitted:int;
        private static var boxEvents:Object;

        public static function install():void {}
        private static function cls(name:String):Class { return getDefinitionByName(name) as Class; }
        private static function app():Object { return cls("base.ApplicationData")["singleton"]; }
        private static function json(data:Object):String { return cls("JSON")["stringify"](data); }
        private static function shop():Object {
            var box:Object=cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager")["getBoxByName"]("VarietyShopView");
            return box && box.isShow ? box : null;
        }
        private static function shopChanged(event:Object):void {
            if(event.box && event.box.name=="VarietyShopView") reportShop(event.type!="boxHide");
        }
        private static function reportShop(open:Boolean):void {
            try { ExternalInterface.call("easyReportGameFeature","shop",open); } catch(error:Error) {}
        }
        private static function watchShop(enabled:Boolean):Boolean {
            if(enabled && !boxEvents) {
                var manager:Class=cls("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
                var dispatcher:Object=manager["dispathcer"];
                if(!dispatcher) return false;
                dispatcher.addEventListener("boxShow",shopChanged);
                dispatcher.addEventListener("boxShowed",shopChanged);
                dispatcher.addEventListener("boxHide",shopChanged);
                boxEvents=dispatcher;
            } else if(!enabled && boxEvents) {
                boxEvents.removeEventListener("boxShow",shopChanged);
                boxEvents.removeEventListener("boxShowed",shopChanged);
                boxEvents.removeEventListener("boxHide",shopChanged);
                boxEvents=null;
            }
            if(enabled)reportShop(shop()!=null);
            return true;
        }
        private static function locate():String {
            var box:Object=shop();
            if(!box || !box.content || !box.content.stage) return json({open:false});
            var content:DisplayObject=box.content as DisplayObject;
            var close:DisplayObject=box.content.toolBar.closeBtn as DisplayObject;
            var bounds:Rectangle=close ? close.getBounds(content.stage) : content.getBounds(content.stage);
            return json({open:true,x:bounds.right/content.stage.stageWidth,y:(bounds.bottom+12)/content.stage.stageHeight});
        }
        private static function protocol():Object { return cls("base.ProtocalUtil")["instance"]; }
        private static function clearPending():void {
            if(pendingReply!=null)protocol().removeMessage(pendingId,pendingReply);
            pendingReply=null;
        }
        private static function finish(next:String, detail:String):void {
            status=next;message=detail;
            clearPending();
            if(view && results.length && owner===app().selfInfo && view===shop()){
                try{view.updateData();}catch(error:Error){}
            }
            owner=null;
            view=null;
        }
        private static function wallet(tab:int):Number {
            if(tab==0)return Number(owner.shadowOfSun);
            if(tab==1)return Number(owner.shadowOfMoon);
            var bag:Object=cls("bag.utils.BagUtils")["model"];
            return bag ? Number(bag.getTotalItemNumById(tab==2?13104001:13107001)) : NaN;
        }
        private static function record(quantity:int=0, reason:String=""):void {
            results.push({key:orders.shift()[0],quantity:quantity,reason:reason});
            offer=null;
            phase="next";
        }
        private static function verifyPassword(prompt:Boolean):Boolean {
            if(!owner.secondPasswordInfo)return false;
            return cls("user.utils.UserUtils")["validateSecondPassword"](prompt);
        }
        private static function request(id:uint, data:Object, responseType:Class, callback:Function):void {
            var marker:Object={};
            var ownerToken:String=token;
            pendingId=id;deadline=getTimer()+12000;
            pendingReply=function(reply:Object):void {
                if(ownerToken!=token || pendingReply==null)return;
                pendingReply=null;
                try {
                    if(reply.clientData!==marker){finish("error","收到其他操作的响应，请核对游戏内购买结果");return;}
                    if(!reply.success){finish("error",reply.errorStr || "游戏拒绝了本次操作");return;}
                    if(owner!==app().selfInfo){finish("error","角色已变化，采购已停止");return;}
                    callback(reply.serverMessage);
                }catch(error:Error){finish("error","处理杂货屋响应失败");}
            };
            protocol().sendMessageAndRsp(id,data,responseType,pendingReply,marker,true,2);
        }
        private static function onOffers(reply:Object):void {
            var row:Array=orders[0];
            var tab:Object=reply && reply.shopInfo ? reply.shopInfo[row[1]] : null;
            if(!tab || !tab.isOpen){record(0,"商店未开放");return;}
            var found:Object=null;
            for each(var item:Object in tab.itemInfo){
                if(item.itemId!=row[2])continue;
                if(found){record(0,"有多个同类货位，请手动确认");return;}
                found=item;
            }
            if(!found){record(0,"商品未上架");return;}
            if(found.itemStorage<=0){record(0,"已售罄");return;}
            if(!found.goodsId || found.price<=0){record(0,"商品信息不可用");return;}
            offer=found;
            phase="order";
        }
        private static function onPurchase(reply:Object):void {
            var tab:int=orders[0][1];
            limits[tab]-=spent;
            record(submitted);
        }
        private static function advance():void {
            if(owner!==app().selfInfo || shop()!==view){
                finish("error",phase=="buying"?"杂货屋已关闭，请核对已提交的购买":"杂货屋已关闭，采购已停止");
                return;
            }
            if(status=="password")return;
            if(pendingReply!=null){
                if(getTimer()>=deadline)finish("error",phase=="buying"?"购买结果未确认，请核对库存后再试":"读取库存超时");
                return;
            }
            if(!orders.length){finish("done","采购完成");return;}
            if(!owner.secondPasswordInfo){finish("error","游戏尚未加载二级密码状态");return;}
            if(!verifyPassword(false)){
                status="password";
                message="请在游戏内输入二级密码，再点击继续购买";
                verifyPassword(true);
                return;
            }
            var defs:Class=cls("def.ProtocolCmdDef");
            if(phase=="order"){
                var tab:int=orders[0][1];
                var live:Number=wallet(tab);
                if(isNaN(live) || live<0){finish("error","无法读取商店代币余额");return;}
                limits[tab]=tab in limits ? Math.min(limits[tab],live) : live;
                var stock:int=int(offer.itemStorage);
                var choice:Object=orders[0][3];
                submitted=int(Math.min(stock,Math.floor(limits[tab]/Number(offer.price)),choice.quantity));
                if(submitted<=0){record(0,stock<=0?"已售罄":"代币不足");return;}
                spent=Number(offer.price)*submitted;
                var Buy:Class=cls("serverProto.varietyShop.BuyShop711ItemReq");
                var order:Object=new Buy();
                order.goodsId=offer.goodsId;order.count=submitted;
                phase="buying";
                request(defs["CMD_VARIETY_SHOP_BUY_ITEM"],order,cls("serverProto.varietyShop.BuyShop711ItemRsp"),onPurchase);
                return;
            }
            var Empty:Class=cls("serverProto.inc.EmptyMessage");
            phase="reading";
            request(defs["CMD_VARIETY_SHOP_GET_INTO"],new Empty(),cls("serverProto.varietyShop.GetShop711InfoRsp"),onOffers);
        }
        public static function run(action:String, value:String, session:String):String {
            try {
                if(action=="watch" || action=="watchStop")return json({status:watchShop(action=="watch")?"ok":"unsupported"});
                if(action=="locate")return locate();
                if(action=="start"){
                    if(token && (status=="running" || status=="password"))return json({status:"busy",message:"已有采购正在进行"});
                    view=shop();
                    owner=app().selfInfo;
                    if(!view || !owner || owner.isBattling)return json({status:"error",message:"请在游戏内打开杂货屋"});
                    var plan:Object=cls("JSON")["parse"](value);
                    orders=[];limits={};results=[];
                    for each(var item:Array in CATALOG){
                        var key:String=item[0];
                        if(!plan.hasOwnProperty(key))continue;
                        var n:Number=plan[key]===null?2147483647:Number(plan[key]);
                        if(n>0 && n<=2147483647 && n==Math.floor(n))orders.push(item.concat([{quantity:n}]));
                    }
                    token=session;phase="next";status="running";message="";
                }else if(!token || session!=token)return json({status:"idle"});
                if(action=="cancel"){
                    if(status=="running" || status=="password")
                        finish("error",phase=="buying"?"采购已停止，请核对刚提交的购买":"采购已停止");
                }else if(action=="resume" && status=="password" && owner===app().selfInfo && view===shop()){
                    if(verifyPassword(false)){status="running";message="";}
                    else verifyPassword(true);
                }
                if(status=="running" || status=="password")advance();
                return json({status:status,message:message,results:results,current:orders.length?orders[0][0]:""});
            }catch(error:Error){
                if(session==token && results)finish("error","杂货屋操作失败，请核对游戏状态");
                return json({status:"error",message:"杂货屋组件不可用，请刷新游戏后重试",results:results || []});
            }
        }
    }
}
