'use strict';
module.exports = [{
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: 'commonjs',
    globals: Object.fromEntries('require module exports __dirname Buffer process console setTimeout clearTimeout setInterval clearInterval URL window document api cacheSizeLabel'.split(' ').map(name=>[name,'readonly'])),
  },
  rules: {
    'no-undef': 'error',
    'no-unused-vars': ['error',{args:'after-used',argsIgnorePattern:'^_',caughtErrors:'none'}],
    'no-dupe-keys': 'error',
    'no-duplicate-case': 'error',
    'no-unreachable':'error',
    'no-unsafe-finally':'error',
    'no-async-promise-executor':'error',
    'no-fallthrough':'error',
    'no-constant-binary-expression':'error',
    'eqeqeq':['error','always',{null:'ignore'}],
  },
}];
