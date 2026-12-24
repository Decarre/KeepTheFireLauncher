'use strict';
const fs = require('fs');
const path = require('path');
const { tag, injectBridge } = require('../src/main/visibility-swf');
function makeVisibilityMovie() {
  const abc = fs.readFileSync(path.join(__dirname, '../tests/fixtures/visibility/game-fixture.abc'));
  const attrs = Buffer.alloc(4); attrs.writeUInt32LE(8);
  const sprite = Buffer.concat([Buffer.from([1, 0, 2, 0]), tag(43, Buffer.from('show\0')), tag(1, Buffer.alloc(0)), tag(43, Buffer.from('hide\0')), tag(1, Buffer.alloc(0)), tag(0, Buffer.alloc(0))]);
  const symbol = Buffer.concat([Buffer.from([2, 0, 1, 0]), Buffer.from('fixture.VisibilityEye\0\0\0fixture.FrameDocument\0')]);
  // Small AS3 timeline. All model/command classes are independent fixtures, not game code.
  const body = Buffer.concat([Buffer.from([0x08, 0, 0, 24, 1, 0]), tag(69, attrs), tag(39, sprite), tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('fixture\0'), abc])), tag(76, symbol), tag(1, Buffer.alloc(0)), tag(0, Buffer.alloc(0))]);
  const header = Buffer.from([70, 87, 83, 17, 0, 0, 0, 0]); header.writeUInt32LE(body.length + 8, 4);
  return Buffer.concat([header, body]);
}
module.exports = { makeVisibilityMovie, patchedVisibilityMovie: () => injectBridge(makeVisibilityMovie()) };
