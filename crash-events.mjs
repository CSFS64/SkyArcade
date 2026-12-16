// Crash sites in the shared world. Every crash leaves one explosion that all clients render from the same
// record: where and how fast the aircraft hit, what it hit, a seed for the shape, and what stands around it
// (environment from the scenery index, so buildings and trees shape the blast identically for everyone).
// The record lives for TTL; clients fast-forward a late-joined explosion from its age.
import {randomBytes} from 'node:crypto';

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

export function makeCrashEvents({environment=null,now=()=>Date.now()}={}){
 const list=[];let seq=0;
 function prune(t){while(list.length&&(t-list[0].at>CRASH_TTL_MS||list.length>MAX))list.shift();}
 async function record({x,y,z,vx=0,vy=-30,vz=0,kind='terrain'}){
  if(![x,y,z,vx,vy,vz].every(Number.isFinite))return null;
  let env=null;
  try{env=environment?await environment({x,y,z}):null;}catch(e){console.warn('Crash environment:',e.message);}
  const at=now();
  const ev={seq:++seq,id:randomBytes(6).toString('hex'),seed:randomBytes(4).readUInt32LE(0),at,
   x:r2(x),y:r2(y),z:r2(z),vx:r2(vx),vy:r2(vy),vz:r2(vz),kind,env:env||{boxes:[],trees:[],ground:'grass'}};
  list.push(ev);prune(at);return ev;
 }
 // Records newer than the client's sequence, each with its age in ms (clients keep their own clock).
 function since(clientSeq=-1){
  const t=now();prune(t);
  const known=Number.isSafeInteger(clientSeq)?clientSeq:-1;
  // A restarted server starts again at 1: a client ahead of it gets the full list.
  const from=known>seq?-1:known;
  return {crashSeq:seq,crashes:list.filter(e=>e.seq>from).map(({at,...e})=>({...e,age:t-at}))};
 }
 return {record,since,get size(){return list.length;}};
}
