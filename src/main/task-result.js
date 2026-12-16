'use strict';
const { CUSTOM_COMPLETED: ARENA_CUSTOM_COMPLETED, FIRST_WIN_COMPLETED } = require('./arena');
const { COMPLETED: ESCORT_COMPLETED, CLOSED: ESCORT_CLOSED } = require('./escort');
const { COMPLETED: PURSUIT_COMPLETED, ALREADY_HOME: PURSUIT_ALREADY_HOME, CLOSED: PURSUIT_CLOSED } = require('./weekend-pursuit');
const { CLOSED: TEAM_DUNGEON_CLOSED } = require('./team-dungeon');
const { COMPLETED: RANKED_COMPLETED, CUSTOM_COMPLETED: RANKED_CUSTOM_COMPLETED } = require('./ranked-battle');
function outcome(service,reason){
 if(service.outcome)return service.outcome;
 // Legacy Flash bridges only send a localized reason. Unknown responses fail closed.
  const success=reason===FIRST_WIN_COMPLETED || reason===ARENA_CUSTOM_COMPLETED || reason===ESCORT_COMPLETED || reason===PURSUIT_COMPLETED || reason===PURSUIT_ALREADY_HOME || reason===RANKED_COMPLETED || reason===RANKED_CUSTOM_COMPLETED || reason==='羁绊对决已完成' || reason==='竞技场日常已结束' || reason==='竞技场战令已用完' || reason==='通缉任务已完成，已返回木叶村' || reason==='生存演习已完成' || reason==='忍者测验已完成' || reason==='奖励次数已用完' || /^已完成两场封印忍者战斗|^指定地图巡查完成/.test(reason);
  const skipped=reason===ESCORT_CLOSED || reason===PURSUIT_CLOSED || reason===TEAM_DUNGEON_CLOSED || /^强者降临当前未开放|^体力不足|^所选生存演习难度尚未开放|^所选副本或难度尚未开放/.test(reason);
 return success||reason==='已进入游戏托管'?'success':skipped?'skipped':'error';
}
module.exports={outcome};
