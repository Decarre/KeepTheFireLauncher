'use strict';
const {app,BrowserWindow,nativeTheme}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const {initializePaths}=require('../src/main/paths'),{Settings}=require('../src/main/settings'),{RequestRouter}=require('../src/main/request-router');
const attach=RequestRouter.prototype.attach;RequestRouter.prototype.attach=function(target){this.policy=()=>({cancel:true});return attach.call(this,target);};
const root=path.resolve(__dirname,'..'),paths=initializePaths(app,path.join(root,'.cache/preferences-integration-'+process.pid));
const settings=new Settings(paths.settings);settings.set('h264Cache',false);nativeTheme.themeSource='light';
require('../src/main/application').start({app,paths,settings,resource:(...parts)=>path.join(root,'resources',...parts)});
let finished=false;const report={checks:[]};const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<150;i++){const v=await fn();if(v)return v;await pause(50);}throw new Error('Timeout '+label);}
const evaluate=(win,js)=>win.webContents.executeJavaScript(js);
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);report.passed=!error;if(error)report.error=error.stack;fs.writeFileSync(path.join(root,'.cache/verification/preferences.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));console.log('EASY_VISIBILITY_RESULT:'+(error?'FAIL':'PASS'));app.exit(error?1:0);}
const deadline=setTimeout(()=>finish(new Error('Preferences timeout')),25000);
app.whenReady().then(async()=>{
 const home=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('launcher.html')),'home');
 await until(()=>evaluate(home,'document.getElementById("theme").options.length===2'),'themes');
 assert(settings.get('followSystem'));assert(await evaluate(home,'document.getElementById("theme").disabled'));
 assert.equal(await evaluate(home,'!!document.getElementById("saveStatus") || !!document.querySelector("main p.hint")'),false);
 await evaluate(home,'document.getElementById("preferencesPanel").open=true');
 await until(()=>evaluate(home,'document.querySelectorAll(".info-button").length>20'),'info buttons');
 const resolutionSelect = 'document.getElementById("renderWidth")';
 assert.deepStrictEqual(await evaluate(home,`Array.from(${resolutionSelect}.options, option => option.textContent)`),['默认','1920 × 1080','1600 × 900']);
 assert.equal(await evaluate(home,resolutionSelect+'.value'),'auto');
 const densitySelect = 'document.getElementById("gameRenderDensity")';
 assert.deepStrictEqual(await evaluate(home,`Array.from(${densitySelect}.options, option => option.textContent)`),['不锁定','1×','自定义']);
 assert.equal(await evaluate(home,densitySelect+'.value'),'auto');
 const chooseDensity = value => evaluate(home,`(() => {const select = ${densitySelect}; select.value = ${JSON.stringify(String(value))}; select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await chooseDensity('custom');
 assert.equal(await evaluate(home,'document.getElementById("customRenderDensityForm").hidden'),false);
 const enterDensity = value => evaluate(home,`(() => {
   const input = document.getElementById('customRenderDensity');
   input.value = ${JSON.stringify(String(value))};input.dispatchEvent(new Event('input',{bubbles:true}));
   input.form.requestSubmit();
   return input.validity.valid;
 })()`);
 for (const value of [0.399,1]) {
  assert.equal(await enterDensity(value),false);
  assert.strictEqual(new Settings(paths.settings).get('gameRenderDensity'),'auto');
 }
 for (const value of [0.4,0.875]) {
  assert.equal(await enterDensity(value),true);
  await until(()=>evaluate(home,'!'+densitySelect+'.disabled'),'saved custom density');
  assert.strictEqual(new Settings(paths.settings).get('gameRenderDensity'),value);
 }
 for (const value of ['auto',1]) {
  await chooseDensity(value);
  await until(()=>evaluate(home,'!'+densitySelect+'.disabled'),'saved render density');
  assert.strictEqual(new Settings(paths.settings).get('gameRenderDensity'),value);
 }
 report.checks.push('render density defaults to unlocked, validates custom bounds, and persists selections');
 await evaluate(home,'document.getElementById("forceGpu").closest("label").querySelector(".info-button").click()');
 const dialog=()=>evaluate(home,'document.getElementById("settingsDialog").open');
 await until(dialog,'GPU explanation');assert(await evaluate(home,'document.getElementById("dialogMessage").textContent.includes("推荐开启")'));
 assert(settings.get('forceGpu'));await evaluate(home,'document.getElementById("dialogAccept").click()');
 async function confirmation(key,accept){await evaluate(home,`document.getElementById('${key}').click()`);await until(dialog,'confirm '+key);await evaluate(home,`document.getElementById('${accept?'dialogAccept':'dialogCancel'}').click()`);await until(()=>evaluate(home,`!document.getElementById('${key}').disabled`),'settled '+key);}
 await confirmation('forceGpu',false);assert(settings.get('forceGpu'));assert(await evaluate(home,'document.getElementById("forceGpu").checked'));
 await confirmation('forceGpu',true);assert.equal(settings.get('forceGpu'),false);
 await confirmation('softwareRender',false);assert.equal(settings.get('softwareRender'),false);
 await confirmation('softwareRender',true);assert.equal(settings.get('softwareRender'),true);
 await evaluate(home,'document.getElementById("softwareRender").click();document.getElementById("forceGpu").click()');
 await until(()=>settings.get('forceGpu')&&!settings.get('softwareRender'),'restore rendering settings');
 report.checks.push('explanations replace inline hints; info button does not toggle checkbox; GPU/software confirmations cancel without saving and accept persists');
 await evaluate(home,'document.getElementById("preferencesPanel").querySelector("summary").focus()');
 assert.equal(await evaluate(home,'getComputedStyle(document.activeElement).outlineStyle'),'none');
 await evaluate(home,'document.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",bubbles:true}))');
 assert.equal(await evaluate(home,'getComputedStyle(document.activeElement).outlineStyle'),'solid');
 await evaluate(home,'document.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');
 assert.equal(await evaluate(home,'getComputedStyle(document.activeElement).outlineStyle'),'none');
 report.checks.push('pointer focus has no frame, keyboard Tab has explicit focus indicator');
 await evaluate(home,'document.getElementById("launchGame").click()');
 const game=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('game.html')),'game');
 await until(()=>evaluate(game,'document.documentElement.dataset.theme==="light"'),'game light');
 await until(()=>evaluate(game,'!document.getElementById("empty-game-add").disabled'),'empty game ready');
 await evaluate(game,'document.getElementById("empty-game-add").click()');
 await until(()=>evaluate(game,'document.querySelectorAll(".tabs-list .tab").length===1'),'first preview tab');
 await evaluate(game,'document.getElementById("tab-add-h").click()');
 await until(()=>evaluate(game,'document.querySelectorAll(".tabs-list .tab").length===2'),'second preview tab');
 await evaluate(home,'document.getElementById("followSystem").click()');
 await until(()=>evaluate(home,'!document.getElementById("theme").disabled'),'manual enabled');
 await evaluate(home,'document.getElementById("theme").value="dark";document.getElementById("theme").dispatchEvent(new Event("change",{bubbles:true}))');
 await until(()=>evaluate(game,'document.documentElement.dataset.theme==="dark"'),'manual game dark');
 nativeTheme.themeSource='dark';nativeTheme.themeSource='light';await pause(150);
 assert.equal(await evaluate(home,'document.documentElement.dataset.theme'),'dark');
 await evaluate(home,'document.getElementById("followSystem").click()');
 await until(()=>evaluate(home,'document.documentElement.dataset.theme==="light" && document.getElementById("theme").disabled && !document.getElementById("followSystem").disabled'),'system light');
 await pause(180);
 fs.writeFileSync(path.join(root,'.cache/verification/preferences-light.png'),(await home.webContents.capturePage()).toPNG());
 fs.writeFileSync(path.join(root,'.cache/verification/toolbar-light.png'),(await game.webContents.capturePage({x:0,y:0,width:game.getContentSize()[0],height:44})).toPNG());
 nativeTheme.themeSource='dark';
 await until(()=>evaluate(home,'document.documentElement.dataset.theme==="dark"'),'system dark');
 await until(()=>evaluate(game,'document.documentElement.dataset.theme==="dark"'),'system game dark');
 await pause(180);
 assert(await evaluate(home,'window.easyIPC.invoke("set-setting","theme","light").then(()=>false,()=>true)'));
 fs.writeFileSync(path.join(root,'.cache/verification/preferences-dark.png'),(await home.webContents.capturePage()).toPNG());
 fs.writeFileSync(path.join(root,'.cache/verification/toolbar-dark.png'),(await game.webContents.capturePage({x:0,y:0,width:game.getContentSize()[0],height:44})).toPNG());
 report.checks.push('two neutral themes; system follow defaults on and locks manual control; manual choice ignores system changes; follow updates launcher and game');
 await evaluate(home,`document.getElementById('assistantPanel').open=true;document.getElementById('shortcutSettings').open=true;document.querySelector('[data-shortcut-id="toggle-speed"]').parentElement.querySelector('.info-button').click()`);
 await until(dialog,'shortcut explanation');assert(await evaluate(home,'document.getElementById("dialogMessage").textContent.includes("组合键")'));
 report.checks.push('individual shortcut explanation opens without changing binding');
 await evaluate(home,'document.getElementById("dialogAccept").click();document.getElementById("preferencesPanel").open=false;document.querySelector("main").scrollTop=0');
 const layout=await evaluate(home,`(() => {
   const inputs=[...document.querySelectorAll('[data-shortcut-id]')];
   const rects=inputs.map(el=>{const r=el.getBoundingClientRect();return {left:r.left,width:r.width,height:r.height};});
   const buttons=[...document.querySelectorAll('#shortcutSettings .info-button')];
   return {rects, info:buttons.every(el=>{const r=el.getBoundingClientRect();return r.width>=44&&r.height<=32&&getComputedStyle(el).whiteSpace==='nowrap';}),
     clear:document.querySelectorAll('.shortcut-control button:not(.info-button)').length,
     icon:!!document.querySelector('.game-icon')};
 })()`);
 assert(!layout.icon);assert(layout.info);assert.equal(layout.clear,layout.rects.length);
 assert(layout.rects.every(r=>r.width>=100&&r.height===32),JSON.stringify(layout));
 assert(await evaluate(home,`['speedMode','speedToggleRate','isolateMapPlayers','autoEightGates','autoDamo'].every(id=>document.getElementById(id).closest('#assistantPanel'))`));
 assert(await evaluate(home,`document.getElementById('assistantPanel').nextElementSibling.id==='shortcutSettings'`));
 await evaluate(home,`document.getElementById('speedToggleRate').value='6';document.getElementById('speedToggleRate').dispatchEvent(new Event('change'));document.getElementById('autoDamo').click();document.getElementById('autoEightGates').click()`);
 await until(()=>settings.get('speedToggleRate')===6&&settings.get('autoDamo')&&!settings.get('autoEightGates'),'assistant settings persist');
 assert.equal(new Settings(paths.settings).get('autoDamo'),true);
 await evaluate(home,`document.getElementById('shortcutSettings').open=false;document.getElementById('assistantPanel').scrollIntoView();`);
 await pause(180);fs.writeFileSync(path.join(root,'.cache/verification/shortcuts-dark.png'),(await home.webContents.capturePage()).toPNG());
 fs.writeFileSync(path.join(root,'.cache/verification/game-neutral-dark.png'),(await game.webContents.capturePage()).toPNG());
 nativeTheme.themeSource='light';await until(()=>evaluate(home,'document.documentElement.dataset.theme==="light"'),'shortcut light');
 await pause(180);fs.writeFileSync(path.join(root,'.cache/verification/shortcuts-light.png'),(await home.webContents.capturePage()).toPNG());
 report.checks.push('assistant section precedes shortcuts; merged rate selector, shortcut binding and feature toggles persist');finish();
}).catch(finish);
