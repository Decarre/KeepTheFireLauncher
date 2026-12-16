// Reuse the desktop queue and state machines. Only the Flash transport changes.
function createServices(load, send, log, clock) {
  const services = {};
  function bind(key, module, name, kind, args) {
    const Type = load('main/' + module)[name];
    const service = services[key] = new Type(null, () => [], log, clock);
    service.call = async function(action, ...parameters) {
      const [target, values] = args(this, action, ...parameters);
      const result = await send(target || kind, [action, ...values]);
      if (key === 'befall' && action === 'state' && this.options && result.difficulty) {
        const label = ({1:'天级',2:'夜叉级',3:'阿修罗级'})[result.difficulty] || '最高已开放难度';
        this.options.dungeon = '强者降临（' + label + '）';
      }
      return result;
    };
  }
  bind('arena','arena','Arena',null, s => s.mode === 'double'
    ? ['DoubleArena',[s.mode,s.token,s.formation,s.requireKillBoxes,s.teamMode]]
    : ['Arena',[s.mode,s.token,s.allowHalfRewards,s.attemptCount,s.firstWinLeader]]);
  bind('ninjaQuiz','ninja-quiz','NinjaQuiz','NinjaQuiz',s => [null,[s.token]]);
  bind('sealedNinja','sealed-ninja','SealedNinja','SealedNinja',(s,a,scene=0,npc=0) => [null,[scene,npc,s.token]]);
  const numeric = (s,a,value=0) => [null,[value,s.token]];
  bind('survival','survival','Survival','Survival',numeric);
  bind('rankedBattle','ranked-battle','RankedBattle','RankedBattle',numeric);
  const data = (s,value) => [null,[JSON.stringify(value),s.token]];
  for (const [key,module,name] of [['wanted','wanted','Wanted'],['weekendPursuit','weekend-pursuit','WeekendPursuit'],['trusteeship','trusteeship','Trusteeship']]) {
    bind(key,module,name,'Wanted',(s,a,value) => data(s,{formation:s.options?.formation || 0,
      id:s.taskId || 0,soloTeam:s.options?.soloTeam ?? false,...value,...(key === 'weekendPursuit' ? {practice:true} : {})}));
  }
  bind('escort','escort','Escort','Escort',s => data(s,{formation:s.options?.formation,
    coins:s.options?.afterFree === 'coins', travelling:s.phase === 'travel',settlingReward:s.phase === 'reward',id:s.taskId}));
  bind('befall','befall','Befall','Befall',s => data(s,s.options || {}));
  for (const [key,name] of [['teamDungeon','TeamDungeon'],['abundance','Abundance']]) {
    bind(key,'team-dungeon',name,'TeamDungeon',(s,action) => {
      const check = s.kind === 'team' && ['start','list','formation','enter'].includes(action);
      return data(s,check ? {...s.options,fallbackActivityClosed:new Date(s.clock.now()+8*3600000).getUTCHours()<8} : s.options || {});
    });
  }
  return services;
}
