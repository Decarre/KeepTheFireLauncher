package {
 import flash.events.Event;
 import flash.utils.Dictionary;
 import flash.utils.getDefinitionByName;
 public class EasyFashionFilters {
  private static var states:Dictionary=new Dictionary(true);
  public static function install():void {} // No UI, models or listeners until a fashion page initializes.
  private static function cls(name:String):Class{return getDefinitionByName(name) as Class;}
  public static function matches(row:Object,tag:int,attribute:int):Boolean {
   if(!row)return false;
   if(tag>0&&(!row.showPropertys||row.showPropertys.indexOf(tag)<0))return false;
   if(attribute>0&&(!row.infoTypes||row.infoTypes.indexOf(attribute)<0))return false;
   return true;
  }
  public static function filter(ui:Object,rows:Array):Array {
   var state:Object=states[ui];if(!state||!rows)return rows;
   var tag:int=-1;var attribute:int=0;
   var tagIndex:int=int(state.tags.selectedIndex);
   if(tagIndex>=0&&tagIndex<state.tags.data.length)tag=int(state.tags.data[tagIndex].id);
   var selected:int=int(state.attributes.selectedIndex);
   if(selected>=0&&selected<state.attributes.data.length)attribute=int(state.attributes.data[selected].id);
   var result:Array=[];for each(var row:Object in rows)if(matches(row,tag,attribute))result.push(row);
   return result;
  }
  public static function attach(ui:Object,refresh:Function):void {
   if(!ui||states[ui])return;
   var tags:Object;var attributes:Object;
   try {
    var definitions:Class=cls("ninja.conf.NinjaDefConfig");
    var libs:Class=cls("cfgData.CFGDataLibs");var enums:Class=cls("cfgData.CFGDataEnum");
    var rows:Object=libs["getAllData"](enums["ENUM_FashionConfigCFG"]);
    var ids:Array=[];var used:Object={};
    for each(var row:Object in rows)for each(var id:int in row.showPropertys)if(id>0&&!used[id]){used[id]=true;ids.push(id);}
    ids.sort(Array.NUMERIC);
    var options:Array=[{id:-1,label:"标签：全部"}];
    for each(id in ids)options.push({id:id,label:definitions["getDefName"](definitions["PROPERTY"],id)});
    var combo:Class=cls("naruto.component.controls.ComboBox_1");
    tags=new combo();tags.name="easyFashionTags";tags.dataKey="label";tags.rowCount=7;
    tags.data=options;tags.selectedIndex=0;tags.width=130;tags.height=26;
    attributes=new combo();
    attributes.name="easyFashionAttributes";attributes.dataKey="label";attributes.rowCount=7;
    var labels:Array=["加成：全部","生命","攻击","防御","忍术","抗性","先攻","暴击","暴伤","连击","控制"];
    var attributesData:Array=[];for(var i:int=0;i<labels.length;i++)attributesData.push({id:i,label:labels[i]});
    attributes.data=attributesData;attributes.selectedIndex=0;attributes.width=130;attributes.height=26;
    var search:Object=ui.textFilterUI;
    // Place both filters immediately to the left of the original search box.
    attributes.x=search.x-138;attributes.y=search.y;
    tags.x=attributes.x-145;tags.y=search.y;
    var state:Object={tags:tags,attributes:attributes,refresh:refresh};
    states[ui]=state;
    var changed:Function=function(event:Event):void {
     if(!states[ui])return;
     ui.setChildIndex(tags,ui.numChildren-1);ui.setChildIndex(attributes,ui.numChildren-1);
     refresh();
    };
    state.changed=changed;
    tags.addEventListener(Event.CHANGE,changed);
    attributes.addEventListener(Event.CHANGE,changed);
    ui.addChild(attributes);ui.addChild(tags);
   }catch(error:Error){
    if(states[ui])detach(ui);
    else {try{if(tags)tags.dispose();if(attributes)attributes.dispose();}catch(ignored:Error){}}
   }
  }
  public static function detach(ui:Object):void {
   var state:Object=states[ui];if(!state)return;delete states[ui];
   state.tags.removeEventListener(Event.CHANGE,state.changed);
   state.attributes.removeEventListener(Event.CHANGE,state.changed);
   if(state.tags.parent)state.tags.parent.removeChild(state.tags);
   if(state.attributes.parent)state.attributes.parent.removeChild(state.attributes);
   state.tags.dispose();state.attributes.dispose();state.refresh=null;
  }
 }
}
