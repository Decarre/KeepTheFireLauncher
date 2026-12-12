'use strict';
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const root=path.resolve(__dirname,'..'),dpi=process.argv.includes('--dpi150')?'1.5':'1';
app.commandLine.appendSwitch('force-device-scale-factor',dpi);
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const paths=initializePaths(app,path.join(root,'.cache/viewport-integration-'+process.pid));
const settings=new Settings(paths.settings);settings.set('h264Cache',false);
const resource=(...parts)=>path.join(root,'resources',...parts);configureRuntime(app,settings,resource);
const movie=require('./flash-fixture').makeClockMovie();let port,framePort,staleOnLoad=false;
const {renderDensity}=require('../src/main/game-render-scale');
const handler=(req,res)=>{res.setHeader('Content-Type',req.url==='/clock.swf'?'application/x-shockwave-flash':'text/html');
 if(req.url==='/clock.swf'){res.end(movie);return;}
 if(req.url==='/frame'){res.end('<!doctype html><html><body style="margin:0"><script>window.frameMarker="kept"</script>Frame</body></html>');return;}
 const lateLayout=staleOnLoad?`
  window.addEventListener('load',()=>setTimeout(()=>{
   const movie=document.getElementById('movie');
   const size=[innerWidth,innerHeight];
   document.documentElement.style.overflow='auto';
   document.body.style.overflow='visible';
   movie.style.width='calc(100% + 72px)';
   movie.style.height='calc(100% + 72px)';
   const root=document.scrollingElement;
   window.startupOverflow=[root.scrollWidth-root.clientWidth,root.scrollHeight-root.clientHeight];
   window.addEventListener('resize',function resize(event){
    if(!event.isTrusted || (innerWidth===size[0] && innerHeight===size[1]))return;
    movie.style.removeProperty('width');movie.style.removeProperty('height');
    window.removeEventListener('resize',resize);
   });
  },650));
 `:'';
 res.end('<!doctype html><html><head><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}embed{width:100%;height:100%;display:block}iframe{position:absolute;bottom:0;right:0;width:180px;height:100px;border:0}</style></head><body><embed id="movie" src="/clock.swf" type="application/x-shockwave-flash" allowscriptaccess="always"><iframe src="http://127.0.0.1:'+framePort+'/frame"></iframe><script>window.pageMarker="kept";'+lateLayout+'</script></body></html>');};
