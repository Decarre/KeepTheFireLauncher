'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const exported = require('../scripts/export-core');
const shared = exported.bundle();
const lock = require('./manifest.json');
require('node:assert/strict').deepEqual(JSON.parse(JSON.stringify(exported.manifest(shared))),lock,
  'Shared rules changed. Review ios-review.md and refresh the approved manifest.');
const web = process.argv[3] === '--web';
if (web && path.basename(process.argv[2]) !== 'core.generated.js') throw Error('Unexpected WebKit output');
if (web) {
  const dir = path.dirname(process.argv[2]);
  fs.writeFileSync(path.join(dir,'core.js'),shared);
  fs.copyFileSync(path.join(__dirname,'manifest.json'),path.join(dir,'manifest.json'));
}
const modules = [
  'main/task-result',
  'main/accounts', 'main/credentials', 'main/daily-plans', 'main/daily-queue',
  'main/sealed-ninja', 'main/befall', 'main/survival', 'main/trusteeship', 'main/arena', 'main/ninja-quiz', 'main/escort', 'main/wanted',
  'main/weekend-pursuit', 'main/team-dungeon', 'main/ranked-battle',
];
const factories = modules.map(id => {
  const source = fs.readFileSync(path.join(root, 'src', id + '.js'), 'utf8');
  return JSON.stringify(id) + ': function (module, exports, require) {\n' + source + '\n}';
});

const adapter = fs.readFileSync(path.join(__dirname, 'services.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, 'transfer.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8');
const bundle = (web ? '' : shared + '\n') + '(function (factories) {\n' + adapter + '\n})({\n' + factories.join(',\n') + '\n});\n';
if (!web && process.argv.length !== 3) throw new Error('Usage: node easy-ios/build-core.cjs <output.js>');
const panel = fs.readFileSync(path.join(__dirname,'mobile-panel.js'), 'utf8');
fs.writeFileSync(process.argv[2], bundle + '\nglobalThis.installEasyDailyPanel = function (catalog) {\n' +
  'window.EasyDailyTasks = catalog;\n' + panel + '\n};\n');

fs.appendFileSync(process.argv[2], fs.readFileSync(path.join(__dirname,'preferences.js'),'utf8')+'\n');
fs.appendFileSync(process.argv[2], '\nglobalThis.easyShopCatalog = ' +
  JSON.stringify(require('../src/shared/shop-items')) + ';\n');
fs.appendFileSync(process.argv[2], fs.readFileSync(path.join(__dirname,'shopping.js'),'utf8')+'\n');
// Bundle only browser-safe scheduling code. All game calls go through the current AIR session.
const timed = ['fairy-activity','gvg','boss-entry','beast-schedule','activity-battle','timed-activities','mobile'];
const parts = timed.map(id=> JSON.stringify(id)+':function(module,require){\n'+
  fs.readFileSync(path.join(__dirname,'timed',id+'.js'),'utf8')+'\n}');
fs.appendFileSync(process.argv[2], `
(function(modules) {
  function load(id) {
    if (id==='../../src/shared/core') return globalThis.KeepTheFireCore;
    if (id==='crypto') return {randomBytes(n){
      const bytes=globalThis.crypto.getRandomValues(new Uint8Array(n));
      return {toString:()=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')};
    }};
    const mod={exports:{}};
    modules[id](mod,load);
    return mod.exports;
  }
  globalThis.createActivities=load('mobile').createActivities;
})({${parts.join(',')}});\n`);
