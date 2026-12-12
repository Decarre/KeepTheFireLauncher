'use strict';
const {app,BrowserWindow,globalShortcut}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'..'),{initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings');
const paths=initializePaths(app,path.join(root,'.cache/boss-integration-'+process.pid)),settings=new Settings(paths.settings);
settings.set('h264Cache',false);settings.set('shortcuts',{...settings.get('shortcuts'),'boss-key':'Ctrl+Alt+Shift+F10'});
const callbacks=new Map(),register=globalShortcut.register.bind(globalShortcut),unregister=globalShortcut.unregister.bind(globalShortcut);
globalShortcut.register=(key,callback)=>{if(key==='Ctrl+Alt+Shift+J')return false;const ok=register(key,callback);if(ok)callbacks.set(key,callback);return ok;};
globalShortcut.unregister=key=>{callbacks.delete(key);unregister(key);};
require('../src/main/application').start({app,paths,settings,resource:(...parts)=>path.join(root,'resources',...parts)});
const report={checks:[]};let finished=false;const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,label){for(let i=0;i<100;i++){const result=await fn();if(result)return result;await pause(50);}throw new Error('Timeout '+label);}
const evaluate=(win,js)=>win.webContents.executeJavaScript(js);
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);for(const key of callbacks.keys())unregister(key);report.passed=!error;if(error)report.error=error.stack;fs.writeFileSync(path.join(root,'.cache/verification/boss.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Boss key timeout')),25000);
app.whenReady().then(async()=>{
 const home=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('launcher.html')),'home');
 await until(()=>evaluate(home,'!!document.querySelector("[data-shortcut-id=boss-key]")'),'binding UI');
 assert(globalShortcut.isRegistered('Ctrl+Alt+Shift+F10'));
 await evaluate(home,'document.getElementById("launchGame").click();document.getElementById("launchGame").click()');
 const games=await until(()=>{const all=BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().endsWith('game.html'));return all.length===2&&all.every(w=>w.isVisible())?all:false;},'two windows');
 home.show();await until(()=>home.isVisible(),'visible home');const ids=games.map(w=>w.webContents.id);games[0].focus();await pause(120);
 callbacks.get('Ctrl+Alt+Shift+F10')();assert([home,...games].every(w=>!w.isVisible()));
 callbacks.get('Ctrl+Alt+Shift+F10')();assert([home,...games].every(w=>w.isVisible()));assert.deepEqual(games.map(w=>w.webContents.id),ids);
 games[1].hide();callbacks.get('Ctrl+Alt+Shift+F10')();assert(!home.isVisible()&&!games[0].isVisible());callbacks.get('Ctrl+Alt+Shift+F10')();assert(home.isVisible()&&games[0].isVisible()&&!games[1].isVisible());
 report.checks.push('native global registration succeeds; registered callback hides/restores real homepage and two game windows without recreating webContents; previously hidden window stays hidden');
 await evaluate(home,`document.querySelector('[data-shortcut-id="boss-key"]').dispatchEvent(new KeyboardEvent('keydown',{key:'b',ctrlKey:true,altKey:true,shiftKey:true,bubbles:true,cancelable:true}))`);
 await until(()=>settings.get('shortcuts')['boss-key']==='Ctrl+Alt+Shift+B','remap');assert(!globalShortcut.isRegistered('Ctrl+Alt+Shift+F10'));assert(globalShortcut.isRegistered('Ctrl+Alt+Shift+B'));
 await evaluate(home,`document.querySelector('[data-shortcut-id="boss-key"]').dispatchEvent(new KeyboardEvent('keydown',{key:'j',ctrlKey:true,altKey:true,shiftKey:true,bubbles:true,cancelable:true}))`);
 await until(()=>evaluate(home,'document.getElementById("message").textContent.includes("占用")'),'conflict');assert.equal(settings.get('shortcuts')['boss-key'],'Ctrl+Alt+Shift+B');assert(globalShortcut.isRegistered('Ctrl+Alt+Shift+B'));
 await evaluate(home,`document.querySelector('[data-shortcut-id="boss-key"]').parentElement.querySelector('button:not(.info-button)').click()`);
 await until(()=>settings.get('shortcuts')['boss-key']==='','disabled');assert(!globalShortcut.isRegistered('Ctrl+Alt+Shift+B'));
 report.checks.push('settings keyboard capture replaces native registration live; simulated occupied accelerator rejects without overwriting old key; clear unregisters');finish();
}).catch(finish);
