'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const keys = require('../src/renderer/shortcut-keys');
const fs = require('fs'), path = require('path');
const { Settings, defaults } = require('../src/main/settings');
const input = (key, mods = {}) => ({ type: 'keyDown', key, ...mods });
test('defaults retain all existing actions and exact modifier combinations', () => {
  assert.deepEqual(keys.validate({}), keys.defaults);
  for (const [event, action] of [[input('t',{control:true}),'new-tab'],[input('Tab',{control:true,shift:true}),'prev-tab'],[input('3',{alt:true}),'switch-tab:3'],[input('F11'),'fullscreen'],[input('Escape'),'escape'],[input('w',{control:true,alt:true}),'close-window']]) assert.equal(keys.match(event,keys.defaults),action);
  assert.equal(keys.match(input('t',{control:true,shift:true}),keys.defaults),'');
  assert.equal(keys.match(input('t',{control:true,isAutoRepeat:true}),keys.defaults),'');
  assert.equal(keys.match({type:'keyUp',key:'F11'},keys.defaults),'');
});
test('normalization rejects conflicts, Windows reserved chords and typing keys', () => {
  assert.equal(keys.normalize('alt+control+shift+y'),'Ctrl+Alt+Shift+Y');
  assert.throws(()=>keys.validate({...keys.defaults,'new-tab':'Ctrl+W'}),/重复/);
  for(const key of ['A','Shift+A','Alt+F4','Ctrl+Alt+Delete','Win+L','Ctrl+Ctrl+Y','Ctrl+NotAKey']) assert.throws(()=>keys.normalize(key));
  assert.throws(()=>keys.validate({otherAction:'Ctrl+Y'}));
});
test('remapped/disabled actions stop matching old keys and leave unrelated actions intact', () => {
  const map=keys.validate({...keys.defaults,'new-tab':'Ctrl+Y',escape:'Alt+Q',mute:''});
  assert.equal(keys.match(input('t',{control:true}),map),'');assert.equal(keys.match(input('y',{control:true}),map),'new-tab');
  assert.equal(keys.match(input('m',{alt:true}),map),'');assert.equal(keys.match(input('q',{alt:true}),map),'escape');
  assert.equal(keys.match(input('Escape'),map),'');
});
test('speed toggle defaults to Space and existing Space customizations are preserved', () => {
  assert.equal(keys.match(input(' '),keys.defaults),'toggle-speed');
  const map=keys.validate({...keys.defaults,'toggle-speed':'Space'});
  assert.equal(keys.match(input(' '),map),'toggle-speed');
  const previous={...keys.defaults,'new-tab':'Space'};delete previous['toggle-speed'];
  const upgraded=keys.validate(previous);assert.equal(upgraded['new-tab'],'Space');assert.equal(upgraded['toggle-speed'],'');
});
test('new speed defaults are 10/Space; old defaults upgrade once and custom settings survive', t => {
  assert.equal(defaults.speedToggleRate,10);assert.equal(keys.definitions[0].id,'toggle-speed');
  const root=path.resolve(__dirname,'../.cache/shortcut-settings-tests');fs.mkdirSync(root,{recursive:true});
  const file=path.join(root,'settings-'+process.pid+'.json');t.after(()=>{if(fs.existsSync(file))fs.unlinkSync(file);});
  fs.writeFileSync(file,JSON.stringify({speedToggleRate:2,shortcuts:{...keys.defaults,'toggle-speed':'Alt+V'}}));
  let settings=new Settings(file);assert.equal(settings.get('speedToggleRate'),10);assert.equal(settings.get('shortcuts')['toggle-speed'],'Space');
  settings.set('speedToggleRate',2);settings=new Settings(file);assert.equal(settings.get('speedToggleRate'),2);
  fs.writeFileSync(file,JSON.stringify({speedToggleRate:6,shortcuts:{...keys.defaults,'toggle-speed':'Ctrl+Alt+V'}}));
  settings=new Settings(file);assert.equal(settings.get('speedToggleRate'),6);assert.equal(settings.get('shortcuts')['toggle-speed'],'Ctrl+Alt+V');
});
