import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setting,readClock,writeClock,clockEpoch,clockRate,withRate,defaultClock} from '../world-clock-store.mjs';
import {solarState,worldTimeLabel} from '../public/world-light.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');const path=resolve(process.env.SKY_CLOCK||resolve(dirname(resolve(process.env.SKY_DB||resolve(root,'data/sky.sqlite'))),'world-clock.json'));
// npm run clock -- status | set HH:MM [rate] | freeze HH:MM | speed RATE | default | real
// rate = game seconds per real second (48: one game day in 30 minutes, 1: real speed).
const usage='Usage: npm run clock -- status | set HH:MM [rate] | freeze HH:MM | speed RATE | default | real';
try{
 const [cmd='status',arg,rateArg,...extra]=process.argv.slice(2);
 if(extra.length||!['set','freeze','speed','default','real','status'].includes(cmd))throw Error(usage);
 if(['real','status','default'].includes(cmd)&&arg!==undefined)throw Error(usage);
 if(cmd!=='set'&&rateArg!==undefined)throw Error(usage);
 if(cmd==='set')writeClock(path,setting('running',arg,Date.now(),rateArg===undefined?undefined:Number(rateArg)));
 else if(cmd==='freeze')writeClock(path,setting('frozen',arg));
 else if(cmd==='speed')writeClock(path,withRate(readClock(path),Number(arg)));
 else if(cmd==='default')writeClock(path,defaultClock());
 else if(cmd==='real')writeClock(path,setting('real'));
 const c=readClock(path),rate=clockRate(c);
 console.log(`${worldTimeLabel(solarState(clockEpoch(c)).hour)} UTC+2 | ${c.mode} | ${rate===1?'real speed':rate===0?'stopped':rate+'x, one game day = '+(1440/rate).toFixed(1)+' real minutes'} | ${path}`);
}catch(e){console.error(e.message);process.exitCode=1;}
