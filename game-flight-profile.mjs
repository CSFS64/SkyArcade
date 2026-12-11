// Fictional game-space pacing only. This is not an aircraft engineering model.
export const GAME_AIRCRAFT = Object.freeze({
  name: 'SkyArcade 330',
  nominalMassKg: 330,
  cruiseKmh: Object.freeze([140, 180]),
  nominalCruiseKmh: 160
});
export function targetGameSpeed(throttle) {
  const t = Math.max(0, Math.min(1, throttle));
  if (t <= 0.5) return 280*t;
  if (t <= 0.8) return 140 + (t-0.5)/0.3*40;
  return 180;
}
export function beginGameFlight(raw) {
  return {rawX:raw.x,rawZ:raw.z,x:raw.x,z:raw.z,pace:GAME_AIRCRAFT.nominalCruiseKmh};
}
export function gamePose(raw, game, seconds=0, throttle=raw.power) {
  const dx=raw.x-game.rawX, dz=raw.z-game.rawZ;
  const distance=Math.hypot(dx,dz);
  let moved=0;
  if(seconds>0) {
    game.pace+=(targetGameSpeed(throttle)-game.pace)*(1-Math.exp(-seconds/2));
    if(distance>1e-8) {
      moved=game.pace/3.6*seconds;
      game.x+=dx/distance*moved;
      game.z+=dz/distance*moved;
    }
  }
  game.rawX=raw.x; game.rawZ=raw.z;
  return {...raw,x:game.x,z:game.z,
    gameSpeedKmh:seconds>0?moved/seconds*3.6:game.pace,
    gameAircraft:GAME_AIRCRAFT};
}
