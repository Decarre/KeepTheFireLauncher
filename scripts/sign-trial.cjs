'use strict';
const crypto=require('crypto'),fs=require('fs'),path=require('path');
const {protectWindows}=require('../src/main/vault');
const secret=path.resolve('.cache/trial-signing.dpapi');
const pub=path.resolve('src/main/trial-public.pem');
if(process.argv[2]==='init'){
  if(fs.existsSync(secret)||fs.existsSync(pub))throw Error('Existing key. Refusing to rotate.');
  const keys=crypto.generateKeyPairSync('rsa',{modulusLength:3072});
  const der=keys.privateKey.export({format:'der',type:'pkcs8'});
  fs.writeFileSync(secret,protectWindows(der),{flag:'wx'});
  der.fill(0);
  fs.writeFileSync(pub,keys.publicKey.export({type:'spki',format:'pem'}),{flag:'wx'});
}else{
  const [version,file]=process.argv.slice(2);
  if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Expected version and app.asar');
  const key=crypto.createPrivateKey({key:protectWindows(fs.readFileSync(secret),true),format:'der',type:'pkcs8'});
  const bytes=fs.readFileSync(file);
  const message=require('../src/main/online-updates').message(version,bytes);
  const signature=crypto.sign('sha256',message,key);
  if(!crypto.verify('sha256',message,fs.readFileSync(pub),signature))throw Error('Key mismatch');
  fs.writeFileSync(file+'.sig',signature);
}
