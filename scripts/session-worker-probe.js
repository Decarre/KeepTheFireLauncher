const {app}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
app.setPath('userData',fs.mkdtempSync(path.resolve(__dirname,'../.cache/worker-')));
app.whenReady().then(async()=>{
 const base=path.resolve(__dirname,'../dist/win-unpacked/resources/app.asar/src/main');
 const worker=require(path.join(base,'battle-patch-worker'));
 const raw=fs.readFileSync(process.argv[2]);
 const clock=()=>Number(process.hrtime.bigint())/1e6;
 let last=clock(),max=0,ticks=0;
 const beat=setInterval(()=>{const now=clock();max=Math.max(max,now-last);last=now;ticks++},5);
 const [a,b]=await Promise.all([worker.prepare(raw,true),worker.prepare(raw,true)]);
 clearInterval(beat);max=Math.max(clock()-last,max);
 const before=clock();
 const sync=require(path.join(base,'battle-unit-details-swf')).patchBattleUnitDetails(raw,true);
 console.log({fallback:worker.workerFailed(),syncMs:Math.round(clock()-before),maxGapMs:Math.round(max),ticks});
 assert(a&&a.equals(sync)&&a===b);assert(!worker.workerFailed());assert(ticks>0);
 app.exit(0);
}).catch(e=>{console.error(e.message);app.exit(1)});
