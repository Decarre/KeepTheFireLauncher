'use strict';
// Serialize the PC deltas, never ship whole game movies.
const fs = require('node:fs');
const path = require('node:path');
const out = process.argv[2];
fs.mkdirSync(out,{recursive:true});
function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
}
function block(b) { return Buffer.concat([u32(b.length),b]); }
function emit(key, hash, symbols, expected, edits, helpers) {
  const parts = [Buffer.from(symbols || '0'.repeat(64)),Buffer.from(expected),u32(edits.length)];
  let end = 0;
  for (const [offset,remove,addition] of edits) {
    if (offset < end) throw Error('Overlapping desktop edits');
    parts.push(u32(offset),u32(remove),block(Buffer.from(addition,'base64')));
    end = offset + remove;
  }
  parts.push(u32(helpers.length),...helpers.map(block));
  fs.writeFileSync(path.join(out,hash+'-'+key+'.bin'),Buffer.concat(parts));
}
const pins = require('../src/flash/ninja-pins.json');
const helper = Buffer.concat([Buffer.from([1,0,0,0]),Buffer.from('KeepTheFireLauncher.ninjaPins\0'),
  fs.readFileSync(path.join(__dirname,'../src/flash/ninja-pins.abc'))]);
for (const movie of Object.values(pins)) {
  for(const [hash,{patched,edits}] of Object.entries(movie)) emit('pins',hash,null,patched,edits,[helper]);
}
for (const [hash,profile] of Object.entries(require('../src/flash/activity-code-patches.json'))) {
  for(const [key,[expected,edits,helpers]] of Object.entries(profile.variants))
    emit(key,hash,profile.symbols,expected,edits,helpers.map(s=>Buffer.from(s,'base64')));
}

// Reuse just the desktop player helper and its paired DoABC, never the entire movie.
const isolation = require('../src/flash/map-player-isolation.json');
for (const mode of ['visible','hidden']) {
  const name = 'map-player-isolation' + (mode === 'hidden' ? '-hidden' : '') + '.swf';
  const swf = fs.readFileSync(path.join(__dirname,'../src/flash',name));
  const hash = b => require('node:crypto').createHash('sha256').update(b).digest('hex');
  if (hash(swf) !== isolation[mode]) throw Error('Unexpected desktop player module');
  const body = require('node:zlib').inflateSync(swf.subarray(8));
  const pieces = [];
  let i = Math.ceil((5+4*(body[0]>>3))/8)+4;
  while (i < body.length) {
    const tag = body.readUInt16LE(i); i += 2;
    let size = tag & 63;
    if (size === 63) { size = body.readUInt32LE(i); i += 4; }
    if (i+size > body.length) throw Error('Truncated player component');
    if ((tag>>6) === 82) pieces.push(block(body.subarray(i,i+size)));
    i += size;
  }
  if (pieces.length !== 2 || !pieces[0].includes('EasyMapPlayerIsolation')) throw Error('Unexpected player tags');
  const bytes = Buffer.concat(pieces);
  fs.writeFileSync(path.join(out,isolation.decoded+'-'+mode+'.bin'),Buffer.concat([Buffer.from(hash(bytes)),bytes]));
}

// Extract only the merchant DoABC. Runtime also checks the original uncompressed body.
{
  const swf = fs.readFileSync(path.join(__dirname,'../src/flash/ranking-store.swf'));
  const sha = data => require('node:crypto').createHash('sha256').update(data).digest('hex');
  if (sha(swf) !== 'f84ca7f833cbe2bcba2184ed1f1df7740c0b003ad536e748d353e2faa2a3676b')
    throw Error('Review merchant component');
  const movie = require('../src/main/assist-levels-swf').decodeMovie(swf);
  const body = require('node:child_process').execFileSync(process.platform==='win32'?'python':'python3',
    ['-c','import sys,lzma; sys.stdout.buffer.write(lzma.LZMADecompressor(format=lzma.FORMAT_ALONE).decompress(sys.stdin.buffer.read()))'],
    {input:Buffer.concat([movie.subarray(12,17),Buffer.alloc(8,255),movie.subarray(17)]),maxBuffer:2**22});
  if (body.length+8 !== movie.readUInt32LE(4)) throw Error('Incomplete merchant movie');
  const code = [];
  for (let i=Math.ceil((5+4*(body[0]>>3))/8)+4;i<body.length;) {
    const tag=body.readUInt16LE(i); i+=2;
    let size=tag&63;
    if(size===63){size=body.readUInt32LE(i); i+=4;}
    if(i+size>body.length) throw Error('Incomplete merchant tag');
    if((tag>>6)===82) code.push(body.subarray(i,i+size));
    i+=size;
  }
  if(code.length!==1 || !code[0].includes('enableRememberedPotions')) throw Error('Unexpected merchant code');
  // Equal-length UTF-8 label, preserving the game's password checks and ABC offsets.
  const label = Buffer.from('请一定要关闭二级密码！');
  const replacement = Buffer.from('请先完成二级密码验证！');
  const at = code[0].indexOf(label);
  if (at<0 || replacement.length!==label.length) throw Error('Review merchant label');
  replacement.copy(code[0],at);
  fs.writeFileSync(path.join(out,'merchant.bin'),code[0]);
}

// Include a pin helper and a harmless DoABC name edit only in the simulator.
if (process.argv[3]) {
  const hash = b => require('node:crypto').createHash('sha256').update(b).digest('hex');
  // AIR 51 emits ZWS, Flex emits CWS or FWS. Use an unknown-length LZMA stream and check decoded size below.
  const movie = fs.readFileSync(process.argv[3]);
  let body = movie.subarray(8);
  if (movie[0] === 67) body = require('node:zlib').inflateSync(body);
  if (movie[0] === 90) {
    const stream = Buffer.concat([movie.subarray(12,17),Buffer.alloc(8,255),movie.subarray(17)]);
    body = require('node:child_process').execFileSync(process.platform==='win32'?'python':'python3',
      ['-c','import lzma,sys; sys.stdout.buffer.write(lzma.LZMADecompressor(format=lzma.FORMAT_ALONE).decompress(sys.stdin.buffer.read()))'],
      {input:stream});
  }
  if (body.length + 8 !== movie.readUInt32LE(4)) throw Error('Truncated fixture');
  let at = Math.ceil((5 + 4 * (body[0] >> 3))/8) + 4;
  let src;
  while (at < body.length) {
    const tag = body.readUInt16LE(at);
    at += 2;
    let size = tag & 63;
    if (size === 63) { size = body.readUInt32LE(at); at += 4; }
    if ((tag >> 6) === 82) { src = body.subarray(at, at + size); break; }
    at += size;
  }
  if (!src) throw Error('Missing simulator fixture ABC');
  const added = Buffer.from('fixture-');
  emit('pins',hash(src),null,hash(Buffer.concat([src.subarray(0,4),added,src.subarray(4)])),
    [[4,0,added.toString('base64')]],[helper]);
}
