'use strict';
function makeClockMovie() {
  const u16 = number => { const b = Buffer.alloc(2); b.writeUInt16LE(number); return b; };
  const u32 = number => { const b = Buffer.alloc(4); b.writeUInt32LE(number); return b; };
  const tag = (code, payload = Buffer.alloc(0)) => Buffer.concat([payload.length < 63 ? u16((code << 6) | payload.length) : Buffer.concat([u16((code << 6) | 63), u32(payload.length)]), payload]);
  let bits = '01111' + [0, 8000, 0, 6000].map(n => n.toString(2).padStart(15, '0')).join('');
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const rect = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
  const variable = Buffer.from('\0clock\0');
  // AVM1 property index 19 is the actual movie _quality. Publish it as an ordinary script variable.
  // GetVariable('_quality') alone does not reliably expose this native property through PPAPI.
  const quality = Buffer.concat([Buffer.from('\0reportedQuality\0\0\0'), Buffer.from([7]), u32(19)]);
  const actions = Buffer.concat([Buffer.from([0x96]), u16(variable.length), variable, Buffer.from([0x34, 0x1d]),
    Buffer.from([0x96]), u16(quality.length), quality, Buffer.from([0x22, 0x1d, 0])]);
  const body = Buffer.concat([rect, u16(24 * 256), u16(2), tag(69, u32(0)), tag(9, Buffer.from([13, 148, 136])),
    tag(12, actions), tag(1), tag(12, Buffer.from([0x81, 2, 0, 0, 0, 6, 0])), tag(1), tag(0)]);
  return Buffer.concat([Buffer.from('FWS'), Buffer.from([9]), u32(body.length + 8), body]);
}
module.exports = { makeClockMovie };
