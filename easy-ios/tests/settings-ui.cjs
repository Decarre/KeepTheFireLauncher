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
const calls=[];
let hold,delay=false;
w.easyIOSInitialStorage={'easy.display':JSON.stringify({future:7,ninjaPins:false})};
w.HTMLElement.prototype.scrollIntoView=()=>{};
w.easyIOSGameHost=true;
w.confirm=()=>true;
w.webkit={messageHandlers:{easyMobile:{postMessage(m){
  calls.push(m);
  if(!m.task)return;
  const {id,args,kind}=m.task;
  const result={status:'ok',history:[],plan:'{}',module:false};
  if(kind==='Display'){
    const v=args[0];
    result.actual={quality:v.flashQuality,volume:v.muted?0:v.audioVolume,fps:v.gameFrameRate};
    if(delay){hold=()=>w.easyTaskReply({id,result});return;}
  }
  setImmediate(()=>w.easyTaskReply({id,result}));
}}}};
w.eval(fs.readFileSync(path.join(folder,'core.js'),'utf8'));
w.eval(fs.readFileSync(path.join(folder,'core.generated.js'),'utf8'));
w.eval(fs.readFileSync('web/launcher.js','utf8'));

const enter=(id,key='12345678:31')=>w.easyIOSWorkspace(true,'ready',true,key,id,true);
const leave=()=>w.easyIOSWorkspace(false,'',false,'','',false);
const saved=()=>JSON.parse(calls.filter(m=>m.key==='easy.display').at(-1).value);
(async()=>{
  assert.equal(w.document.querySelectorAll('#prefRows .setting-row').length,17);
  assert.equal($('ninjaPins').checked,false);
  enter('one');
  await $('moreTools').onclick();
  $('findSetting').value='忍者置顶';
  $('findSetting').oninput();
  assert.equal($('ninjaPins').closest('.setting-row').hidden,false);
  assert.equal($('quality').closest('.setting-row').hidden,true);
  $('clearSearch').click();
  $('frameRate').value='45';
  await $('prefRows').onchange({preventDefault(){},target:$('frameRate')});
  assert.equal(saved().gameFrameRate,45);
  assert.equal(saved().future,7);
  await $('resetAV').onclick();
  assert.equal(saved().gameFrameRate,0);
  assert.equal(saved().ninjaPins,false);
  delay=true;
  $('quality').value='high';
  const applying=$('prefRows').onchange({preventDefault(){},target:$('quality')});
  await tick();
  enter('two','12345678:32');
  hold();
  await applying;
  assert.equal(saved().flashQuality,'low');
  await $('refreshGame').onclick();
  await $('refreshGame').onclick();
  assert.deepEqual(calls.filter(m=>m.exitGame).map(m=>m.runID),['two']);
  assert.equal(calls.some(m=>m.openSelection),false);
  leave(); leave();
  assert.deepEqual(calls.filter(m=>m.openSelection).map(m=>m.target.zone),['32']);
  enter('three');
  assert.equal($('refreshGame').disabled,false);
  await $('refreshGame').onclick();
  enter('four');
  leave();
  assert.equal(calls.filter(m=>m.openSelection).length,1);
  console.log('Settings, stale replies and refresh passed');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await tick();w.close();});
