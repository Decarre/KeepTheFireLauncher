'use strict';
// Explicit local probe only. No player session, cookies, or game actions.
const {app,session}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const {AnimationCache,parseAsset}=require('../src/main/animation-cache');
const {Settings}=require('../src/main/settings');
const root=fs.mkdtempSync(path.resolve(__dirname,'../.cache/cache-proof-'));
app.setPath('userData',root);
app.whenReady().then(async()=>{
 const settings=new Settings(path.join(root,'settings.json'));
 settings.set('animationMode','assist');
 const list=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 const jobs=new Map();
 for(const link of list){
   const asset=parseAsset(link.url);
   if(!asset?.key.startsWith('assets/battle/effect/')||!/^\d{5,12}$/.test(link.id)||!/^NarutoBeta[\w.]+$/.test(link.release))continue;
   const job=jobs.get(asset.key)||{...asset,owners:[],release:link.release};
   assert.equal(job.url,link.url);
   job.owners.push({id:link.id,name:link.id});jobs.set(asset.key,job);
 }
 assert(jobs.size>0&&jobs.size<=160);
 const init=()=>{
   const cache=new AnimationCache(root,settings,()=>{});
   cache.load();cache.clients.set(1,{wanted:new Map(jobs),seen:new Map(),release:list[0].release,roster:new Map()});return cache;
 };
 const cache=init(),s=session.fromPartition('cache-probe',{cache:false});
 let failed=0;
 for(const job of jobs.values()){
   try{await cache.prepareEffect(s,job.url,{},1);}
   catch(e){console.log('error',e.message.slice(0,24));if(++failed>=3)break;}
   await new Promise(r=>setTimeout(r,150));
 }
 cache.stop();
 const again=init();let hits=0;
 for(const job of jobs.values()){
   if(!again.records.has(job.key))continue;
   const body=await again.lookup(1,job.url);
   if(body)hits++;
 }
 console.log(path.basename(root),{wanted:jobs.size,saved:cache.saves,errors:cache.errors,bytes:again.used,hits});
 again.stop();app.exit(hits===jobs.size?0:1);
}).catch(e=>{console.error(e.message);app.exit(1)});

