import {mapName,slantDistance,FLIGHT_HORIZONTAL_FOV} from './public/ground-overlay.mjs';
export const TRAIL_LIMIT=4096;
export function newTrail(id){return {id,epoch:0,points:[],at:-Infinity};}
export function recordTrail(trail,p,now,force=false){
 if(!trail||![p?.x,p?.z,now].every(Number.isFinite))return;
 const last=trail.points.at(-1);
 if(last&&(Math.hypot(last.x-p.x,last.z-p.z)<(force?.1:3)||(!force&&now-trail.at<1000)))return;
 if(trail.points.length>=TRAIL_LIMIT){
  const old=trail.points;trail.points=old.filter((_,i)=>i%2===0||i===old.length-1);trail.epoch++;
 }
 trail.points.push({x:Math.round(p.x*10)/10,z:Math.round(p.z*10)/10});trail.at=now;
}
export function trailUpdate(trail,query){
 if(!trail)return null;
 const count=Number(query?.get('trailCount')),epoch=query?.get('trailEpoch'),id=query?.get('trailId');
 const valid=id===trail.id&&epoch===String(trail.epoch)&&Number.isSafeInteger(count)&&count>=0&&count<=trail.points.length;
 const from=valid?count:0;
 return {id:trail.id,epoch:trail.epoch,from,count:trail.points.length,points:trail.points.slice(from)};
}
function marker(id,e){
 const p=e?.state;
 if(!p||![p.x,p.y,p.z,p.heading].every(Number.isFinite))return null;
 return {id,name:mapName(e.player?.name),x:p.x,y:p.y,z:p.z,heading:p.heading};
}
// Public marker snapshot comes only from currently running, server-owned simulations.
// Never expose player tokens, other players' stations, trails or camera orientation.
export function otherAircraft(flights,ownId,now,timeout){
 const out=[];
 for(const [id,e] of flights){if(id===ownId||e.ended||e.initializing||!Number.isFinite(e.contact)||now-e.contact>timeout)continue;const p=marker(id,e);if(p)out.push(p);}
 return out;
}
export function groundSnapshot({flights,stations,id,now,timeout,elevation,query}){
 const e=flights.get(id),v=e?.state??null,s=stations.get(id)??null;
 const own=marker(id,e);
 return {name:mapName(e?.player?.name),status:e?.ended?'ended':!v?'idle':e.held?'held':'active',
 state:own?{...own,qx:v.qx,qy:v.qy,qz:v.qz,qw:v.qw}:null,
 station:s,agl:v?v.y-elevation(v.x,v.z):null,distance:slantDistance(v,s),horizontalFov:FLIGHT_HORIZONTAL_FOV,
 trail:trailUpdate(e?.trail,query),aircraft:otherAircraft(flights,id,now,timeout)};
}
