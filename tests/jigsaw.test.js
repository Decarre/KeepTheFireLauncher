'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const { defaults } = require('../src/main/settings');
const { isJigsawResource, patchJigsaw } = require('../src/main/jigsaw-swf');
const { VisibilityResource } = require('../src/main/visibility-resource');

const game = 'https://res.huoying.qq.com/NarutoBeta6.38Build302/assets/miniGame/800034.swf';
const activity = 'https://res.huoying.qq.com/NarutoBeta11.38Build301/flash/operatingActivity/OperatingActivityPlugin.swf';

test('jigsaw applies only to the reviewed game resource and defaults to off', () => {
  assert.equal(defaults.autoNinjaJigsaw, false);
  assert(isJigsawResource(game + '?id=800034'));
  assert.equal(isJigsawResource(game.replace('800034', '800032')), false);
  assert.equal(isJigsawResource(game.replace('.qq.com', '.qq.com.example')), false);
  assert.equal(patchJigsaw(Buffer.from('unrecognized revision')), null);
});

for (const [fixture, suffix] of [['damo-original.swf', ''], ['activity-11.38-original.swf', '-11.38']]) {
  test('shared activity resource selects the enabled features for ' + fixture, async () => {
    const originalActivity = fs.readFileSync(path.join(__dirname, 'fixtures', fixture));
    for (const [jigsaw, damo, expected] of [
      [false, false, null],
      [false, true, 'damo'],
      [true, false, 'jigsaw-activity'],
      [true, true, 'jigsaw-damo-activity']
    ]) {
      const calls = [];
      const contents = new EventEmitter();
      contents.isDestroyed = () => false;
      contents.debugger = new EventEmitter();
      contents.debugger.sendCommand = async (method, args) => {
        calls.push([method, args]);
        if (method === 'Fetch.getResponseBody') return { body: originalActivity.toString('base64'), base64Encoded: true };
      };
      const resource = new VisibilityResource(contents, () => {}, {
        enabled: key => ({ autoDamo: damo, autoNinjaJigsaw: jigsaw })[key]
      });
      await resource.ready;
      await resource.respond({ requestId: 'activity', request: { url: activity }, responseStatusCode: 200 });
      if (expected) {
        const [, response] = calls.find(([method]) => method === 'Fetch.fulfillRequest');
        const expectedBytes = fs.readFileSync(path.join(__dirname, '../src/flash', expected + suffix + '.swf'));
        assert(Buffer.from(response.body, 'base64').equals(expectedBytes), expected);
      } else {
        await resource.respond({ requestId: 'game', request: { url: game }, responseStatusCode: 200 });
        assert.deepEqual(calls.map(([method]) => method), ['Fetch.enable', 'Fetch.continueRequest', 'Fetch.continueRequest']);
      }
      resource.stop();
    }
  });
}
