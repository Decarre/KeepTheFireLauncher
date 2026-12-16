'use strict';
// Pass the lib directory of the Flex 4.6 SDK. Flash.as supplies compile-time declarations only.
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');
const lib = path.resolve(process.argv[2]);
const abc = path.join(__dirname, 'EasyGvg.abc');
fs.rmSync(abc, {force:true});
execFileSync('java', ['-jar', path.join(lib,'asc.jar'), '-AS3', '-import',
  path.join(lib,'aot/lib/builtin.abc'), '-import', 'Flash.as', 'EasyGvg.as'], {cwd:__dirname,stdio:'inherit'});
fs.writeFileSync(path.join(__dirname,'../../src/main/gvg-bridge.json'),
  JSON.stringify(fs.readFileSync(abc).toString('base64'))+'\n');
fs.unlinkSync(abc);
