'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const {releaseVersion,newerVersion}=require('../src/main/update-check');
test('release notifications use stable KeepTheFireLauncher tags only',()=>{
 const check=body=>newerVersion(releaseVersion(body),'1.7.0');
 assert.equal(check('{"tag_name":"v1.7.1"}'),'1.7.1');
 for(const body of ['2.0.2','{}','{"tag_name":"v1.7.0"}','{"tag_name":"v1.8.0","draft":true}','{"tag_name":"v1.8.0","prerelease":true}','{"tag_name":"ios-v2.2.1"}'])assert.equal(check(body),null);
 assert.match(read('src/main/update-check.js'),/repos\/Decarre\/KeepTheFireLauncher\/releases\/latest/);
});
test('release identity matches across desktop and mobile launch surfaces',()=>{
 const product=require('../package.json').build.productName;
 assert.equal(product,'KeepTheFireLauncher');
 assert.equal(read('resources/icons/'+product+'.svg'),read('src/renderer/app-icon.svg'));
 assert.ok(read('easy-ios/game/application.xml').includes('<filename>'+product+'</filename>'));
 assert.ok(read('build/installer.nsi').includes(product+'-app.ico'));
 assert.match(read('src/renderer/launcher.html'),/github.com\/Decarre\/KeepTheFireLauncher/);
 assert.doesNotMatch(read('src/renderer/launcher.js'),/open-qq-group|joinQQGroup/);
});
