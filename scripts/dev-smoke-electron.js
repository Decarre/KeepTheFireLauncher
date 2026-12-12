'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.resolve(__dirname, '..');
const expected = path.join(root, '.dev-session/data');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
require('../src/main/usage-notice').showNotice = async () => ({ remember: false });
require('../main');
const timeout = setTimeout(() => { console.error('开发模式启动超时'); app.exit(1); }, 15000);
app.whenReady().then(async () => {
  let launcher;
  for (let i = 0; i < 100; i++) {
    launcher = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('launcher.html'));
    if (launcher && await launcher.webContents.executeJavaScript('!!window.easyIPC')) break;
    await pause(100);
  }
  assert(launcher);
  const state = await launcher.webContents.executeJavaScript('window.easyIPC.invoke("launcher-state")');
  assert.equal(state.development, true); assert.equal(state.dataPath, expected);
  assert.equal(app.getPath('userData'), path.join(expected, 'profile'));
  assert.equal(state.settings.flashQuality, 'low');
  assert.equal(await launcher.webContents.executeJavaScript('document.getElementById("isolateMapPlayers").disabled'), false);
  const directory = path.join(root, '.cache/verification'); fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'development-session.json'), JSON.stringify({ passed: true, dataPath: state.dataPath, development: true, flashQuality: state.settings.flashQuality, visibilitySettingEnabled: true }, null, 2));
  console.log('开发模式启动通过：隔离测试目录、默认低画质，Flash 显示桥设置可用。');
  clearTimeout(timeout); app.quit();
}).catch(error => { console.error(error); clearTimeout(timeout); process.exitCode = 1; app.quit(); });
