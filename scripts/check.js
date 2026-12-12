'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..');
function check(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) check(file);
    else if (file.endsWith('.js')) execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  }
}
for (const name of ['src', 'scripts', 'tests']) check(path.join(root, name));
execFileSync(process.execPath, ['--check', path.join(root, 'main.js')], { stdio: 'inherit' });
console.log('JavaScript syntax checks passed.');
