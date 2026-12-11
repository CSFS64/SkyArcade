import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setting,readClock,writeClock,clockEpoch} from '../world-clock-store.mjs';
import {solarState,worldTimeLabel} from '../public/world-light.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');const path=resolve(process.env.SKY_CLOCK||resolve(dirname(resolve(process.env.SKY_DB||resolve(root,'data/sky.sqlite'))),'world-clock.json'));
try{const [cmd='status',time,...extra]=process.argv.slice(2);if(extra.length||!['set','freeze','real','status'].includes(cmd)||(['real','status'].includes(cmd)&&time!==undefined))throw Error('Usage: npm run clock -- set HH:MM | freeze HH:MM | real | status');if(cmd!=='status')writeClock(path,setting(cmd==='set'?'running':cmd==='freeze'?'frozen':'real',time));const c=readClock(path);console.log(`${worldTimeLabel(solarState(clockEpoch(c)).hour)} UTC+2 | ${c.mode} | ${path}`);}catch(e){console.error(e.message);process.exitCode=1;}
