// Crash sites in the shared world. Every crash leaves one explosion that all clients render from the same
// record: where and how fast the aircraft hit, what it hit, a seed for the shape, and what stands around it
// (environment from the scenery index, so buildings and trees shape the blast identically for everyone).
// The record lives for TTL; clients fast-forward a late-joined explosion from its age.
import {randomBytes} from 'node:crypto';
import {blastCharge} from './public/crash-sim.mjs';

export const CRASH_TTL_MS=12*60*1000;
const MAX=24;
const r2=v=>Math.round(v*100)/100;

// Impact point on the ground between two poses (the second may be below ground).
export function groundImpact(from,to,groundAt){
 const a=from.y-groundAt(from.x,from.z),b=to.y-groundAt(to.x,to.z);
 const t=a<=0?0:b>=0?1:a/(a-b);
 const x=from.x+(to.x-from.x)*t,z=from.z+(to.z-from.z)*t;
 return {x,y:Math.max(0,groundAt(x,z)),z};
}

// Every RESTORE_MS the settlements are as they were: all damage is cleared (players see it go together).
export const RESTORE_MS=60*60*1000;
export function makeCrashEvents({environment=null,blast=null,restore=null,restoreMs=RESTORE_MS,now=()=>Date.now()}={}){
 const list=[];let seq=0;
 // Building damage outlives the explosions: the latest state of every damaged building, by sequence.
 // damageEpoch counts the restorations: a client that sees it change puts every building back.
 const buildings=new Map();let damageSeq=0,damageEpoch=0,restoredAt=now();
 function restoreIfDue(t){
  if(t-restoredAt<restoreMs)return;restoredAt=t;
  if(!buildings.size)return;
  buildings.clear();damageEpoch++;damageSeq++;
  // explosions still on record no longer carry damage (a late joiner must not apply it again)
  for(const ev of list)if(ev.damage){ev.damage=[];delete ev.env.impact;}
  try{restore?.();}catch(e){console.warn('Restoring buildings:',e.message);}
 }
 function prune(t){while(list.length&&(t-list[0].at>CRASH_TTL_MS||list.length>MAX))list.shift();}
 async function record({x,y,z,vx=0,vy=-30,vz=0,kind='terrain'}){
  if(![x,y,z,vx,vy,vz].every(Number.isFinite))return null;
  restoreIfDue(now());
  let env=null;
  try{env=environment?await environment({x,y,z}):null;}catch(e){console.warn('Crash environment:',e.message);}
  const at=now();
  // The sequence number is given only when the record is published (below): the damage and environment are
  // worked out asynchronously, and a client polling meanwhile must not be told a sequence whose record is not
  // in the list yet (it would skip the explosion for good and see only the damage).
  const ev={seq:0,id:randomBytes(6).toString('hex'),seed:randomBytes(4).readUInt32LE(0),at,
   x:r2(x),y:r2(y),z:r2(z),vx:r2(vx),vy:r2(vy),vz:r2(vz),kind,env:env||{boxes:[],trees:[],ground:'grass'}};
  // What the blast does to the buildings around it (the charge follows from the explosion's size).
  if(blast){
   try{ev.damage=await blast({x,y:y+.8,z},blastCharge(ev));}catch(e){console.warn('Crash damage:',e.message);ev.damage=[];}
   for(const d of ev.damage||[]){buildings.set(d.bid,{bid:d.bid,asset:d.asset,state:d.state,seq:++damageSeq});}
   // The fireball and smoke fill what the blast opened: the environment after the damage. What the aircraft
   // struck is still the surface before it (impact: the boxes before the blast near the point).
   if(ev.damage?.some(d=>d.failed?.length)&&environment){
    try{const after=await environment({x,y,z});
     const impact=ev.env.boxes.filter(b=>Math.hypot(b[0]-x,b[2]-z)<Math.hypot(b[3],b[5])+6);
     ev.env={...after,impact};}catch(e){console.warn('Crash environment after damage:',e.message);}
   }
  }
  ev.seq=++seq;list.push(ev);prune(now());return ev;
 }
 // Records newer than the client's sequence, each with its age in ms (clients keep their own clock).
 function since(clientSeq=-1){
  const t=now();prune(t);
  const known=Number.isSafeInteger(clientSeq)?clientSeq:-1;
  // A restarted server starts again at 1: a client ahead of it gets the full list.
  const from=known>seq?-1:known;
  return {crashSeq:seq,crashes:list.filter(e=>e.seq>from).map(({at,...e})=>({...e,age:t-at}))};
 }
 // Damaged buildings changed after the client's damage sequence (their final states, for buildings the
 // client did not see fall).
 function damageSince(clientSeq=-1){
  restoreIfDue(now());
  const known=Number.isSafeInteger(clientSeq)&&clientSeq<=damageSeq?clientSeq:-1;
  const out=[];for(const b of buildings.values())if(b.seq>known)out.push({bid:b.bid,asset:b.asset,state:b.state});
  return {damageSeq,damageEpoch,damage:out};
 }
 return {record,since,damageSince,get size(){return list.length;}};
}
