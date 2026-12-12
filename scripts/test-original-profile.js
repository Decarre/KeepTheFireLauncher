'use strict';
const {spawn}=require('child_process'),path=require('path');
const root=path.join(__dirname,'..','.cache','login-environment-'+process.pid),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
async function phase(restore){return new Promise((resolve,reject)=>{
  const child=spawn(require('electron'),[path.join(__dirname,'original-profile-probe-electron.js'),'--probe-root='+root,...(restore?['--restore']:[])],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='';const timeout=setTimeout(()=>{child.kill();reject(new Error('Login-environment child timeout'));},30000);
  child.stdout.on('data',x=>{output+=x;process.stdout.write(x);});child.stderr.on('data',x=>process.stderr.write(x));
  child.on('error',reject);child.on('exit',code=>{clearTimeout(timeout);code===0&&output.includes('LOGIN_ENVIRONMENT_PHASE:PASS')?resolve():reject(new Error('Login-environment phase failed'));});
});}
(async()=>{await phase(false);await phase(true);console.log('Original persistent browser partition reused across two Electron processes.');})().catch(error=>{console.error(error.message);process.exitCode=1;});
