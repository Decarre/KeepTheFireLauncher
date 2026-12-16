'use strict';
const fs = require('node:fs');
const path = require('node:path');
const renderer = path.resolve(__dirname, '../src/renderer');
const output = process.argv[2];
const read = name => fs.readFileSync(path.join(renderer,name),'utf8');
const css = read('game.css');
const start = css.indexOf('.daily-overlay {');
const end = css.indexOf('.easy-shop-card {',start);
if (start < 0 || end < start) throw Error('Desktop daily styles changed');
fs.writeFileSync(path.join(output,'desktop.css'),css.slice(start,end));
fs.copyFileSync(path.join(renderer,'app-icon.svg'),path.join(output,'app-icon.svg'));
const game = read('game.html');
let page = fs.readFileSync(path.join(__dirname,'web/index.html'),'utf8');
for (const [name,mobile] of Object.entries({'map-players':'players',daily:'gameDaily',mute:'mute',refresh:'refreshGame',accounts:'manageRoles'})) {
  const line = game.split('\n').find(line=>line.includes('id="btn-'+name+'"'));
  const svg = line?.match(/<svg .*?<\/svg>/)?.[0];
  if (!svg) throw Error('Missing desktop icon: '+name);
  page = page.replace(new RegExp('<button [^>]*id="'+mobile+'"[^>]*>'), match=>match+svg);
}
fs.writeFileSync(path.join(output,'index.html'),page);
