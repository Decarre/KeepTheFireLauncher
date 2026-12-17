'use strict';
// Rasterize our vector artwork with Chromium; no external image generator or network needed.
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs'), path = require('path');
const { initializePaths } = require('../src/main/paths');
const root = path.resolve(__dirname, '..'), dir = path.join(root, 'resources/icons');
initializePaths(app, path.join(root, '.cache/icon-build'));
app.whenReady().then(async () => {
  const application = process.argv.includes('--application');
  const dark = !application && process.argv.includes('--dark');
  const suffix = application ? '-app' : dark ? '-dark' : '';
  const svg = fs.readFileSync(path.join(dir, 'KeepTheFireLauncher.svg'), 'utf8');
  const win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL('data:text/html,<canvas id="icon" width="512" height="512"></canvas>');
  const png = await win.webContents.executeJavaScript(`new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{const c=document.getElementById('icon');c.getContext('2d').drawImage(img,0,0,512,512);resolve(c.toDataURL('image/png'));};img.onerror=reject;img.src=${JSON.stringify('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'))};})`);
  const icon = nativeImage.createFromDataURL(png);
  if (!application) {
    fs.writeFileSync(path.join(dir, 'KeepTheFireLauncher'+suffix+'.png'), icon.toPNG());
    fs.writeFileSync(path.join(dir, 'Tray'+suffix+'.png'), icon.resize({ width: 32, height: 32, quality: 'best' }).toPNG());
  }
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = sizes.map(size => icon.resize({ width: size, height: size, quality: 'best' }).toPNG());
  const header = Buffer.alloc(6 + images.length * 16); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((image, i) => { const at = 6 + i * 16; header[at] = sizes[i] % 256; header[at + 1] = sizes[i] % 256; header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6); header.writeUInt32LE(image.length, at + 8); header.writeUInt32LE(offset, at + 12); offset += image.length; });
  fs.writeFileSync(path.join(dir, 'KeepTheFireLauncher'+suffix+'.ico'), Buffer.concat([header, ...images]));
  if (!application && !dark) fs.copyFileSync(path.join(dir, 'KeepTheFireLauncher.svg'), path.join(root, 'src/renderer/app-icon.svg'));
  console.log('Fire C icons built', suffix);
  win.destroy(); app.quit();
}).catch(error => { console.error(error); app.exit(1); });
