'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const compiler = process.env.EASYLAUNCHER_CC || 'D:/Dev/mingw64/bin/gcc.exe';
const outputArg = process.argv.indexOf('--output');
if (outputArg >= 0 && !process.argv[outputArg + 1]) throw new Error('--output requires a directory');
const output = outputArg >= 0 ? path.resolve(process.argv[outputArg + 1]) : path.join(root, 'resources/native');
fs.mkdirSync(output, { recursive: true });
const temp = path.join(root, '.cache/native-temp'); fs.mkdirSync(temp, { recursive: true });
const common = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-static-libgcc', '-s', '-DUNICODE', '-D_UNICODE'];
const build = args => execFileSync(compiler, [...common, ...args], { cwd: root, stdio: 'inherit', windowsHide: true, env: { ...process.env, TEMP: temp, TMP: temp } });
const framework = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
execFileSync(path.join(framework,'csc.exe'),['/nologo','/codepage:65001','/target:winexe','/out:'+path.join(output,'trial-updater.exe'),path.join(root,'native','TrialUpdater.cs')],{windowsHide:true,stdio:'inherit'});
execFileSync(path.join(framework, 'csc.exe'), ['/nologo','/codepage:65001','/platform:x64',
  ...['UIAutomationClient','UIAutomationTypes','WindowsBase'].map(name => '/r:' + path.join(framework,'WPF',name+'.dll')),
  '/r:System.Web.Extensions.dll','/out:' + path.join(output,'hyol-addon.exe'),path.join(root,'native','hyol-addon.cs')
], {cwd:root,stdio:'inherit',windowsHide:true});
if (process.argv.includes('--hyol-only')) process.exit(0);
if (!fs.existsSync(compiler)) throw new Error('Set EASYLAUNCHER_CC to a MinGW-w64 x64 gcc executable.');
const mh = 'native/vendor/minhook';
// The system MSVCRT is available on Windows 7 without the Universal CRT update.
const clockRuntime = '-mcrtdll=msvcrt-os';
if (!process.argv.includes('--control-only')) build([clockRuntime, '-shared', 'native/clock.c', `${mh}/src/hook.c`, `${mh}/src/buffer.c`, `${mh}/src/trampoline.c`, `${mh}/src/hde/hde64.c`,
  '-I' + mh + '/include', '-ladvapi32', '-o', path.join(output, 'easy-clock.dll')]);
build([clockRuntime, '-municode', 'native/control.c', '-lpsapi', '-o', path.join(output, 'easy-clockctl.exe')]);
// Use only Windows system DLLs so DPAPI can run without installing a C runtime on Windows 7.
build(['native/dpapi.c', '-nostdlib', '-Wl,-e,dpapiEntry', '-lcrypt32', '-lkernel32', '-o', path.join(output, 'easy-dpapi.exe')]);
build(['native/flash-shell.c', '-nostdlib', '-mwindows', '-Wl,-e,flashShellEntry', '-lkernel32', '-o', path.join(output, 'easy-flash-shell.exe')]);
build([clockRuntime, 'native/audio-volume.c', '-lole32', '-luuid', '-o', path.join(output, 'easy-audio-volume.exe')]);
fs.copyFileSync(path.join(root, mh, 'LICENSE.txt'), path.join(output, 'MinHook-LICENSE.txt'));
console.log('Built KeepTheFireLauncher native components (x64).');
