// Development spawn override for testing scenery: `node server.mjs --spawn=largest` (or SKY_SPAWN=...).
// largest | town | large | village | farmstead: the biggest settlement of that kind (by building count),
// spawning above its centre. "x,z": world coordinates. Not used unless asked for.
import {villageForTile} from './public/countryside-layout.mjs';
import {elevation,contains} from './public/world-pack.mjs';
const TYPES=['town','large','village','farmstead'];
export function spawnSpec(argv=process.argv,env=process.env){
 const arg=argv.find(a=>a.startsWith('--spawn='));
 return (arg?arg.slice(8):env.SKY_SPAWN||'').trim().toLowerCase()||null;
}
export function findSpawn(world,spec){
 if(!spec)return null;
 const xy=spec.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
 if(xy){const x=+xy[1],z=+xy[2];if(!contains(world,x,z))throw Error('Spawn outside map: '+spec);return {x,z,y:elevation(world,x,z)+120,label:`${x},${z}`};}
 if(spec!=='largest'&&!TYPES.includes(spec))throw Error('Unknown spawn: '+spec+' (largest, town, large, village, farmstead or x,z)');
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
