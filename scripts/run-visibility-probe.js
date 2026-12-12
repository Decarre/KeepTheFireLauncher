'use strict';
const path = require('path');
const { spawn } = require('child_process');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const script = process.argv.includes('--battle-replay') ? 'battle-replay-probe-electron.js' : process.argv.includes('--wanted') ? 'wanted-probe-electron.js' : process.argv.includes('--befall') ? 'befall-probe-electron.js' : process.argv.includes('--ranked-battle') ? 'ranked-battle-probe-electron.js' : process.argv.includes('--survival') ? 'survival-probe-electron.js' : process.argv.includes('--ninja-quiz') ? 'ninja-quiz-probe-electron.js' : process.argv.includes('--team-dungeon') ? 'team-dungeon-probe-electron.js' : process.argv.includes('--daily-panel') ? 'daily-panel-probe-electron.js' : process.argv.includes('--sealed-ninja') ? 'sealed-ninja-probe-electron.js' : process.argv.includes('--assist-levels') ? 'assist-level-probe-electron.js' : process.argv.includes('--fashion-filters') ? 'fashion-filter-probe-electron.js' : process.argv.includes('--fragment-details') ? 'fragment-probe-electron.js' : process.argv.includes('--fairy') ? 'fairy-probe-electron.js' : process.argv.includes('--account-login') ? 'account-login-probe-electron.js' : process.argv.includes('--render') ? 'render-probe-electron.js' : process.argv.includes('--speed-mode') ? 'speed-mode-probe-electron.js' : process.argv.includes('--boss') ? 'boss-probe-electron.js' : process.argv.includes('--viewport') ? 'viewport-probe-electron.js' : process.argv.includes('--tray') ? 'tray-probe-electron.js' : process.argv.includes('--preferences') ? 'preferences-probe-electron.js' : process.argv.includes('--speed-toggle') ? 'speed-toggle-probe-electron.js' : process.argv.includes('--shortcuts') ? 'shortcuts-probe-electron.js' : process.argv.includes('--appearance') ? 'appearance-probe-electron.js' : process.argv.includes('--accounts') ? 'accounts-probe-electron.js' : process.argv.includes('--tabs') ? 'tabs-probe-electron.js' : process.argv.includes('--video') ? 'video-probe-electron.js' : process.argv.includes('--lifecycle') ? 'visibility-lifecycle-electron.js' : 'visibility-probe-electron.js';
const child = spawn(require('electron'), [path.join(__dirname, script), ...process.argv.slice(2)], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let result = null, output = '', shutdown;
function terminate() {
  // Legacy PPAPI can block Electron shutdown after the report is complete. Target only our child tree.
  if (process.platform === 'win32') spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else child.kill('SIGKILL');
}
const deadline = setTimeout(() => { console.error('Visibility test process timeout'); result = 1; terminate(); }, process.argv.includes('--battle-replay') ? 150000 : 60000);
child.stdout.on('data', data => {
  process.stdout.write(data); output = (output + data.toString()).slice(-3000);
  if (result === null && /EASY_VISIBILITY_RESULT:(PASS|FAIL)/.test(output)) {
    result = output.includes('EASY_VISIBILITY_RESULT:PASS') ? 0 : 1;
    shutdown = setTimeout(terminate, 3000);
  }
});
child.stderr.on('data', data => process.stderr.write(data));
child.on('error', error => { console.error(error); process.exitCode = 1; });
child.on('close', code => { clearTimeout(deadline); clearTimeout(shutdown); process.exitCode = result === null ? (code === null ? 1 : code) : result; });
