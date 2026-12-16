'use strict';
const DAY = 86400000, OFFSET = 8 * 3600000;

// Beijing wall time; independent of Windows timezone and Flash speed.
function activityWindow(now,only) {
  const local = new Date(now + OFFSET);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - OFFSET;
  for (let i = 0; i <= 7; i++) {
    const day = new Date(midnight + i * DAY + OFFSET).getUTCDay();
    const kind = day === 6 ? 'arena' : [0, 2].includes(day) ? 'battlefield' : null;
    if (!kind || (only && only !== kind)) continue;
    const start = midnight + i * DAY + (kind === 'arena' ? 15.5 : 19.5) * 3600000;
    const end = start + 35 * 60000;
    if (now < end) return { kind, start, signupEnd: start + 10 * 60000, end, key: kind + ':' + start, active: now >= start };
  }
  throw new Error('Missing weekly activity window');
}
function decide(window, state, now) {
  if (state.entered) return 'done';
  if (state.phase === 3 || state.player === 2 || [1, 2].includes(state.camp) || state.reconnectTooLate || state.reconnectTimes > 0) return 'done';
  if (state.phase === 1) {
    if (now >= window.signupEnd) return state.player === 0 ? 'done' : 'wait';
    if (state.player === 0) return 'signup';
    if (state.player === 1 && !state.auto) return 'auto';
    return 'wait';
  }
  if (state.phase === 2) {
    if (state.player !== 1) return 'done';
    // Same eligibility as the game's entrance UI: signUpTime present means closed.
    if (state.signupPresent || state.enterEnd <= state.now) return 'done';
    return state.busy ? 'wait' : 'enter';
  }
  return 'wait';
}
function validState(s) {
  return !!s && [0, 1, 2, 3].includes(s.phase) && [0, 1, 2].includes(s.player) && [0, 1, 2].includes(s.camp) &&
    ['now', 'open', 'enterEnd', 'reconnectTimes'].every(k => Number.isFinite(s[k]) && s[k] >= 0) && s.now > 0 &&
    ['auto', 'entered', 'busy', 'signupPresent', 'reconnectTooLate'].every(k => typeof s[k] === 'boolean');
}
// Beijing Wednesday/Saturday at 19:30. 23:00 is the launcher's polling cap.
function windowAt(now) {
  const today = Math.floor((now+28800000)/86400000);
  for(let day=today;day<=today+7;day++){
    const weekday=new Date(day*86400000).getUTCDay();
    if(weekday!==3&&weekday!==6)continue;
    const start=day*86400000+690*60000;
    const end=day*86400000+15*3600000;
    if(now<end)return {day,start,end,active:now>=start};
  }
  throw Error('未找到忍战开放时间');
}

function foxDelay(now){
 const bj=new Date(now+28800000);
 const minute=bj.getUTCHours()*60+bj.getUTCMinutes();
 if(bj.getUTCDay()!==4||minute<1210||minute>=1260)return null;
 return Math.max(0,(1220-minute)*60000-bj.getUTCSeconds()*1000-bj.getUTCMilliseconds());
}

function due(value,now){
 if(!value.beastCapture)return false;
 const bj=new Date(now+28800000);
 const time=bj.toISOString().slice(11,16);
 if(time<'18:00'||time>='23:00')return false;
 return value.beastMode==='auto'||(value.captureDays.includes(bj.getUTCDay())&&time>=value.captureTime);
}

function foxDue(value,now){
 return value.autoFox===true && foxDelay(now)!==null;
}
const day=now=>Math.floor((now+28800000)/86400000);
const beijingDate=now=>new Date(now+28800000).toISOString().slice(0,10);
module.exports={DAY,day,beijingDate,activityWindow,decide,validState,windowAt,foxDue,foxDelay,due};
