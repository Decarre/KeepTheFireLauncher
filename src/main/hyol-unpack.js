'use strict';
// Parse the author's solid LZMA NSIS package in a separate Node process.
// Never run the installer or use an archive-supplied destination path.
const fs=require('fs');
const max=96*1024*1024;
function check(ok){if(!ok) throw Error('unsupported installer');}
function crc(data){
  const table=new Uint32Array(256);
  for(let i=0;i<256;i++){
    let n=i;
    for(let j=0;j<8;j++) n=(n>>>1)^((n&1)?0xedb88320:0);
    table[i]=n;
  }
  let sum=-1;
  for(const b of data) sum=(sum>>>8)^table[(sum^b)&255];
  return (~sum)>>>0;
}
function unpack(file,dest){
  const stat=fs.statSync(file);
  check(stat.isFile() && stat.size<=max);
  const data=fs.readFileSync(file);
  const start=data.indexOf(Buffer.from('efbeadde4e756c6c736f6674496e7374','hex'))-4;
  check(start>=512 && start%512===0 && data.readUInt16LE(0)===0x5a4d);
  const end=start+data.readUInt32LE(start+24);
  check(end<=data.length && end>start+33 && crc(data.subarray(512,end-4))===data.readUInt32LE(end-4));
  const props=data.subarray(start+28,start+33);
  check(props[0]===0x5d && props.readUInt32LE(1)<=64*1024*1024);
  let pos=start+33,size=0;
  const out=Buffer.allocUnsafe(max);
  require('lzma-purejs').decompress(props,{
    readByte(){check(pos<end-4);return data[pos++];}
  },{writeByte(b){check(size<max);out[size++]=b;}},-1);
  check(size>4 && out.readUInt32LE(0)===data.readUInt32LE(start+20));
  const found=[];
  for(let i=0;i<size;){
    check(i+4<=size);
    const len=out.readUInt32LE(i);
    i+=4;
    check(i+len<=size);
    const part=out.subarray(i,i+len);
    if(len>1024*1024 && part.readUInt16LE(0)===0x5a4d){
      const pe=part.readUInt32LE(60);
      check(pe+24<len && part.readUInt32LE(pe)===0x4550 && part.readUInt16LE(pe+4)===0x8664);
      if(!(part.readUInt16LE(pe+22)&0x2000)) found.push(part);
    }
    i+=len;
  }
  check(found.length===1);
  fs.writeFileSync(dest,found[0],{flag:'wx'});
}
if(require.main===module) unpack(process.argv[2],process.argv[3]);
module.exports={unpack};
