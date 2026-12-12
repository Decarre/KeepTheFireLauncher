'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { isHuntLifeResource, patchHuntLife } = require('../src/main/huntlife-swf');
const { VisibilityResource } = require('../src/main/visibility-resource');
const { isDamoResource, patchDamo } = require('../src/main/damo-swf');
const { defaults } = require('../src/main/settings');
const url = 'https://res.huoying.qq.com/NarutoBeta6.38Build302/flash/huntLife/HuntLifePlugin.swf';
const original = fs.readFileSync(path.join(__dirname, 'fixtures/huntlife-original.swf'));

test('eight gates patch requires the reviewed official body and exact resource scope', () => {
  assert(isHuntLifeResource(url));
  assert(isHuntLifeResource(url + '?v=1'));
  assert(!isHuntLifeResource(url.replace('res.huoying.qq.com', 'res.huoying.qq.com.example.org')));
  assert(!isHuntLifeResource(url.replace('/flash/huntLife/', '/flash/other/')));
  const copy = Buffer.from(original);
  const output = patchHuntLife(original);
  assert(output && output.length > original.length);
  assert(original.equals(copy));
  copy[copy.length - 1] ^= 1;
  assert.equal(patchHuntLife(copy), null);
});

test('existing Flash interception delivers eight gates while continuing unknown revisions', async () => {
  for (const known of [true, false]) {
    const contents = new EventEmitter(), calls = [];
    contents.isDestroyed = () => false;
    contents.debugger = new EventEmitter();
    contents.debugger.sendCommand = async (method, params) => {
      calls.push({ method, params });
      if (method === 'Fetch.getResponseBody') return { body: (known ? original : Buffer.from('unknown')).toString('base64'), base64Encoded: true };
    };
    const resource = new VisibilityResource(contents, () => {});
    await resource.ready;
    assert(calls[0].params.patterns.some(pattern => pattern.urlPattern.includes('HuntLifePlugin.swf')));
    await resource.respond({ requestId: 'huntlife', request: { url }, responseStatusCode: 200 });
    const fulfill = calls.find(call => call.method === 'Fetch.fulfillRequest');
    assert.equal(!!fulfill, known);
    if (known) assert(Buffer.from(fulfill.params.body, 'base64').equals(patchHuntLife(original)));
    else assert(calls.some(call => call.method === 'Fetch.continueRequest'));
    resource.stop();
  }
});

test('assistant switches gate both resources and reject unknown activity revisions', async () => {
  const activity = fs.readFileSync(path.join(__dirname, 'fixtures/damo-original.swf'));
  const activityUrl = 'https://res.huoying.qq.com/NarutoBeta11.37Build301/flash/operatingActivity/OperatingActivityPlugin.swf';
  assert(isDamoResource(activityUrl));
  assert(!isDamoResource(activityUrl.replace('res.huoying.qq.com', 'example.org')));
  assert(patchDamo(activity));
  assert.equal(patchDamo(Buffer.from('unknown revision')), null);
  for (const [resourceUrl, body, setting] of [[url, original, 'autoEightGates'], [activityUrl, activity, 'autoDamo']]) {
    let enabled = false;
    const calls = [], contents = new EventEmitter();
    contents.isDestroyed = () => false;
    contents.debugger = new EventEmitter();
    contents.debugger.sendCommand = async (method, params) => {
      calls.push(method);
      if (method === 'Fetch.getResponseBody') return { body: body.toString('base64'), base64Encoded: true };
    };
    const resource = new VisibilityResource(contents, () => {}, { enabled: key => enabled && key === setting });
    await resource.ready;
    await resource.respond({ requestId: 'disabled', request: { url: resourceUrl }, responseStatusCode: 200 });
    assert(!calls.includes('Fetch.getResponseBody'));
    enabled = true;
    await resource.respond({ requestId: 'enabled', request: { url: resourceUrl }, responseStatusCode: 200 });
    assert(calls.includes('Fetch.fulfillRequest'));
    resource.stop();
  }
});

test('merchant potion assistance leaves the original shop response alone by default', async () => {
  const shopUrl = 'https://res.huoying.qq.com/NarutoBeta11.26Build301/flash/rankingStore/RankingStorePlugin.swf';
  for (const enabled of [undefined, key => defaults[key], key => key === 'autoMerchantPotions']) {
    const contents = new EventEmitter();
    contents.isDestroyed = () => false;
    contents.debugger = new EventEmitter();
    const calls = [];
    contents.debugger.sendCommand = async method => {
      calls.push(method);
      if (method === 'Fetch.getResponseBody') return { body: 'unrecognized shop revision' };
    };
    const resource = new VisibilityResource(contents, () => {}, { enabled });
    await resource.ready;
    await resource.respond({ requestId: 'merchant', request: { url: shopUrl }, responseStatusCode: 200 });
    assert.deepEqual(calls, [
      'Fetch.enable',
      ...(enabled?.('autoMerchantPotions') ? ['Fetch.getResponseBody'] : []),
      'Fetch.continueRequest'
    ]);
    resource.stop();
  }
});
