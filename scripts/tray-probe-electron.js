'use strict';
const {app,BrowserWindow,ipcMain,screen}=require('electron');
const {EventEmitter}=require('events');
const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'..');require('../src/main/paths').initializePaths(app,path.join(root,'.cache/tray-integration-'+process.pid));
const THEMES=require('../src/main/themes');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,label){for(let i=0;i<100;i++){const result=await fn();if(result)return result;await pause(50);}throw new Error('Timeout '+label);}
const report={checks:[]};let finished=false,controller;
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);if(controller)controller.destroy();report.passed=!error;if(error)report.error=error.stack;fs.writeFileSync(path.join(root,'.cache/verification/tray.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Tray timeout')),20000);
app.whenReady().then(async()=>{
 const area=screen.getPrimaryDisplay().workArea, tray=new EventEmitter(), calls=[];let mode='light';
 tray.getBounds=()=>({x:area.x+area.width-60,y:area.y+area.height,width:24,height:24});
 const colors=()=>{const t=THEMES[mode];return {mode,bg1:t.winBg,text:t.text,border:t.toolbarBorder,btnHover:t.hover,accent:t.accent};};
 controller=require('../src/main/tray-menu')({tray,screen:{getCursorScreenPoint:()=>({x:area.x+area.width-50,y:area.y+area.height}),getDisplayNearestPoint:()=>({workArea:area})},colors,openLauncher:()=>calls.push('open'),newGame:()=>calls.push('new'),quit:()=>calls.push('quit')});
 tray.emit('click');assert.deepEqual(calls,['open']);assert.equal(tray.listenerCount('double-click'),0);
 tray.emit('right-click');const menu=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('tray.html')),'menu');
 await until(()=>menu.isVisible(),'visible');await pause(180);
 const evaluate=js=>menu.webContents.executeJavaScript(js);
 assert.equal(await evaluate('getComputedStyle(document.querySelector("nav")).borderRadius'),'12px');
 assert.equal(await evaluate('getComputedStyle(document.body).backgroundColor'),'rgba(0, 0, 0, 0)');
 const bounds=menu.getBounds();assert(bounds.x>=area.x&&bounds.x+bounds.width<=area.x+area.width&&bounds.y>=area.y&&bounds.y+bounds.height<=area.y+area.height);
 const lightImage=await menu.webContents.capturePage();assert.equal(lightImage.toBitmap()[3],0);fs.writeFileSync(path.join(root,'.cache/verification/tray-light.png'),lightImage.toPNG());
 mode='dark';controller.refresh();await until(()=>evaluate('document.documentElement.dataset.theme==="dark"'),'dark');await pause(180);
 fs.writeFileSync(path.join(root,'.cache/verification/tray-dark.png'),(await menu.webContents.capturePage()).toPNG());
 ipcMain.emit('tray-menu-action',{sender:{}},'quit');assert(!calls.includes('quit'));
 await evaluate('window.trayAPI.action("not-supported")');assert(!calls.includes('quit'));
 for(const action of ['open','new','quit']){tray.emit('right-click');await until(()=>menu.isVisible(),'reopen');await evaluate(`document.querySelector('[data-action="${action}"]').click()`);await until(()=>!menu.isVisible(),'hide after action');assert.equal(calls[calls.length-1],action);}
 tray.emit('right-click');await until(()=>menu.isVisible(),'escape menu');await evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');await until(()=>!menu.isVisible(),'escape hidden');
 tray.emit('right-click');await until(()=>menu.isVisible(),'blur menu');menu.emit('blur');assert(!menu.isVisible());
 tray.emit('right-click');await until(()=>menu.isVisible(),'single click menu');tray.emit('click');assert(!menu.isVisible());assert.equal(calls[calls.length-1],'open');
 report.checks.push('single tray click opens launcher with no double-click binding; right-click creates transparent rounded menu clamped to work area; light/dark previews', 'real dedicated preload IPC routes all three actions, rejects foreign sender and unknown action, hides on selection/Escape/blur/single click');finish();
}).catch(finish);
