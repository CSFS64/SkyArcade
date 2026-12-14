// Casual game end conditions, separate from avatar write validation.
export function gameEnd(p,inside,ground){
 if(!p||!['x','y','z','qx','qy','qz','qw'].every(k=>Number.isFinite(p[k]))||Math.abs(Math.hypot(p.qx,p.qy,p.qz,p.qw)-1)>=.02)return 'simulation_error';
 if(!inside)return 'world_boundary';
 if(p.y<=Math.max(0,ground))return 'ground_contact';
 return null;
}
export const gameEndMessage=Object.freeze({ground_contact:'Ground contact',scenery_contact:'Scenery contact',world_boundary:'Map boundary reached',simulation_error:'Simulation stopped'});
// Local game-over presentation timing (not a communications model).
export const endScreenTiming=Object.freeze({message:3000,menuAfterNotice:5000});
export function endCountdown(elapsed){return Math.max(0,Math.ceil((endScreenTiming.menuAfterNotice-Math.max(0,elapsed))/1000));}

// Save the next-flight spawn immediately on ground contact; preserve the last
// displayed pose in the live flight entry for the end screen.
export function isCrash(reason){
 return reason==='ground_contact'||reason==='scenery_contact';
}
export function spawnAfterGroundContact(reason,spawn){
 return isCrash(reason)?{x:spawn.x,y:spawn.y,z:spawn.z,qx:0,qy:0,qz:0,qw:1}:null;
}
