'use strict';
const {app,BrowserWindow}=require('electron');
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{configureRuntime}=require('../src/main/game-runtime'),{tag}=require('../src/main/visibility-swf');
const root=path.resolve(__dirname,'..'),choice=process.argv.includes('--flash32')?'bundled':'system';
initializePaths(app,path.join(root,'.cache/render-probe-'+process.pid));
configureRuntime(app,{get:key=>({flashChoice:choice,forceGpu:true})[key]},(...parts)=>path.join(root,'resources',...parts));
const report={flash:choice,modes:[]};let win,server,guest;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){try{const result=await fn();if(result)return result;}catch(_){}await pause(80);}throw new Error('Flash render fixture did not load');}
const evaluate=js=>guest.executeJavaScript(js);
async function finish(error){clearTimeout(deadline);report.passed=!error;if(error)report.error=error.stack;fs.mkdirSync(path.join(root,'.cache/verification'),{recursive:true});fs.writeFileSync(path.join(root,'.cache/verification/render-'+choice+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));if(server)server.close();app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Render probe timeout')),50000);
app.whenReady().then(async()=>{
 const attrs=Buffer.alloc(4);attrs.writeUInt32LE(8);
 const bits='10000'+[0,19200,0,10800].map(n=>n.toString(2).padStart(16,'0')).join('');const rect=Buffer.from(bits.padEnd(Math.ceil(bits.length/8)*8,'0').match(/.{8}/g).map(b=>parseInt(b,2)));
 const body=Buffer.concat([rect,Buffer.from([0,60,1,0]),tag(69,attrs),tag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('RenderProbe\0'),fs.readFileSync(path.join(root,'tests/fixtures/render-probe.abc'))])),tag(76,Buffer.concat([Buffer.from([1,0,0,0]),Buffer.from('RenderProbe\0')])),tag(1,Buffer.alloc(0)),tag(0,Buffer.alloc(0))]);
 const header=Buffer.from([70,87,83,17,0,0,0,0]);header.writeUInt32LE(body.length+8,4);const movie=Buffer.concat([header,body]);
 server=http.createServer((req,res)=>{if(req.url==='/probe.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(movie);}else {const mode=new URL(req.url,'http://localhost').searchParams.get('mode');res.setHeader('Content-Type','text/html');res.end('<!doctype html><body style="margin:0"><embed id="movie" type="application/x-shockwave-flash" src="/probe.swf" width="960" height="540" quality="low" wmode="'+mode+'" allowscriptaccess="always"></body>');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 win=new BrowserWindow({width:980,height:600,show:true,webPreferences:{webviewTag:true,nodeIntegration:false,contextIsolation:true}});
 win.webContents.on('did-attach-webview',(_event,wc)=>{guest=wc;});
 await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins style="width:960px;height:540px" src="http://127.0.0.1:'+server.address().port+'/?mode=window"></webview>'));
 await until(()=>guest);
 report.features=app.getGPUFeatureStatus();const gpu=await app.getGPUInfo('complete');report.gpu={devices:gpu.gpuDevice,aux:gpu.auxAttributes};
 const densityTest=process.argv.includes('--density');
 if(densityTest)guest.debugger.attach('1.3');
 for(const mode of densityTest?['auto',1,0.75]:['window','opaque','direct']){
  await guest.loadURL('http://127.0.0.1:'+server.address().port+'/?mode='+(densityTest?'window':mode));
  if(densityTest){
   const scale=new (require('../src/main/game-render-scale').GameRenderScale)(guest,console.error,true,mode);
   await scale.pending;
  }
  const stats=()=>evaluate('JSON.parse(document.getElementById("movie").renderStats())');await until(stats);await pause(500);
  const a=await stats(),start=process.hrtime(),cpu=[];app.getAppMetrics();
  for(let i=0;i<12;i++){await pause(250);cpu.push(app.getAppMetrics().filter(m=>/pepper|ppapi/i.test(m.type)).reduce((n,m)=>n+m.cpu.percentCPUUsage,0));}
  const b=await stats(),elapsed=process.hrtime(start),seconds=elapsed[0]+elapsed[1]/1e9;
  const entry={mode,ratio:await evaluate('devicePixelRatio'),fps:(b.frames-a.frames)/seconds,cpuMean:cpu.reduce((a,b)=>a+b,0)/cpu.length,flashRatio:(b.clock-a.clock)/seconds/1000};
  assert(entry.fps>5);assert(Math.abs(entry.flashRatio-1)<0.15);report.modes.push(entry);
  fs.writeFileSync(path.join(root,'.cache/verification/render-'+choice+'-'+mode+'.png'),(await guest.capturePage()).toPNG());
 }
 await finish();
}).catch(finish);
