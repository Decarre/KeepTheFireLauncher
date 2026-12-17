const assert=require('node:assert/strict'),fs=require('node:fs');
// Run from easy-ios with jsdom available. No login, game network or device needed.
const {JSDOM}=require('jsdom');
const path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'easy-shop-'));
process.on('exit',()=>fs.rmSync(folder,{recursive:true,force:true}));
execFileSync(process.execPath,['build-core.cjs',path.join(folder,'core.generated.js'),'--web']);
execFileSync(process.execPath,['build-shell.cjs',folder]);
const dom=new JSDOM(fs.readFileSync(path.join(folder,'index.html'),'utf8'),{pretendToBeVisual:true,runScripts:'outside-only',url:'https://localhost'});
const w=dom.window,$=id=>w.document.getElementById(id),tick=()=>new Promise(r=>setTimeout(r,30));
const records={},calls=[];
let accept=false;
w.HTMLElement.prototype.scrollIntoView=()=>{};
w.easyIOSGameHost=true;
w.confirm=()=>accept;
w.webkit={messageHandlers:{easyMobile:{postMessage(m){
 if(!m.task)return;
 const {id,args,kind}=m.task;
 calls.push(m.task);
 let result={status:'ok'};
 if(kind==='Purchases'){
  const [key,action,v]=args;
  const rec=records[key]??={plan:'{}',history:[],module:false};
  if(action!=='read')rec[action]=v;
  result={status:'ok',...rec};
 }
 if(kind==='Shop'){
  result={status:({start:'password',resume:'running',poll:'done',cancel:'idle'})[args[0]],results:[{key:'day-refine',quantity:2}],message:'采购完成'};
 }
 setImmediate(()=>w.easyTaskReply({id,result}));
}}}};
w.eval(fs.readFileSync(path.join(folder,'core.js'),'utf8'));
w.eval(fs.readFileSync(path.join(folder,'core.generated.js'),'utf8'));
w.eval(fs.readFileSync('web/launcher.js','utf8'));
const orders=()=>calls.filter(c=>c.kind==='Shop');
async function enter(key,s){
 w.easyIOSWorkspace(true,'ready',true,key,s);
 await $('moreTools').onclick();
 w.document.querySelectorAll('#prefNav button')[3].click();
 $('shopping').open=true;
 await tick();
}
(async()=>{
 await enter('12345678:31','one');
 const fields=w.document.querySelectorAll('#shopItems input');
 assert.equal(fields.length,36);
 assert(!$('merchantModule').checked);
 $('merchantModule').click();await tick();
 assert(records['12345678:31'].module);
 fields[0].value='0';await $('shopBuy').onclick();
 assert.match($('shopResult').textContent,/正整数/);
 fields[0].value='2';fields[3].click();
 await $('shopSave').onclick();
 assert.deepEqual(JSON.parse(records['12345678:31'].plan),{'day-refine':2,'day-charm':null});
 await $('shopBuy').onclick();assert.equal(orders().length,0);
 accept=true;await $('shopBuy').onclick();
 assert(!$('shopResume').hidden);
 await $('shopBuy').onclick();assert.equal(orders().length,1);
 await $('shopResume').onclick();
 await new Promise(r=>setTimeout(r,440));
 assert.deepEqual(orders().map(c=>c.args[0]),['start','resume','poll']);
 assert.match($('shopResult').textContent,/买入 2/);
 await $('shopBuy').onclick();$('shopCancel').click();await tick();
 assert.equal(orders().at(-1).args[0],'cancel');
 await enter('12345678:32','one');
 assert(!$('merchantModule').checked);assert.equal(fields[0].value,'');
 await enter('12345678:31','three');
 assert($('merchantModule').checked);assert.equal(fields[0].value,'2');assert(fields[3].checked);
 console.log('PASS 18 items, invalid amount, save, decline, confirm, password, duplicate, resume, poll, stop, role separation and restore');
 dom.window.close();
})().catch(e=>{console.error(e);process.exit(1)});
