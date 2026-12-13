// Spawn modes (`node server.mjs --spawn=...` or SKY_SPAWN=...):
//  random (default): a new random point over land for every flight, first takeoff and every restart.
//  saved: the original behaviour: continue where the last flight was, back to the map's spawn after a crash.
//  largest | town | large | village | farmstead: above the centre of the biggest settlement of that kind.
//  x,z: fixed world coordinates.
import {villageForTile} from './public/countryside-layout.mjs';
import {elevation,contains} from './public/world-pack.mjs';
const TYPES=['town','large','village','farmstead'];
export function spawnSpec(argv=process.argv,env=process.env){
 const arg=argv.find(a=>a.startsWith('--spawn='));
 return (arg?arg.slice(8):env.SKY_SPAWN||'').trim().toLowerCase()||null;
}
// A random point over dry land, away from the map edge, 150 m above the ground.
export function randomSpawn(world,rand=Math.random){
 const b=world.bounds,s=world.tileSize,margin=Math.min(1500,s*.75);
 const x0=b.minX*s+margin,x1=(b.maxX+1)*s-margin,z0=b.minZ*s+margin,z1=(b.maxZ+1)*s-margin;
 let best=null;
 for(let i=0;i<60;i++){
  const x=x0+(x1-x0)*rand(),z=z0+(z1-z0)*rand(),h=elevation(world,x,z);
  if(!best||h>best.h)best={x,z,h};
  if(h>12)break;
 }
 return {x:best.x,z:best.z,y:best.h+150,label:'random'};
}
export function findSpawn(world,spec){
 if(!spec||spec==='random'||spec==='saved')return null;
 const xy=spec.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
 if(xy){const x=+xy[1],z=+xy[2];if(!contains(world,x,z))throw Error('Spawn outside map: '+spec);return {x,z,y:elevation(world,x,z)+120,label:`${x},${z}`};}
 if(spec!=='largest'&&!TYPES.includes(spec))throw Error('Unknown spawn: '+spec+' (random, saved, largest, town, large, village, farmstead or x,z)');
 const b=world.bounds;let best=null;
 for(let tz=b.minZ;tz<=b.maxZ;tz++)for(let tx=b.minX;tx<=b.maxX;tx++){
  const v=villageForTile(world,tx,tz);if(!v||(spec!=='largest'&&v.type!==spec))continue;
  const score=v.homes.length+(spec==='largest'?1e4*(3-TYPES.indexOf(v.type)):0);
  if(!best||score>best.score)best={v,score,tx,tz};
 }
 if(!best)return null;
 const {v}=best,u=Number.isFinite(v.centreU)?v.centreU:0,c=v.point(u,v.rowAt(v.rows.find(r=>r.main),u));
 return {x:c.x,z:c.z,y:elevation(world,c.x,c.z)+120,label:`${v.type} at tile ${best.tx},${best.tz} (${v.homes.length} buildings)`};
}
