'use strict';
const fs = require('node:fs');
const path = require('node:path');
const names = ['Arena','DoubleArena','Wanted','Survival','NinjaQuiz','RankedBattle','SealedNinja','TeamDungeon','Befall','Escort'];
// Each game session owns its own runner instances and resolves its own game classes.
function adapt(name, source) {
  const marker = new RegExp('public class Easy' + name + '\\s*\\{');
  if (!marker.test(source) || !source.includes('public static function run(')) throw Error('Review ' + name);
  return source.replace('import flash.utils.getDefinitionByName;', '')
    .replace(marker, 'public class Easy' + name + ' {\n private var resolve:Function;\n public function Easy' + name + '(lookup:Function) { resolve = lookup; }')
    .replace(/\bgetDefinitionByName\(/g, 'resolve(')
    .replace(/static (var|function|const) /g, '$1 ')
    .replace(/catch\(e:Error\)\{return null;\}\}/g, 'catch(e:Error){}return null;}')
    .replaceAll('cls("JSON")', 'JSON')
    // Older mxmlc requires a fallthrough after try/catch even when both branches return.
    .replace(/(public function run\([\s\S]*?)(\}\s*\}\s*\}\s*)$/, '$1\n throw new Error("No task result");\n$2');
}
if (require.main === module) for (const name of names) {
  const file = 'Easy' + name + '.as';
  fs.writeFileSync(path.join(process.argv[2], file), adapt(name, fs.readFileSync(path.join(__dirname, '../src/flash', file), 'utf8')));
}
// Shop has its own session and cancellation lifecycle, outside the daily queue.
if (require.main === module) {
  const source = fs.readFileSync(path.join(__dirname,'../src/flash/EasyShop.as'),'utf8');
  const shop = adapt('Shop',source)
    .replace('import flash.external.ExternalInterface;', '')
    .replace(/private function shopChanged[\s\S]*?private function locate/, 'private function locate')
    .replace(/ *if\(action=="watch".*\n/,'')
    .replace('return resolve(name) as Class;', 'return name=="JSON" ? JSON : resolve(name) as Class;');
  if (/ExternalInterface|watchShop|static var/.test(shop)) throw Error('Review Shop adapter');
  fs.writeFileSync(path.join(process.argv[2],'EasyShop.as'),shop);
}
module.exports = {names,adapt};
