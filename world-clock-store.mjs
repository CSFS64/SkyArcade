import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {DAY_MS,WORLD_OFFSET_MINUTES} from './public/world-light.mjs';
// The server is the only time source: clients sample /api/clock (epochMs + rate) and extrapolate.
// Default: one game day every 30 real minutes (48x), a pure function of real time, so every server
// restart and every player agree without any stored state.
export const DEFAULT_RATE=48;
const DEFAULT_ANCHOR=Date.UTC(2026,0,1),DEFAULT_EPOCH=DEFAULT_ANCHOR+4*3600000;
export function defaultClock(){return {mode:'running',rate:DEFAULT_RATE,anchorMs:DEFAULT_ANCHOR,epochMs:DEFAULT_EPOCH};}
export function clockRate(config){return config.mode==='real'?1:config.mode==='frozen'?0:Number.isFinite(config.rate)?config.rate:1;}
export function clockEpoch(config,now=Date.now()){
 if(config.mode==='real')return now;
 if(!['running','frozen'].includes(config.mode)||!Number.isFinite(config.epochMs)||!Number.isFinite(config.anchorMs))throw Error('Invalid world clock config');
 if(config.rate!==undefined&&!(Number.isFinite(config.rate)&&config.rate>0&&config.rate<=1440))throw Error('Invalid world clock rate');
 return config.epochMs+(config.mode==='running'?(now-config.anchorMs)*clockRate(config):0);
}
export function setting(mode,time,now=Date.now(),rate=DEFAULT_RATE){
 if(mode==='real')return {mode};
 if(!['running','frozen'].includes(mode)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time??''))throw Error('Use HH:MM (00:00–23:59)');
 if(!(Number.isFinite(rate)&&rate>0&&rate<=1440))throw Error('Rate: game seconds per real second, 0 < rate <= 1440');
 const [h,m]=time.split(':').map(Number),offset=WORLD_OFFSET_MINUTES*60000;
 const c={mode,anchorMs:now,epochMs:Math.floor((now+offset)/DAY_MS)*DAY_MS-offset+(h*60+m)*60000};
 return mode==='running'?{...c,rate}:c;
}
// Keep the current game time, change only the speed.
export function withRate(config,rate,now=Date.now()){
 if(!(Number.isFinite(rate)&&rate>0&&rate<=1440))throw Error('Rate: game seconds per real second, 0 < rate <= 1440');
 return {mode:'running',rate,anchorMs:now,epochMs:clockEpoch(config,now)};
}
export function readClock(path){try{const c=JSON.parse(readFileSync(path,'utf8'));clockEpoch(c);return c;}catch(e){if(e.code==='ENOENT')return defaultClock();throw e;}}
export function writeClock(path,c){clockEpoch(c);mkdirSync(dirname(path),{recursive:true});const temp=path+'.'+process.pid+'.tmp';writeFileSync(temp,JSON.stringify(c,null,2)+'\n');renameSync(temp,path);}
