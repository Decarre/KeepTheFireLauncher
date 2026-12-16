'use strict';
const { Wanted } = require('./wanted');
const { WeekendPursuit } = require('./weekend-pursuit');
const { Escort } = require('./escort');
const { Befall } = require('./befall');
const { RankedBattle } = require('./ranked-battle');
const { Arena } = require('./arena');
const { Survival } = require('./survival');
const { NinjaQuiz } = require('./ninja-quiz');
const { SealedNinja } = require('./sealed-ninja');
const { TeamDungeon, Abundance } = require('./team-dungeon');
const { MeowQuiz } = require('./meow-quiz');
const { DailyQueue } = require('./daily-queue');
const { FairyActivity } = require('./fairy-activity');
const {services}=require('../shared/core/features');
function queueServices(controller){
 const result={};
 for(const name of services){
  if(!controller[name])throw Error('未注册 PC 日常服务 '+name);
  result[name]=controller[name];
 }
 result.trusteeship=controller.trusteeship;
 return result;
}
function attachTasks(options,log){
    const daily=options.taskClock?.scope(1),timed=options.taskClock?.scope(3);
    this.contents.once('destroyed',()=>{daily?.dispose();timed?.dispose();});
    const dailyLog = type => message => { log(message); if (this.dailyQueue) this.dailyQueue.record(type,message); };
    this.sealedNinja = new SealedNinja(this.api, () => [...this.readyContexts], dailyLog('sealed-ninja'));
    this.teamDungeon = new TeamDungeon(this.api, () => [...this.readyContexts], dailyLog('team-dungeon'));
    this.abundance = new Abundance(this.api, () => [...this.readyContexts], dailyLog('abundance'));
    this.ninjaQuiz = new NinjaQuiz(this.api, () => [...this.readyContexts], dailyLog('ninja-quiz'));
    this.survival = new Survival(this.api, () => [...this.readyContexts], dailyLog('survival'));
    this.rankedBattle = new RankedBattle(this.api, () => [...this.readyContexts], dailyLog('ranked-battle'));
    this.arena = new Arena(this.api, () => [...this.readyContexts], log);
    this.befall = new Befall(this.api, () => [...this.readyContexts], dailyLog('befall'));
    this.escort = new Escort(this.api, () => [...this.readyContexts], dailyLog('escort'));
    this.weekendPursuit = new WeekendPursuit(this.api, () => [...this.readyContexts], dailyLog('weekend-pursuit'));
    this.wanted = new Wanted(this.api, () => [...this.readyContexts], dailyLog('wanted'));
    this.trusteeship = new (require('./trusteeship').Trusteeship)(this.api, () => [...this.readyContexts], log);
    this.meowQuiz = new MeowQuiz(this.api, () => [...this.readyContexts], options.meowQuizChanged, options.meowQuizRecord, options.meowQuizBank);
    this.dailyQueue = new DailyQueue(queueServices(this),daily);
    this.fairyActivity = new FairyActivity(this.api, () => [...this.readyContexts], log,timed);
    if(daily)for(const service of Object.values(this.dailyQueue.services))service.clock=daily;
}
module.exports={attachTasks,queueServices};