const server=http.createServer(handler),frame=http.createServer(handler);
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
const {RequestRouter}=require('../src/main/request-router'),attach=RequestRouter.prototype.attach;
RequestRouter.prototype.attach=function(target){this.policy=details=>/^https:\/\//.test(details.url)?{redirectURL:'http://127.0.0.1:'+port+'/stage'}:{};return attach.call(this,target);};
const report={dpi,checks:[],samples:[]};let finished=false,game;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,label){for(let i=0;i<160;i++){try{const result=await fn();if(result)return result;}catch(_){}await pause(50);}throw new Error('Timeout '+label);}
const evaluate=(win,js)=>win.webContents.executeJavaScript(js);
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);server.close();frame.close();report.passed=!error;if(error)report.error=error.stack;fs.writeFileSync(path.join(root,'.cache/verification/viewport-'+dpi+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Viewport timeout')),55000);
(async()=>{
 [port,framePort]=await Promise.all([listen(server),listen(frame)]);
 require('../src/main/application').start({app,paths,settings,resource});await app.whenReady();
 const home=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('launcher.html')),'home');
 await until(()=>evaluate(home,'document.getElementById("renderWidth").value==="auto"'),'default resolution');
 assert(await evaluate(home,'document.getElementById("renderWidth").closest("label").previousElementSibling.querySelector("#flashQuality")!==null'));
 await evaluate(home,'document.getElementById("launchGame").click()');game=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('game.html')),'game');
 await until(()=>evaluate(game,'!document.getElementById("empty-game-add").disabled'),'ready');await evaluate(game,'document.getElementById("empty-game-add").click()');
 const guest=await until(async()=>{const id=await evaluate(game,'document.querySelector("webview").getWebContentsId()');return webContents.fromId(id);},'guest');
 await until(()=>guest.executeJavaScript('document.getElementById("movie")&&typeof document.getElementById("movie").GetVariable==="function"&&Number(document.getElementById("movie").GetVariable("clock"))>0'),'real Flash');
 const densitySelect = 'document.getElementById("gameRenderDensity")';
 assert.equal(await evaluate(home,densitySelect+'.value'),'auto');
 await until(async()=>Math.abs(await guest.executeJavaScript('devicePixelRatio')-Number(dpi))<.01,'default system density');
 const chooseDensity = value => evaluate(home,`(() => { const select = ${densitySelect}; select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change',{bubbles:true})); })()`);
 const logicalSize = await guest.executeJavaScript('[innerWidth,innerHeight]');
 await chooseDensity('custom');
 await evaluate(home,`(() => { const input=document.getElementById('customRenderDensity'); input.value='0.5'; input.form.requestSubmit(); })()`);
 await until(()=>settings.get('gameRenderDensity')===0.5,'saved half density');
 await until(async()=>Math.abs(await guest.executeJavaScript('devicePixelRatio')-0.5)<.01,'half density applied');
 assert.deepStrictEqual(await guest.executeJavaScript('[innerWidth,innerHeight]'),logicalSize);
 await until(()=>evaluate(home,'!'+densitySelect+'.disabled'),'density control ready');
 await chooseDensity('auto');
 await until(()=>settings.get('gameRenderDensity')==='auto','saved density opt-out');
 await guest.executeJavaScript('document.getElementById("movie").SetVariable("viewportMarker","kept")');
 const stable=async label=>{const state=await until(()=>evaluate(game,'window.__easyLauncherViewport&&window.__easyLauncherViewport.status==="matched"&&window.__easyLauncherViewport'),'matched '+label);assert(Math.abs(state.actual.width-state.width)<=2&&Math.abs(state.actual.height-state.height)<=2);if(settings.get('renderWidth')==='auto'){assert.equal(state.zoom,1);assert.equal(state.limit,null);assert(Math.abs(state.actual.dpr-Number(dpi))<.01);}else{assert(state.width<=settings.get('renderWidth')+1);assert(state.height<=settings.get('renderWidth')*9/16+1);assert.equal(state.zoom,Math.max(1,state.hostWidth/state.limit,state.hostHeight/(state.limit*9/16)));}assert(await guest.executeJavaScript('window.pageMarker==="kept"&&document.getElementById("movie").GetVariable("viewportMarker")==="kept"'));report.samples.push({label,...state});return state;};
 game.setSize(1800,1057);await pause(350);
 for(const width of [1920,1600]){
  await evaluate(home,`document.getElementById('renderWidth').value='${width}';document.getElementById('renderWidth').dispatchEvent(new Event('change',{bubbles:true}))`);
  await until(()=>settings.get('renderWidth')===width,'saved resolution');await pause(300);await stable(String(width));
 }
 assert(new Set(report.samples.map(s=>s.zoom)).size===2);assert.equal(new Settings(paths.settings).get('renderWidth'),1600);
 report.checks.push('two persisted resolution ceilings update existing real Flash guest without navigation/reload, using distinct continuous zoom factors');
 for(const [label,action] of [['maximize',()=>game.maximize()],['restore',()=>game.unmaximize()],['fullscreen',()=>game.setFullScreen(true)],['leave-fullscreen',()=>game.setFullScreen(false)]]){action();await pause(650);await stable(label);}
 assert(!game.isFullScreen());assert(await evaluate(game,'!document.body.classList.contains("fullscreen")'));
 game.emit('will-resize',{preventDefault(){}},{...game.getBounds(),width:1050,height:800},{edge:'right'});await pause(350);
 const toolbarHeight=await evaluate(game,'document.querySelector(".toolbar").getBoundingClientRect().height');
 assert.equal(toolbarHeight,38);
 const bounds=game.getBounds();assert(Math.abs(bounds.height-toolbarHeight-bounds.width*9/16)<=2,JSON.stringify(bounds));await stable('aspect resize');
 await guest.reload();await until(()=>guest.executeJavaScript('typeof document.getElementById("movie").GetVariable==="function"'),'reload movie');await guest.executeJavaScript('document.getElementById("movie").SetVariable("viewportMarker","kept")');await pause(400);await stable('navigation');
 report.checks.push('actual guest viewport and plugin survive maximize/restore/fullscreen/aspect resize; navigation reapplies zoom; app DPI '+dpi);
 const finalScale=await stable('game-only density');const hostDpr=await evaluate(game,'devicePixelRatio');
 for(const sample of report.samples)assert(Math.abs(sample.actual.dpr-renderDensity(sample.zoom).rasterZoom)<.01,JSON.stringify(sample));
 assert(Math.abs(hostDpr-Number(dpi))<.01);
 const overflow=await guest.executeJavaScript('({width:document.documentElement.scrollWidth-innerWidth,height:document.documentElement.scrollHeight-innerHeight})');assert(overflow.width<=1&&overflow.height<=1);
 report.checks.push('raster DPR aligns to eighth pixels while continuous viewport, native host DPI and overflow bounds remain unchanged');
 await evaluate(home,`document.getElementById('renderWidth').value='1920';document.getElementById('renderWidth').dispatchEvent(new Event('change',{bubbles:true}))`);
 await until(()=>settings.get('renderWidth')===1920,'saved 1920 ceiling');
 game.setSize(2560,1392);
 await until(()=>evaluate(game,'window.__easyLauncherViewport?.limit===1920 && window.__easyLauncherViewport.zoom>1'),'scaled 1920 viewport');
 staleOnLoad=true;
 await guest.reload();
 const startupOverflow=await until(()=>guest.executeJavaScript('window.startupOverflow'),'late Flash overflow');
 assert(startupOverflow.every(size=>size>1),JSON.stringify(startupOverflow));
 await until(()=>guest.executeJavaScript('document.scrollingElement.scrollWidth-document.scrollingElement.clientWidth<=1 && document.scrollingElement.scrollHeight-document.scrollingElement.clientHeight<=1'),'overflow corrected without switching resolution');
 await until(()=>evaluate(game,'window.__easyLauncherViewport.status==="matched"'),'post-load viewport synchronized');
 report.checks.push('1920 preset corrects late horizontal and vertical overflow after navigation without switching presets');
 await evaluate(home,'document.getElementById("renderWidth").value="auto";document.getElementById("renderWidth").dispatchEvent(new Event("change",{bubbles:true}))');
 await until(()=>settings.get('renderWidth')==='auto','adaptive saved');await pause(400);await stable('adaptive live');
 let prevented=false;game.emit('will-resize',{preventDefault(){prevented=true;}},{...game.getBounds(),width:1100,height:800},{edge:'right'});assert(!prevented);
 game.setSize(1100,800);await pause(400);
 await until(()=>evaluate(game,'window.__easyLauncherViewport.hostWidth===document.getElementById("container").clientWidth&&window.__easyLauncherViewport.hostHeight===document.getElementById("container").clientHeight'),'resized viewport current');
 const free=await stable('adaptive non-16:9 resize');assert(Math.abs(free.hostWidth/free.hostHeight-16/9)>.05);
 assert.equal(await evaluate(home,'document.getElementById("renderWidth").options.length'),3);
 assert.equal(new Settings(paths.settings).get('renderWidth'),'auto');
 report.checks.push('adaptive clears emulated density, restores native DPI and 1x zoom without reload, accepts non-16:9 windows and persists; removed choices absent');
 await evaluate(home,'document.getElementById("preferencesPanel").open=true');await pause(150);fs.writeFileSync(path.join(root,'.cache/verification/render-settings-'+dpi+'.png'),(await home.webContents.capturePage()).toPNG());finish();
})().catch(finish);
