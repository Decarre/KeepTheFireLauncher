'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createHash } = require('crypto');
const { decodeMovie } = require('./assist-levels-swf');
const { readActivityCode } = require('./activity-code-swf');
const { tag } = require('./visibility-swf');
const profiles = require('../flash/ninja-pins.json');
const helper = tag(82, Buffer.concat([Buffer.from('\x01\x00\x00\x00KeepTheFireLauncher.ninjaPins\0'),
  fs.readFileSync(path.join(__dirname, '../flash/ninja-pins.abc'))]));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const cache = new Map();

function patchNinjaPins(bytes) {
  const movie = decodeMovie(bytes);
  const identity = hash(movie);
  const profile = profiles[identity];
  if (!profile) return null;
  if (cache.has(identity)) return cache.get(identity);
  const parsed = readActivityCode(movie);
  const original = parsed?.code.find(entry => profile[hash(entry.data)]);
  if (!original) return null;
  const { patched, edits } = profile[hash(original.data)];
  const parts = [];
  let cursor = 0;
  for (const [offset, remove, insert] of edits) {
    parts.push(original.data.subarray(cursor, offset), Buffer.from(insert, 'base64'));
    cursor = offset + remove;
  }
  parts.push(original.data.subarray(cursor));
  const replacement = Buffer.concat(parts);
  if (hash(replacement) !== patched) throw new Error('忍者置顶补丁校验失败');
  const output = Buffer.concat([parsed.body.subarray(0, original.offset), helper, tag(82, replacement),
    parsed.body.subarray(original.end)]);
  const header = Buffer.from(movie.subarray(0, 8));
  header.write('CWS');
  header.writeUInt32LE(output.length + 8, 4);
  const result = Buffer.concat([header, zlib.deflateSync(output)]);
  cache.set(identity, result);
  return result;
}

module.exports = { patchNinjaPins };
