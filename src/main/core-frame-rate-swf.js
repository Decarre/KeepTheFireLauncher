'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createHash } = require('crypto');
const { decodeMovie } = require('./assist-levels-swf');
const { tag } = require('./visibility-swf');
const patches = require('../flash/frame-rate-patches.json');

const corePattern = '*://res.huoying.qq.com/*/flash/core/naruto.core.swf*';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const helpers = {
  scheduler: ['EasyLauncher.frameRate', 'frame-rate.abc'],
  battleMotion: ['EasyLauncher.battleMotion', 'battle-motion.abc'],
};
let lastResponse;

function isCoreFrameRateResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/flash\/core\/naruto\.core\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}

const {readSwfBody}=require('./swf-body');
function patchCoreFrameRate(bytes) {
  const identity = hash(bytes);
  if (lastResponse?.identity === identity) return lastResponse.movie;
  const movie = decodeMovie(bytes);
  const body = readSwfBody(movie);
  if (!body) return null;
  const changes = [];
  const applied = new Set();
  let cursor = Math.ceil((5 + (body[0] >> 3) * 4) / 8) + 4;
  while (cursor + 2 <= body.length) {
    const start = cursor;
    const header = body.readUInt16LE(cursor);
    const code = header >> 6;
    let size = header & 63;
    cursor += 2;
    if (size === 63) {
      if (cursor + 4 > body.length) return null;
      size = body.readUInt32LE(cursor);
      cursor += 4;
    }
    const end = cursor + size;
    if (end > body.length) return null;
    if (code === 0) {
      if (size || end !== body.length || !applied.has('scheduler')) return null;
      const output = [];
      let offset = 0;
      for (const change of changes) {
        output.push(body.subarray(offset, change.start), change.injected, change.replaced);
        offset = change.end;
      }
      output.push(body.subarray(offset));
      const adapted = Buffer.concat(output);
      const fileHeader = Buffer.from(movie.subarray(0, 8));
      fileHeader.write('CWS');
      fileHeader.writeUInt32LE(adapted.length + 8, 4);
      lastResponse = { identity, movie: Buffer.concat([fileHeader, zlib.deflateSync(adapted)]) };
      return lastResponse.movie;
    }
    if (code === 82 && size >= 5) {
      const nameEnd = body.indexOf(0, cursor + 4);
      if (nameEnd < 0 || nameEnd >= end) return null;
      const abc = body.subarray(nameEnd + 1, end);
      const patch = patches.find(candidate => abc.length === candidate.size && hash(abc) === candidate.original);
      if (patch) {
        if (applied.has(patch.kind)) return null;
        const patched = [];
        let offset = 0;
        for (const [position, remove, insert] of patch.edits) {
          patched.push(abc.subarray(offset, position), Buffer.from(insert, 'hex'));
          offset = position + remove;
        }
        patched.push(abc.subarray(offset));
        const adapted = Buffer.concat(patched);
        if (hash(adapted) !== patch.patched) return null;
        const [name, file] = helpers[patch.kind];
        const helper = fs.readFileSync(path.join(__dirname, '../flash', file));
        const injected = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from(name + '\0'), helper]));
        const replaced = tag(82, Buffer.concat([body.subarray(cursor, nameEnd + 1), adapted]));
        changes.push({ start, end, injected, replaced });
        applied.add(patch.kind);
      }
    }
    cursor = end;
  }
  return null;
}

module.exports = { corePattern, isCoreFrameRateResource, patchCoreFrameRate, readSwfBody };
