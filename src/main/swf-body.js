'use strict';
const zlib=require('zlib');
const MAX_MOVIE=4*1024*1024;
function readSwfBody(movie) {
  if (movie.length < 8 || movie.length > MAX_MOVIE) return null;
  const size = movie.readUInt32LE(4) - 8;
  if (size < 8 || size > MAX_MOVIE - 8) return null;
  let body;
  switch (movie.toString('ascii', 0, 3)) {
    case 'FWS': body = movie.subarray(8); break;
    case 'CWS': body = zlib.inflateSync(movie.subarray(8), { maxOutputLength: size }); break;
    case 'ZWS': {
      if (movie.length < 17 || movie.readUInt32LE(8) !== movie.length - 17 ||
          movie.readUInt32LE(13) > 8 * 1024 * 1024) return null;
      const header = Buffer.alloc(13);
      movie.copy(header, 0, 12, 17);
      header.writeUInt32LE(size, 5);
      body = Buffer.from(require('lzma-purejs').decompressFile(Buffer.concat([header, movie.subarray(17)])));
      break;
    }
    default: return null;
  }
  return body.length === size ? body : null;
}

module.exports={readSwfBody,MAX_MOVIE};
