'use strict';
const { app, BrowserWindow, nativeImage, nativeTheme } = require('electron');
const fs = require('fs'), path = require('path'), assert = require('assert');
const { initializePaths } = require('../src/main/paths');
const { Settings } = require('../src/main/settings');
const { RequestRouter } = require('../src/main/request-router');
const attach = RequestRouter.prototype.attach;
RequestRouter.prototype.attach = function (target) { this.policy = () => ({ cancel: true }); return attach.call(this, target); };
const root = path.resolve(__dirname, '..'), paths = initializePaths(app, path.join(root, '.cache/appearance-integration'));
const settings = new Settings(paths.settings); settings.set('h264Cache', false);settings.set('muted',false);settings.set('followSystem',true);nativeTheme.themeSource='light';
require('../src/main/application').start({ app, paths, settings, resource: (...parts) => path.join(root,'resources',...parts) });
const report = { checks: [] }; let finished = false;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn,label) { for(let i=0;i<100;i++){const result=await fn();if(result)return result;await pause(50);}throw new Error('Timeout '+label); }
const evaluate=(win,code)=>win.webContents.executeJavaScript(code);
function finish(error) {
  if(finished)return;finished=true;clearTimeout(deadline);report.passed=!error;if(error)report.error=error.stack;
  fs.writeFileSync(path.join(root,'.cache/verification/appearance.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);
}
const deadline=setTimeout(()=>finish(new Error('Appearance timeout')),20000);
function edge(win, selector, near) {
  return evaluate(win,`(() => {const el=document.querySelector(${JSON.stringify(selector)}),r=el.getBoundingClientRect();el.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:${near ? 'r.right-2' : 'r.left+20'},clientY:r.top+20}));return {visible:el.classList.contains('scroll-edge-active'),color:getComputedStyle(el,'::-webkit-scrollbar-thumb').backgroundColor,overflow:el.scrollHeight>el.clientHeight};})()`);
}
app.whenReady().then(async()=>{
  for(const file of ['KeepTheFireLauncher.png','Tray.png']) {
    const icon=nativeImage.createFromPath(path.join(root,'resources/icons',file)),pixels=icon.toBitmap(),size=icon.getSize(); let opaque=0, red=0, cream=0;
    for(let i=0;i<pixels.length;i+=4) {
      if(!pixels[i+3]) continue;
      opaque++;
      if(pixels[i+2]>200 && pixels[i+1]<110 && pixels[i]<90) red++;
      if(pixels[i+2]>235 && pixels[i+1]>220 && pixels[i]>200) cream++;
    }
    assert(opaque>size.width*size.height*0.8 && red>opaque/2 && cream>opaque*0.05);
    assert.equal(pixels[3],0);
  }
  const ico=fs.readFileSync(path.join(root,'resources/icons/KeepTheFireLauncher.ico')); assert.equal(ico.readUInt16LE(2),1);assert.equal(ico.readUInt16LE(4),7);
  report.checks.push('application and tray icons contain the red and cream fire emblem; seven ICO sizes present');
  const launcher=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('launcher.html')),'launcher');
  await until(()=>evaluate(launcher,'document.getElementById("theme").options.length>0'),'initialized');
  assert.equal(await evaluate(launcher,'!!document.querySelector(".intro")'),false);
  assert.equal(await evaluate(launcher,'document.querySelectorAll(".game-card").length'),1);
  assert(await evaluate(launcher,'document.querySelector(".brand img").complete && document.querySelector(".brand img").naturalWidth>0'));
  assert.deepEqual(await evaluate(launcher, '[...document.querySelectorAll("details.settings-panel")].map(panel => panel.id || panel.querySelector("summary").id)'),
    ['syncPanel', 'runtimePanel', 'addonPanel', 'preferencesPanel', 'assistantPanel', 'shortcutSettings', 'cachePanel', 'localPanel', 'aboutPanel', 'usageNoticeTitle']);
  assert.equal(await evaluate(launcher,'document.querySelectorAll("details.settings-panel[open]").length'),0);
  assert(await evaluate(launcher,'document.getElementById("aboutPanel").textContent.includes("依赖小黑") && document.getElementById("aboutPanel").textContent.includes("KeepTheFireLauncher") && !document.getElementById("aboutPanel").textContent.includes("489455643")'));
  assert.equal(await evaluate(launcher,'document.getElementById("referenceProject").href'),'https://github.com/kirito10010/naruto-launcher');
  assert.equal(await evaluate(launcher,'document.getElementById("projectHome").href'),'https://github.com/Decarre/KeepTheFireLauncher');
  fs.writeFileSync(path.join(root,'.cache/verification/launcher-collapsed.png'),(await launcher.webContents.capturePage()).toPNG());
  await evaluate(launcher,'document.getElementById("preferencesPanel").querySelector("summary").click()');
  assert.equal(await evaluate(launcher,'document.getElementById("preferencesPanel").open'),true);
  report.checks.push('six default-collapsed panels, author information and canonical reference URL; summary click expands preferences');
  let result=await edge(launcher,'main',false);assert(result.overflow);assert.equal(result.visible,false);assert.equal(result.color,'rgba(0, 0, 0, 0)');
  result=await edge(launcher,'main',true);assert(result.visible);assert.notEqual(result.color,'rgba(0, 0, 0, 0)');
  result=await edge(launcher,'main',false);assert.equal(result.visible,false);
  await pause(150);
  fs.writeFileSync(path.join(root,'.cache/verification/launcher-clean.png'),(await launcher.webContents.capturePage()).toPNG());
  report.checks.push('single game entry, introduction removed, UI icon visible; scrollbar hidden/edge shown/away hidden');
  await evaluate(launcher,'document.getElementById("launchGame").click()');
  const game=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('game.html')),'game');
  await until(()=>evaluate(game,'!document.getElementById("empty-game-add").disabled'),'empty ready');
  await pause(150);
  assert(await evaluate(game,`(() => {
    const button=document.getElementById('empty-game-add').getBoundingClientRect();
    const icon=document.querySelector('#empty-game-add svg').getBoundingClientRect();
    return Math.abs(button.x+button.width/2-icon.x-icon.width/2)<0.5 && Math.abs(button.y+button.height/2-icon.y-icon.height/2)<0.5;
  })()`));
  fs.writeFileSync(path.join(root,'.cache/verification/empty-centered.png'),(await game.webContents.capturePage()).toPNG());
  await evaluate(game,'document.getElementById("empty-game-add").click()');
  await until(()=>evaluate(game,'document.querySelectorAll("webview").length===1'),'game tab');
  assert(await evaluate(game,'document.querySelector("webview").src.startsWith("https://minigame.qq.com/") || document.querySelector("webview").src.startsWith("https://huoying.qq.com/")'));
  assert(await evaluate(game,`(() => {const ids=['btn-refresh','btn-mute','tab-add-h'];const rects=ids.map(id=>document.getElementById(id).getBoundingClientRect());return rects.every(r=>r.width>0)&&rects[0].right<=rects[1].left&&rects[1].right<=rects[2].left;})()`));
  assert.equal(await evaluate(game,`!!document.querySelector('[data-act="refresh"],[data-act="mute"]')`),false);
  await until(()=>evaluate(game,'(() => { try { return document.querySelector("webview").getWebContentsId()>0; } catch (_) { return false; } })()'),'guest attached');
  await evaluate(game,'syncSpeedDisplay()');
  await evaluate(game,'document.getElementById("btn-mute").click()');
  await until(()=>new Settings(paths.settings).get('muted')===true,'mute saved');
  assert.equal(await evaluate(game,'document.getElementById("btn-mute").getAttribute("aria-pressed")'),'true');
  assert.equal(await evaluate(game,'getComputedStyle(document.querySelector(".speaker-cross")).display'),'block');
  assert.equal(await evaluate(game,'document.querySelector("webview").isAudioMuted()'),true);
  await evaluate(game,'document.getElementById("btn-mute").click()');
  await until(()=>new Settings(paths.settings).get('muted')===false,'unmute saved');
  assert.equal(await evaluate(game,'document.getElementById("btn-mute").getAttribute("aria-pressed")'),'false');
  assert.equal(await evaluate(game,'getComputedStyle(document.querySelector(".speaker-cross")).display'),'none');
  // Keep existing refresh semantics: dispatch to the active tab only.
  await evaluate(game,'window.__refreshed=0;document.querySelector("webview").reloadIgnoringCache=()=>{window.__refreshed++};document.getElementById("btn-refresh").click()');
  assert.equal(await evaluate(game,'window.__refreshed'),1);
  game.webContents.send('shortcut','mute');
  await until(()=>evaluate(game,'document.getElementById("btn-mute").getAttribute("aria-pressed")==="true"'),'mute shortcut icon');
  game.webContents.send('shortcut','mute');
  await until(()=>evaluate(game,'document.getElementById("btn-mute").getAttribute("aria-pressed")==="false"'),'unmute shortcut icon');
  for(const mode of ['light','dark']){
    nativeTheme.themeSource=mode;await until(()=>evaluate(game,`document.documentElement.dataset.theme==='${mode}'`),'toolbar theme '+mode);await pause(160);
    fs.writeFileSync(path.join(root,'.cache/verification/game-toolbar-'+mode+'.png'),(await game.webContents.capturePage({x:0,y:0,width:game.getContentSize()[0],height:44})).toPNG());
  }
  await evaluate(game,"window.easyIPC.invoke('set-setting','tabDisplayMode','sidebar')");
  assert(await evaluate(game,'document.getElementById("btn-mute").getBoundingClientRect().width>0 && document.getElementById("tab-add-h").getBoundingClientRect().width>0'));
  await evaluate(game,"window.easyIPC.invoke('set-setting','tabDisplayMode','taskbar')");
  report.checks.push('refresh/mute icons precede add button; menu duplicates removed; click and shortcut update cross and persisted mute; refresh dispatches only to active tab; toolbar stays visible in sidebar mode; light/dark captured');
  await evaluate(game,'document.getElementById("btn-accounts").click()');await pause(350);
  await evaluate(game,`document.getElementById('account-sidebar-list').innerHTML=window.EasyAccountCards.html(Array.from({length:12},(_,i)=>({id:'preview-'+i,qq:'12345678',zoneId:String(880+i),zoneName:String(880+i)+'区',credentialStatus:'missing',credentials:{}})))`);
  assert.equal((await edge(game,'#account-sidebar-list',false)).visible,false);
  result=await edge(game,'#account-sidebar-list',true);assert(result.overflow&&result.visible);
  assert.equal((await edge(game,'#account-sidebar-list',false)).visible,false);
  report.checks.push('game entry retained; account sidebar shares edge-only scrollbar behavior');
  finish();
}).catch(finish);
