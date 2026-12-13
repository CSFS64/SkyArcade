// Artistic video-quality controller for fictional scenery. No radio, hardware, network or geolocation inputs.
const clamp01=n=>Math.min(1,Math.max(0,n));
function sceneInputs(world,groundAt,station,p,flight){
 // Game-only scenery categories; the fictional map's tile size defines the artistic scale.
 const tile=Math.max(1,world.tileSize||1000);
 const radial=clamp01(Math.hypot(p.x-station.x,p.z-station.z)/(tile*5));
 const localGround=groundAt(p.x,p.z),clearance=clamp01((p.y-localGround)/(tile*.3));
 // Coarse visual masking category in fictional terrain, not a communication calculation.
 let hidden=0;
 for(let i=1;i<=5;i++){
  const t=i/6,x=station.x+(p.x-station.x)*t,z=station.z+(p.z-station.z)*t;
  if(groundAt(x,z)>station.y+(p.y-station.y)*t)hidden++;
 }
 const masking=hidden/5;
 const attitude=clamp01((Math.abs(flight.bank||0)+Math.abs(flight.pitch||0))/Math.PI);
 // Speed contributes to presentation complexity only, not the fictional link category.
 const motion=clamp01(Math.abs(flight.speed||0)/Math.max(1,tile*.05));
 return {radial,clearance,masking,attitude,motion};
}
function qualityTarget(s){
 return clamp01(1-(.53*s.radial+.20*(1-s.clearance)*s.radial+.50*s.masking+.10*s.attitude));
}
function videoParameters(base,q,motion){
 const damage=1-q,stress=damage*damage;
 const mix=(a,b,t)=>a+(b-a)*t;
 return {bitrate:Math.max(.25,base.bitrate*(1-.78*stress)*(1-.12*motion*damage)),delay:Math.round(Math.min(400,base.delay+300*stress)),freeze:Math.round(mix(0,Math.min(100,base.freeze+90),stress)),blocks:Math.round(mix(0,Math.min(100,base.blocks*2),damage)),burst:Math.round(mix(200,Math.min(4000,base.burst*2),damage)),heal:Math.round(mix(100,Math.max(0,base.heal-30),damage)),quality:q};
}
export function createGameVideoQuality(world,groundAt){
 // Ground station: the ground point below where the current flight spawned (sent by the server at
 // every takeoff); the map's spawn until the first flight starts.
 const at=(x,z)=>Object.freeze({x,z,y:groundAt(x,z)});
 let station=at(world.spawn.x,world.spawn.z),last=null,q=1,inputs=null;
 return {get station(){return station;},setStation(s){if(Number.isFinite(s?.x)&&Number.isFinite(s?.z)){station=at(s.x,s.z);last=null;}},reset(){last=null;q=1;inputs=null},sample(now,p,flight,base){
  if(last===null||now-last>=200){
   const current=sceneInputs(world,groundAt,station,p,flight),target=qualityTarget(current);
   if(last===null)q=target;else q+=(target-q)*(1-Math.exp(-Math.min(500,Math.max(0,now-last))/(target<q?600:1100)));
   last=now;inputs=current;
  }
  return {...videoParameters(base,q,inputs.motion),scene:inputs};
 }};
}
