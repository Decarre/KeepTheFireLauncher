const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.cache/replay-review');
const paths=require('../src/main/paths').initializePaths(app,path.join(out,'player'));
const settings=new (require('../src/main/settings').Settings)(paths.settings);settings.set('flashChoice','system');require('../src/main/game-runtime').configureRuntime(app,settings,(...parts)=>path.join(root,'resources',...parts));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const meta=JSON.parse(fs.readFileSync(path.join(out,'captured.json'))),bytes=fs.readFileSync(path.join(root,'.dev-session/data/replays',meta.id+'.nbr'));
 const win=await require('../src/main/battle-replay-player').openReplay({BrowserWindow,bytes,visible:false,log:console.log}),wc=win.webContents;
 const call=async(action,value='')=>{const raw=await wc.executeJavaScript(`(()=>{const m=document.getElementById('movie');return typeof m.easyBattleReplay==='function'?m.easyBattleReplay(${JSON.stringify(action)},${JSON.stringify(value)}):null})()`);return raw?JSON.parse(raw):null;};
 let state;for(let i=0;i<200;i++){state=await call('inspect').catch(()=>null);if(state && state.replay && state.frame>80)break;await pause(300);}
 console.log('Playing',state);if(!state || !state.replay || state.frame<=80)throw Error('Replay did not start: '+JSON.stringify(await call('playerReady')));
 await pause(1000);fs.writeFileSync(path.join(out,'player.png'),(await wc.capturePage()).toPNG());console.log('Speed',await call('playerSpeed','8'));
 let end;for(let i=0;i<300;i++){end=await call('inspect');if(end.state===1 && end.frame>state.frame)break;await pause(200);}
 console.log('End',end);console.log('Detail',await call('playerReady'));if(end.state!==1 || end.frame<=state.frame)throw Error('Replay did not finish');
 fs.writeFileSync(path.join(out,'player-end.png'),(await wc.capturePage()).toPNG());win.close();console.log('EASY_VISIBILITY_RESULT:PASS');app.exit(0);
}).catch(e=>{console.error(e);console.log('EASY_VISIBILITY_RESULT:FAIL');app.exit(1);});
