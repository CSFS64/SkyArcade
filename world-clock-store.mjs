import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {DAY_MS,WORLD_OFFSET_MINUTES} from './public/world-light.mjs';
export function clockEpoch(config,now=Date.now()){
 if(config.mode==='real')return now;
 if(!['running','frozen'].includes(config.mode)||!Number.isFinite(config.epochMs)||!Number.isFinite(config.anchorMs))throw Error('Invalid world clock config');
 return config.epochMs+(config.mode==='running'?now-config.anchorMs:0);
}
export function setting(mode,time,now=Date.now()){
 if(mode==='real')return {mode};
 if(!['running','frozen'].includes(mode)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time??''))throw Error('Use HH:MM (00:00–23:59)');
 const [h,m]=time.split(':').map(Number),offset=WORLD_OFFSET_MINUTES*60000;
 return {mode,anchorMs:now,epochMs:Math.floor((now+offset)/DAY_MS)*DAY_MS-offset+(h*60+m)*60000};
}
export function readClock(path){try{const c=JSON.parse(readFileSync(path,'utf8'));clockEpoch(c);return c;}catch(e){if(e.code==='ENOENT')return {mode:'real'};throw e;}}
export function writeClock(path,c){clockEpoch(c);mkdirSync(dirname(path),{recursive:true});const temp=path+'.'+process.pid+'.tmp';writeFileSync(temp,JSON.stringify(c,null,2)+'\n');renameSync(temp,path);}
