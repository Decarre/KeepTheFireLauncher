'use strict';
const fs = require('fs');
const path = require('path');

// Capture Windows profile paths before Electron redirects them for the game.
// Never change the launcher process environment back while a game is running.
const userFolders = Object.freeze({ APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA });
function helperEnvironment() {
  const env = { ...process.env };
  for (const [key, value] of Object.entries(userFolders)) {
    if (value) env[key] = value;
    else delete env[key];
  }
  return env;
}

function resolvePaths(base) {
  const root = path.join(path.resolve(base), 'data');
  return Object.freeze({ root, profile: path.join(root, 'profile'), cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'), temp: path.join(root, 'temp'), crashes: path.join(root, 'crashes'),
    runtime: path.join(root, 'runtime'), roaming: path.join(root, 'runtime', 'roaming'), local: path.join(root, 'runtime', 'local'),
    media: path.join(root, 'media', 'ultimate'), settings: path.join(root, 'settings.json'), accounts: path.join(root, 'accounts.enc') });
}

// Must run before single-instance locking, sessions or BrowserWindows are created.
function initializePaths(app, base) {
  const paths = resolvePaths(base);
  for (const key of ['root', 'profile', 'cache', 'logs', 'temp', 'crashes', 'runtime', 'roaming', 'local']) fs.mkdirSync(paths[key], { recursive: true });
  const probe = path.join(paths.root, '.write-' + process.pid);
  fs.writeFileSync(probe, 'KeepTheFireLauncher', { flag: 'wx' });
  fs.unlinkSync(probe);
  process.env.TEMP = paths.temp;
  process.env.TMP = paths.temp;
  process.env.APPDATA = paths.roaming;
  process.env.LOCALAPPDATA = paths.local;
  app.setName('KeepTheFireLauncher');
  app.setPath('appData', paths.runtime);
  app.setPath('userData', paths.profile);
  app.setPath('cache', paths.cache);
  app.setPath('temp', paths.temp);
  app.setPath('logs', paths.logs);
  app.setPath('crashDumps', paths.crashes);
  app.commandLine.appendSwitch('disk-cache-dir', paths.cache);
  app.commandLine.appendSwitch('log-file', path.join(paths.logs, 'chromium.log'));
  // Chromium subprocesses also inherit the private temporary directory.
  return paths;
}
module.exports = { resolvePaths, initializePaths, helperEnvironment };
