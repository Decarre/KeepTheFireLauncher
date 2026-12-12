'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert'),crypto=require('crypto'),{execFileSync}=require('child_process');
const asar = require('asar');
const project = require('../package.json');
const { version } = project;
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.env.EASYLAUNCHER_AUDIT_OUTPUT || path.join(root, 'dist'));
const nativeReference = path.resolve(process.env.EASYLAUNCHER_AUDIT_NATIVE || path.join(root, '.cache/native-release', version));
const zip = path.join(output, project.build.productName + '-' + version + '-x64.zip');
const unpacked = path.join(output, 'win-unpacked');
const seven=require('7zip-bin').path7za;
const listing=execFileSync(seven,['l','-slt',zip],{encoding:'utf8',windowsHide:true});
const entries=listing.split('----------').slice(1).join('----------').split(/\r?\n/).filter(line=>line.startsWith('Path = ')).map(line=>line.slice(7).replace(/\\/g,'/'));
const forbidden=/(^|\/)(data|\.dev-session|\.cache|\.git|scripts|tests|node_modules)(\/|$)|(^|\/)(accounts\.enc|settings\.json|Cookies|Cookies-journal|Local State)$/i;
assert(entries.length>50);assert(entries.every(name=>!forbidden.test(name)&&!name.includes('../')&&!/^([a-z]:|\/)/i.test(name)));
const archive=path.join(unpacked,'resources/app.asar'),files=asar.listPackage(archive).map(name=>name.replace(/\\/g,'/').replace(/^\//,''));
const dependencies = Object.entries(require('../package-lock.json').packages)
  .filter(([name, item]) => name.startsWith('node_modules/') && !item.dev)
  .sort(([first], [second]) => second.length - first.length);
const dependencyRoots = dependencies.map(([name]) => name);
for (const name of files) {
  if (name !== 'node_modules' && !name.startsWith('node_modules/')) {
    assert(!forbidden.test(name), 'Unexpected file in app.asar: ' + name);
    continue;
  }
  const dependency = dependencyRoots.find(root => name === root || name.startsWith(root + '/'));
  const parent = dependencyRoots.some(root => root.startsWith(name + '/'));
  assert(parent || (dependency && !forbidden.test(name.slice(dependency.length + 1))), 'Unexpected dependency file in app.asar: ' + name);
}
for (const [name, metadata] of dependencies) {
  const manifest = JSON.parse(asar.extractFile(archive, path.join(name, 'package.json')));
  assert.equal(manifest.version, metadata.version, name + ' differs from the lockfile');
}
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(item=>item.isDirectory()?walk(path.join(dir,item.name)):[path.join(dir,item.name)]);}
const own = [path.join(root, 'main.js'), path.join(root, 'THIRD-PARTY-NOTICES.md'), ...walk(path.join(root, 'src'))];
for(const source of own){const relative=path.relative(root,source);assert(asar.extractFile(archive,relative).equals(fs.readFileSync(source)),relative+' differs from source');}
assert.equal(JSON.parse(asar.extractFile(archive,'package.json')).version,version);
const nativeNames = project.build.extraResources.find(resource => resource.to === 'native').filter;
assert.deepEqual(fs.readdirSync(path.join(unpacked,'resources/native')).sort(),nativeNames.slice().sort());
for(const name of nativeNames)assert(fs.readFileSync(path.join(unpacked,'resources/native',name)).equals(fs.readFileSync(path.join(nativeReference, name))),name+' differs from release build');
assert(!entries.some(name=>/(^|\/)(speedhook\.dll|speedctl\.exe|speedhack\.dll|injector\.exe)$/i.test(name)),'Legacy or reference accelerator is bundled');
const manifest=JSON.parse(fs.readFileSync(path.join(unpacked,'resources/videos/manifest.json')));
assert.deepEqual(fs.readdirSync(path.join(unpacked,'resources/videos')),['manifest.json']);
assert.deepEqual(entries.filter(name=>/(^|\/)resources\/videos\//.test(name)).map(name=>path.basename(name)),['manifest.json']);
assert(manifest.length>0);
execFileSync(seven,['t','-bb0',zip],{stdio:'ignore',windowsHide:true});
const portable=process.argv[2] ? path.resolve(process.argv[2]) : path.join(root,'.cache/release-verification',version,'portable',project.build.productName);
assert(!fs.existsSync(portable),'Use a fresh extraction target for clean-release verification');fs.mkdirSync(portable,{recursive:true});
execFileSync(seven,['x','-y','-bb0','-o'+portable,zip],{stdio:'ignore',windowsHide:true});
assert(fs.readFileSync(path.join(portable,'resources/app.asar')).equals(fs.readFileSync(archive)));
assert(!fs.existsSync(path.join(portable,'data')));
const report={version,passed:true,zipEntries:entries.length,sourceFilesIdentical:own.length,nativeComponentsVerified:nativeNames,dependenciesVerified:dependencyRoots,videoManifestEntries:manifest.length,bundledVideoFiles:0,noUserData:true,portableDirectory:portable};
fs.mkdirSync(path.join(root,'.cache/verification'),{recursive:true});fs.writeFileSync(path.join(root,'.cache/verification/release-audit.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
