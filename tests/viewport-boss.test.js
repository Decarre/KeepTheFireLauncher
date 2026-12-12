'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const viewport=require('../src/renderer/viewport-layout'),BossKey=require('../src/main/boss-key');
const {normalize,defaults}=require('../src/main/settings');
const {GameRenderScale,renderDensity}=require('../src/main/game-render-scale');
test('raster alignment preserves continuous layout zoom with bounded density correction',()=>{
 for(const zoom of [1,1.1266667,1.25185185,1.4083333,1.625,2.061111,2.22]){
  const density=renderDensity(zoom);assert.equal(density.rasterZoom*256,Math.round(density.rasterZoom*256));
  assert(Math.abs(density.rasterZoom-zoom)<=1/16+1e-8);assert(Math.abs(density.rasterZoom-density.deviceScaleFactor*zoom)<1e-8);
 }
});
test('raster updates coalesce to the latest zoom and stop after guest destruction',async()=>{
 const {EventEmitter}=require('events'),guest=new EventEmitter(),calls=[],resolve=[];
 guest.getZoomFactor=()=>1.65;guest.isDestroyed=()=>false;guest.debugger={sendCommand:(_method,params)=>{calls.push(params);return new Promise(r=>resolve.push(r));}};
 const controller=new GameRenderScale(guest,()=>{});await new Promise(setImmediate);
 controller.setZoom(1.8);controller.setZoom(1.7);resolve.shift()();await new Promise(setImmediate);
 assert.equal(calls.length,2);assert.equal(calls[1].deviceScaleFactor,renderDensity(1.7).deviceScaleFactor);
 guest.emit('destroyed');controller.setZoom(2);resolve.shift()();await new Promise(setImmediate);assert.equal(calls.length,2);
});
test('locking DPR to 1 or 0.5 compensates page zoom and restores the selected density mode', async () => {
  const guest = new (require('events').EventEmitter)();
  const calls = [];
  guest.getZoomFactor = () => 1;
  guest.isDestroyed = () => false;
  guest.debugger = { async sendCommand(method, params) { calls.push({ method, params }); } };
  const controller = new GameRenderScale(guest, () => {}, true);
  await new Promise(setImmediate);
  assert.equal(defaults.gameRenderDensity, 'auto');
  assert.equal(calls.pop().method, 'Emulation.clearDeviceMetricsOverride');
  controller.setDensity(1);
  await new Promise(setImmediate);
  assert.equal(calls.pop().params.deviceScaleFactor, 1);
  controller.setAdaptive(false);
  controller.setZoom(1.7);
  await new Promise(setImmediate);
  assert.equal(calls.pop().params.deviceScaleFactor * 1.7, 1);
  controller.setDensity(0.5);
  await new Promise(setImmediate);
  const half = calls.pop().params;
  assert.equal(half.deviceScaleFactor * 1.7, 0.5);
  assert.equal(half.dontSetVisibleSize, true);
  assert.equal(half.width, 0);
  assert.equal(half.height, 0);
  controller.setDensity('auto');
  await new Promise(setImmediate);
  assert.equal(calls.pop().params.deviceScaleFactor, renderDensity(1.7).deviceScaleFactor);
  controller.setAdaptive(true);
  await new Promise(setImmediate);
  assert.equal(calls.pop().method, 'Emulation.clearDeviceMetricsOverride');
});
test('adaptive defaults to native layout and fixed ceilings retain uniform zoom',()=>{
 assert.equal(defaults.renderWidth,'auto');assert.equal(normalize('renderWidth','auto'),'auto');
 const native=viewport.target(2560,1500);assert.equal(native.zoom,1);assert.equal(native.width,2560);assert.equal(native.height,1500);assert.equal(native.limit,null);
 assert.deepEqual(viewport.target(2560,1500,1760),native);
 for(const width of viewport.widths.filter(x=>typeof x==='number')){assert.equal(normalize('renderWidth',width),width);
  for(const [w,h] of [[1440,810],[1877,1013],[3840,2160],[1024,576]]){
   const t=viewport.target(w,h,width);assert(t.width<=width+1&&t.height<=width*9/16+1);assert.equal(t.zoom,Math.max(1,w/width,h/(width*9/16)));assert(Math.abs(t.width/t.height-w/h)<.01);
  }
 }
 for(const value of ['1600',1760,1440,1280,1366,0,Infinity])assert.throws(()=>normalize('renderWidth',value));
 const continuous=viewport.target(3000,1700,1600);assert(continuous.width<=1600&&continuous.height<=900);assert.equal(continuous.zoom,Math.max(3000/1600,1700/900));
});
test('window resize keeps 16:9 content below the 38 DIP toolbar and anchors opposite edges',()=>{
 const old={x:100,y:80,width:960,height:578};
 for(const edge of ['top','bottom','left','right','top-left','bottom-right']){
  const b=viewport.windowBounds({x:80,y:60,width:1100,height:700},edge,old);
  assert(Math.abs((b.height-38)-b.width*9/16)<=.5);
  if(edge.includes('left'))assert.equal(b.x+b.width,old.x+old.width);
  if(edge.includes('top'))assert.equal(b.y+b.height,old.y+old.height);
 }
});
test('render setting upgrades once to adaptive and retains later manual choices',t=>{
 const fs=require('fs'),path=require('path'),{Settings}=require('../src/main/settings');
 const base=path.resolve(__dirname,'../.cache');fs.mkdirSync(base,{recursive:true});const dir=fs.mkdtempSync(path.join(base,'render-upgrade-')),file=path.join(dir,'settings.json');
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir);});
 fs.writeFileSync(file,JSON.stringify({renderWidth:1600,muted:true}));let settings=new Settings(file);
 assert.equal(settings.get('renderWidth'),'auto');assert(settings.get('muted'));
 settings.set('renderWidth',1920);assert.equal(new Settings(file).get('renderWidth'),1920);
 fs.writeFileSync(file,JSON.stringify({renderWidth:1760,renderDefaultsVersion:1}));assert.equal(new Settings(file).get('renderWidth'),'auto');
});
test('boss key preserves visible/minimized windows, can restore without focus, and rejects conflicts atomically',()=>{
 const callbacks=new Map(),occupied=new Set(['Ctrl+Alt+J']);
 const shortcuts={register:(key,fn)=>{if(occupied.has(key))return false;callbacks.set(key,fn);return true;},unregister:key=>callbacks.delete(key)};
 const window=(visible,minimized=false)=>({visible,minimized,dead:false,isVisible(){return this.visible;},isDestroyed(){return this.dead;},isMinimized(){return this.minimized;},hide(){this.visible=false;},show(){this.visible=true;},minimize(){this.minimized=true;},focus(){this.focused=true;}});
 const first=window(true),second=window(true,true),hidden=window(false),closed=window(true);
 const boss=new BossKey(shortcuts,()=>[first,second,hidden,closed],()=>first);boss.bind('Ctrl+Alt+H');callbacks.get('Ctrl+Alt+H')();assert(!first.visible&&!second.visible);
 closed.dead=true;callbacks.get('Ctrl+Alt+H')();assert(first.visible&&first.focused&&second.visible&&second.minimized&&!hidden.visible);
 assert.throws(()=>boss.bind('Ctrl+Alt+J'),/占用/);assert(callbacks.has('Ctrl+Alt+H'));
 boss.bind('Ctrl+Alt+K');assert(!callbacks.has('Ctrl+Alt+H')&&callbacks.has('Ctrl+Alt+K'));
 boss.bind('');assert.equal(callbacks.size,0);boss.destroy();
});
