'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),zlib=require('zlib');
const {BattleReplays,inspectRecord}=require('../src/main/battle-replays');
function fixture(){const v=Buffer.from('NarutoBeta11.39Build302'),n=Buffer.alloc(2),payload=zlib.deflateSync(Buffer.from([10,11,12])),len=Buffer.alloc(8);n.writeUInt16BE(v.length);len.writeDoubleBE(payload.length);return Buffer.concat([Buffer.from('Noruto'),n,v,len,payload]);}
test('records persist and deduplicate without accepting paths as IDs',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'replays-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const store=new BattleReplays(root),data=fixture();
 const a=await store.save(data);assert.equal((await store.save(data)).id,a.id);assert.equal((await store.list()).length,1);assert.deepEqual(await store.read(a.id),data);await assert.rejects(store.read('../secret'));
});
test('truncated records and corrupt compressed content are rejected',async()=>{
 const data=fixture();await assert.rejects(inspectRecord(data.subarray(0,-1)));const bad=Buffer.from(data);bad[bad.length-1]^=255;await assert.rejects(inspectRecord(bad));await assert.rejects(inspectRecord(Buffer.from('bad')));
});
test('the replay list only reads headers while playback still rejects corrupt bodies', async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'replays-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const store=new BattleReplays(root),data=fixture(),{id}=await store.save(data);
 data[data.length-1]^=255;
 fs.writeFileSync(store.file(id),data);
 const first=await store.list();
 assert.equal(first[0].id,id);
 assert.deepEqual(await store.list(),first);
 await assert.rejects(store.read(id));
 fs.unlinkSync(store.file(id));
 assert.deepEqual(await store.list(),[]);
});
test('expanded data is bounded by streaming validation on the legacy Electron runtime',async()=>{
 const data=fixture(),offset=8+data.readUInt16BE(6),head=Buffer.from(data.subarray(0,offset+8)),payload=zlib.deflateSync(Buffer.alloc(65*1024*1024));head.writeDoubleBE(payload.length,offset);
 await assert.rejects(inspectRecord(Buffer.concat([head,payload])),/展开后过大/);
});
