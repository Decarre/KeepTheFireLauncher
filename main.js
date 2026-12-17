'use strict';
const path = require('path');
const { app, dialog, BrowserWindow, ipcMain, nativeTheme } = require('electron');
const { initializePaths } = require('./src/main/paths');
const { APP_USER_MODEL_ID, readSystemDark } = require('./src/main/system-icons');

try {
  if(!app.isPackaged && process.env.EASYLAUNCHER_DEV_SESSION==='1'){
    app.commandLine.appendSwitch('remote-debugging-address','127.0.0.1');
    app.commandLine.appendSwitch('remote-debugging-port','0');
  }
  const base = app.isPackaged ? path.dirname(process.execPath)
    : process.env.EASYLAUNCHER_DEV_SESSION === '1' ? path.join(__dirname, '.dev-session') : __dirname;
  const paths = initializePaths(app, base);
  if (!app.requestSingleInstanceLock()) app.quit();
  else {
    app.setAppUserModelId(APP_USER_MODEL_ID);
    const { Settings } = require('./src/main/settings');
    const { configureRuntime } = require('./src/main/game-runtime');
    const usageNotice = require('./src/main/usage-notice');
    const resource = (...parts) => path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, 'resources'), ...parts);
    const backups=new (require('./src/main/local-backups').LocalBackups)(paths.root,
      (data,decrypt)=>require('./src/main/vault').protectWindows(data,decrypt,resource('native','easy-dpapi.exe')));
    backups.startup(require('./package.json').version);
    const settings = new Settings(paths.settings);
    const easyplusplus = require('./src/main/easyplusplus-launch');
    if (easyplusplus.request(process.argv)) easyplusplus.configure(settings);
    configureRuntime(app, settings, resource);
    // The notice is the only window until the user accepts.
    const keepAlive = () => {};
    app.on('window-all-closed', keepAlive);
    app.whenReady().then(async () => {
      const dark = settings.get('followSystem') ? nativeTheme.shouldUseDarkColors : settings.get('theme') === 'dark';
      const accepted = await usageNotice.confirmUsage(settings, async () => {
        const systemDark = await readSystemDark(nativeTheme);
        return usageNotice.showNotice({
          app, BrowserWindow, ipcMain, icon: resource('icons', systemDark ? 'KeepTheFireLauncher-dark.png' : 'KeepTheFireLauncher.png'), dark
        });
      });
      app.removeListener('window-all-closed', keepAlive);
      if (!accepted) {
        app.quit();
        return;
      }
      require('./src/main/application').start({ app, paths, settings, resource, backups });
    }).catch(error => {
      dialog.showErrorBox(app.getName() + ' 无法启动', error.message);
      app.exit(1);
    });
  }
} catch (error) {
  dialog.showErrorBox('KeepTheFireLauncher 无法启动', error.message + '\n\n所有数据必须写入程序同级的 data 文件夹。请把完整程序放在可写目录，例如 D:\\Apps\\KeepTheFireLauncher，然后重试。不会改用用户目录保存。');
  app.exit(1);
}
