'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { EventEmitter } = require('node:events');
const { EffectAssist, identity, prime } = require('../src/main/effect-assist');
function target(name, priority, id = '11000001') {
  const key = 'assets/battle/effect/' + name + '.swf',
    release = 'NarutoBeta11.42Build301';
  return {
    key,
    url: 'https://res.huoying.qq.com/' + release + '/' + key,
    release,
    owners: [{ id }],
    priority,
  };
}
const a = target('follow', 1),
  b = target('cutin', 0, '11000002'),
  c = target('hit', 2);
const create = (read, dir) => new EffectAssist(dir || os.tmpdir(), { get: () => 0 }, () => {}, read);
test('prioritize cut-ins and recover after a network outage without a roster change', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  let online = false;
  const cache = new EffectAssist(
    os.tmpdir(),
    { get: (key) => (key === 'animationRetries' ? 1 : 0) },
    () => {},
    async (_, url) => {
      calls.push(url);
      if (url === b.url && !online) throw Error('offline');
    }
  );
  const jobs = [c, a, b, a, { ...a, url: c.url }, { ...a, url: a.url + '?token=1' }];
  await cache.update(1, {}, jobs);
  await cache.update(1, {}, jobs);
  assert.equal(cache.summary().failed, 1);
  online = true;
  t.mock.timers.tick(1999);
  assert.deepEqual(calls, [b.url, a.url, c.url]);
  t.mock.timers.tick(1);
  await Promise.resolve();
  assert.deepEqual(calls, [b.url, a.url, c.url, b.url]);
  assert.equal(cache.summary().failed, 0);
  assert.equal(cache.summary().ready, 3);
  assert.equal(identity(a.url.replace('qq.com', 'qq.com.invalid')), null);
});
test('formation changes cancel old pending and queued work', async () => {
  const calls = [];
  const cache = create((_, url, job) => {
    calls.push(url);
    if (url === b.url)
      return new Promise((_, reject) => {
        job.cancel = () => reject(Error('cancelled'));
      });
  });
  const first = cache.update(5, {}, [b, a]);
  await cache.update(5, {}, [c]);
  await first;
  assert.deepEqual(calls, [b.url, c.url]);
  assert.equal(cache.summary().ready, 1);
  cache.reset();
  assert.equal(cache.summary().count, 0);
});
test('only current formation links for the same release survive restart', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-effects-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  create(null, dir).remember([a, b, c]);
  const cache = create(null, dir),
    roster = new Map([['11000002', b.owners[0]]]);
  assert.deepEqual(cache.previous(a.release, roster), [b]);
  assert.deepEqual(cache.previous('new', roster), []);
});
test('reject partial downloads and HTML, allow split SWF headers', async () => {
  function stream(body, size) {
    const req = new EventEmitter(),
      res = new EventEmitter();
    req.abort = () => {};
    req.end = () => {
      req.emit('response', Object.assign(res, { statusCode: 200, headers: { 'content-length': size } }));
      res.emit('data', Buffer.from(body.slice(0, 1)));
      res.emit('data', Buffer.from(body.slice(1)));
      res.emit('end');
    };
    return prime(
      {},
      a.url,
      {},
      {
        request: (opts) => {
          assert.equal(opts.useSessionCookies, false);
          return req;
        },
      }
    );
  }
  await assert.rejects(stream('FWSabcde', 20), /incomplete/);
  await assert.rejects(stream('<html>xx', 8), /incomplete/);
  assert.equal(await stream('CWSabcde', 8), 8);
});

test('retry budget is bounded and pending retries stop on tab removal', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const cache = new EffectAssist(
    os.tmpdir(),
    { get: (key) => (key === 'animationRetries' ? 3 : 0) },
    () => {},
    async () => {
      calls++;
      throw Error('offline');
    }
  );
  await cache.update(1, {}, [a]);
  for (const ms of [2000, 10000, 30000, 60000]) {
    t.mock.timers.tick(ms);
    await Promise.resolve();
  }
  assert.equal(calls, 4);
  cache.flash(1, { pending: 1, ready: 0, retried: 0 });
  t.mock.timers.tick(2000);
  await Promise.resolve();
  assert.equal(calls, 5);
  cache.remove(1);
  t.mock.timers.tick(60000);
  assert.equal(calls, 5);
});
