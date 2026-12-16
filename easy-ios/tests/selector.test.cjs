'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../game/selector.js'), 'utf8');

function makeNode() {
  return {
    value: '', children: [], style: {}, handlers: {},
    setAttribute() {},
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    insertAdjacentElement(_position, element) { this.children.push(element); },
    addEventListener(event, handler) { this.handlers[event] = handler; },
  };
}

function openSelector() {
  const login = makeNode();
  const terms = { check1: { checked: true }, check2: { checked: false } };
  const calls = [];
  const window = {
    all_JSON_server: {
      31: { sServerName: '31区', sServerStatus: '1' },
      32: { sServerName: '32区', sServerStatus: '0' },
    },
    loginNew(zone) { calls.push(zone); },
  };
  const context = {
    location: new URL('https://huoying.qq.com/server/website/'),
    window,
    document: {
      readyState: 'complete',
      querySelector: () => login,
      createElement: makeNode,
      getElementById: id => terms[id] || login.children.find(node => node.id === id),
    },
  };
  vm.runInNewContext(source, context);
  vm.runInNewContext(source, context);
  assert.equal(login.children.length, 1);
  const picker = login.children[0];
  picker.open = true;
  picker.handlers.toggle();
  return { terms, calls, nodes: picker.children };
}

test('backup selection is rebuilt in each document, honours terms and uses the official selector', () => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { terms, calls, nodes: [, input, state, results] } = openSelector();
    assert.equal(results.children[0].disabled, true);
    input.value = '31';
    input.handlers.input();
    assert.equal(results.children.length, 1);
    results.children[0].handlers.click();
    assert.equal(calls.length, 0);
    assert.match(state.textContent, /协议/);
    terms.check2.checked = true;
    results.children[0].handlers.click();
    assert.deepEqual(calls, [31]);
  }
});
