'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{configureRuntime}=require('../src/main/game-runtime');
const root=path.resolve(__dirname,'..'),flavor=process.argv.includes('--flash32')?'32':'34';
const paths=initializePaths(app,path.join(root,'.cache/quiz-review/probe/runtime-'+flavor));const settings=new Settings(paths.settings);settings.set('flashChoice',flavor==='32'?'bundled':'system');configureRuntime(app,settings,(...p)=>path.join(root,'resources',...p));
let win,guest;const bytes=fs.readFileSync(path.join(root,process.argv.includes('--original')?'.cache/quiz-review/probe/original.swf':'.cache/quiz-review/probe/fixture.swf'));
const server=http.createServer((req,res)=>{if(req.url==='/target.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(bytes);}else if(req.url==='/fixture.swf'){res.setHeader('Content-Type','application/x-shockwave-flash');res.end(fs.readFileSync(path.join(root,'.cache/quiz-review/probe/bootstrap.swf')));}else {res.setHeader('Content-Type','text/html');res.end('<embed id="movie" src="/fixture.swf" type="application/x-shockwave-flash" allowscriptaccess="always" width="900" height="500">');}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));const movie=code=>guest.executeJavaScript('document.getElementById("movie").'+code).catch(e=>{throw new Error(code+': '+e.message);});
function finish(error){if(error)console.error(error.stack);clearTimeout(deadline);server.close();console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Assistance test deadline')),30000);
app.whenReady().then(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));win=new BrowserWindow({show:false,webPreferences:{webviewTag:true,contextIsolation:true,nodeIntegration:false}});win.webContents.on('did-attach-webview',(_e,w)=>{guest=w;});await win.loadURL('data:text/html,'+encodeURIComponent('<webview plugins src="http://127.0.0.1:'+server.address().port+'/"></webview>'));
for(let i=0;i<100;i++){if(guest&&await guest.executeJavaScript('!!document.getElementById("movie")&&typeof document.getElementById("movie").quizCall==="function"'))break;await pause(50);}



console.log('Flash load error:',await movie('assistError()'));
const call=async(a,t='fixture')=>JSON.parse(await movie('quizCall('+JSON.stringify(a)+','+JSON.stringify(t)+')'));
assert.equal((await call('start')).status,'ok');
for(let n=0;n<10;n++){const r=await call('state');assert.equal(r.status,'ok');}
assert.equal((await call('state')).phase,'reward');
assert.equal((await call('state')).phase,'closing');
assert.equal((await call('state')).status,'done');
let actions=await movie('quizActions()');assert.equal(actions.split('answer:0').length-1,10);assert.equal(actions.split('claim').length-1,1);assert(actions.endsWith('close'));
await call('stop');await movie('quizMode("done")');await call('start');assert.equal((await call('state')).phase,'closing');assert.equal((await call('state')).status,'done');
await call('stop');await movie('quizMode("stuck")');await call('start');await call('state');actions=await movie('quizActions()');await call('state');assert.equal(await movie('quizActions()'),actions,'same question never submits twice');await call('stop');assert.equal((await call('state')).status,'stopped');
console.log('Quiz native checks passed: ten first-option answers, one claim, closed before completion, already claimed, no duplicate submission, stop');finish();
}).catch(finish);
