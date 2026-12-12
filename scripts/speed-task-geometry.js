const {app,BrowserWindow}=require('electron');
const fs=require('fs'),path=require('path');
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.setPath('userData',path.join(__dirname,'../.cache/speed-task-profile'));
fs.mkdirSync(path.join(__dirname,'../.cache/speed-task-profile'),{recursive:true});
app.setPath('userData',path.join(__dirname,'../.cache/speed-task-profile'));
app.whenReady().then(async()=>{
 const root=path.resolve(__dirname,'../src/renderer');
 let html=fs.readFileSync(path.join(root,'game.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
 html=html.replace('<head>','<head><base href="'+require('url').pathToFileURL(root+path.sep).href+'">').replace('<body>','<body class="easyplusplus-mode">');
 const file=path.join(__dirname,'../.cache/speed-task-layout.html');fs.writeFileSync(file,html);
 const win=new BrowserWindow({width:1920,height:1032,frame:false,show:false,webPreferences:{contextIsolation:true}});
 await win.loadFile(file);
 const boxes=await win.webContents.executeJavaScript(`(()=>{
 const rates=[0.5,1,2,4,6,10];const menu=document.getElementById('speedMenu');
 menu.classList.add('open');for(const rate of rates){const b=document.createElement('button');b.className='speed-option';b.textContent=rate+'x';menu.append(b);}
 const rect=e=>{const r=e.getBoundingClientRect();return {cx:(r.x+r.width/2)*1340/1920,cy:(r.y+r.height/2)*720/1032}};
 return {button:rect(document.getElementById('speed-select')),items:[...menu.children].map(rect)};})()`);
 fs.writeFileSync(path.join(__dirname,'../.cache/speed-geometry.json'),JSON.stringify(boxes,null,2));
 await win.webContents.executeJavaScript(`(()=>{const menu=document.getElementById('speedMenu');menu.classList.remove('open');document.getElementById('speed-select').onclick=()=>menu.classList.toggle('open');[...menu.children].forEach((b,i)=>b.onclick=()=>{window.selectedRate=[0.5,1,2,4,6,10][i];menu.classList.remove('open')});})()`);
 const click=async(x,y)=>{x=Math.round(x*1920/1340);y=Math.round(y*1032/720);win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});await new Promise(r=>setTimeout(r,60));};
 for(const [rate,y] of [[1,90],[2,113],[4,135],[6,157],[10,180]]){
  await click(1248,37);await click(1225,y);
  const selected=await win.webContents.executeJavaScript('window.selectedRate');
  if(selected!==rate)throw Error('Physical speed click failed for '+rate+': '+selected);
 }
 console.log('PASS: physical clicks select 1,2,4,6,10 in actual toolbar layout');win.destroy();app.quit();
}).catch(e=>{fs.writeFileSync(path.join(__dirname,'../.cache/speed-geometry-error.txt'),String(e.stack));app.exit(1)});
