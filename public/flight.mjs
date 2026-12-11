// Fictional recreational game motion. No real aircraft calibration or flight-control model.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const approach=(v,to,dt,t)=>v+(to-v)*(1-Math.exp(-dt/t));
const angle=(v)=>Math.atan2(Math.sin(v),Math.cos(v));
export function createFlight(pitch=0,heading=0,bank=0){return {pitch,heading,bank,track:heading,speed:65,power:.53,climb:0,pitchRate:0,bankRate:0,turnRate:0};}
export function advanceFlight(s,controls,dt){
 dt=clamp(dt,0,.08);
 const pitchInput=clamp(controls.pitch||0,-1,1),bankInput=clamp(controls.bank||0,-1,1),turnInput=clamp(controls.turn||0,-1,1),powerInput=clamp(controls.power||0,-1,1);
 s.power=clamp(s.power+powerInput*dt*.36,0,1);
 const speedTarget=30+78*s.power-12*Math.max(0,Math.sin(s.pitch))+8*Math.max(0,-Math.sin(s.pitch))-5*Math.abs(Math.sin(s.bank));
 s.speed=approach(s.speed,speedTarget,dt,3.5);
 const response=.40+.60*clamp((s.speed-25)/50,0,1);
 s.pitchRate=approach(s.pitchRate,pitchInput*.54*response,dt,.23);
 s.bankRate=approach(s.bankRate,bankInput*.95*response,dt,.28);
 s.pitch=clamp(s.pitch+s.pitchRate*dt,-.62,.62);
 s.bank=clamp(s.bank+s.bankRate*dt,-1.03,1.03);
 if(Math.abs(bankInput)<.01)s.bank=approach(s.bank,0,dt,3.2);
 if(controls.level){s.pitch=approach(s.pitch,0,dt,.45);s.bank=approach(s.bank,0,dt,.45);}
 s.turnRate=approach(s.turnRate,(Math.sin(s.bank)*.32+turnInput*.19)*response,dt,.38);
 s.heading=angle(s.heading+s.turnRate*dt);
 s.track=angle(s.track+angle(s.heading-s.track)*(1-Math.exp(-dt/1.15)));
 const sink=14*(1-clamp((s.speed-30)/18,0,1));
 const desiredClimb=s.speed*Math.sin(s.pitch)*.70-sink-3*Math.abs(Math.sin(s.bank));
 s.climb=approach(s.climb,desiredClimb,dt,1.35);
 const horizontal=Math.sqrt(Math.max(0,s.speed*s.speed-Math.min(s.speed*.75,Math.abs(s.climb))**2));
 return {dx:-Math.sin(s.track)*horizontal*dt,dy:s.climb*dt,dz:-Math.cos(s.track)*horizontal*dt};
}
