'use strict';
// Run PatchMissionCards and PatchTraining on the decoded source first.
const fs=require('fs'),crypto=require('crypto');
const {readActivityCode}=require('../src/main/activity-code-swf');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=file=>readActivityCode(fs.readFileSync(file));
function delta(a,b){
 const index=new Map();
 for(let i=0;i+16<=a.length;i+=4){
  const key=a.readUInt32LE(i);
  const hits=index.get(key)||[];
  if(hits.length<1024)hits.push(i);
  index.set(key,hits);
 }
 let x=0,y=0;
 const edits=[];
 while(x<a.length||y<b.length){
  if(x<a.length&&a[x]===b[y]){x++;y++;continue;}
  const left=x,right=y;
  let found=false;
  for(;y+16<=b.length;y++){
   const hits=index.get(b.readUInt32LE(y));
   if(!hits)continue;
   const at=hits.find(i=>i>=x&&i-x<Math.max(256,2*(y-right))&&a.subarray(i,i+16).equals(b.subarray(y,y+16)));
   if(at===undefined)continue;
   x=at;found=true;break;
  }
  if(!found){x=a.length;y=b.length;}
  while(y>right&&x>left&&a[x-1]===b[y-1]){x--;y--;}
  edits.push([left,x-left,b.subarray(right,y).toString('base64')]);
 }
 return edits;
}
const source=read('.cache/activity1142.swf'),input=source.code[0].data;
const variants={};
for(const key of ['d','j','m','w','dj','dm','dw','jm','jw','mw','djm','djw','dmw','jmw','djmw']){
 const target=read('.cache/'+key+'.swf');
 const output=target.code.pop().data;
 if(target.symbols!==source.symbols||target.code.length!==key.replace(/[dj]/g,'').length)throw Error('Invalid symbols');
 for(const [k,name] of Object.entries({d:'hyolSnap',j:'createAutoButton',m:'EasyMissionCards',w:'EasyWeaponTraining'}))
  if(output.includes(name)!==key.includes(k))throw Error('Wrong feature '+k);
 variants[key]=[hash(output),delta(input,output),target.code.map(c=>c.data.toString('base64'))];
 console.log(key,variants[key][1].length,output.length);
}
const profile=JSON.stringify({[hash(input)]:{symbols:source.symbols,variants}});
fs.writeFileSync('src/flash/activity-1142.json.gz',require('zlib').gzipSync(profile,{level:9}));
