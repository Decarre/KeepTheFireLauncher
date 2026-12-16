'use strict';
// Platform-neutral public API. No I/O, timers, Electron or credentials.
const registry=require('./features');
const config=require('./config');
const calendar=require('./calendar');
const daily=require('../daily-tasks');
module.exports=Object.freeze({registry,config,calendar,daily});
