import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GAME_AIRCRAFT,targetGameSpeed,beginGameFlight,gamePose} from '../game-flight-profile.mjs';
test('fictional profile and game cruise endpoints',()=>{
  assert.equal(GAME_AIRCRAFT.nominalMassKg,330);
  assert.deepEqual(GAME_AIRCRAFT.cruiseKmh,[140,180]);
  assert.equal(targetGameSpeed(0.5),140);
  assert.ok(Math.abs(targetGameSpeed(0.65)-160)<1e-8);
  assert.equal(targetGameSpeed(1),180);
});
test('game travel is distinct from unmodified source telemetry',()=>{
  const raw={x:0,z:0,y:400,speed:12,pitch:0,bank:0,heading:0,power:.65};
  const g=beginGameFlight(raw);
  const p=gamePose({...raw,x:2},g,1,.65);
  assert.ok(Math.abs(p.x-160/3.6)<1e-8);
  assert.equal(p.speed,12);
  assert.equal(p.y,400);
  assert.ok(Math.abs(p.gameSpeedKmh-160)<1e-8);
  const stopped=gamePose({...raw,x:2},g,1,0);
  assert.equal(stopped.x,p.x);
  assert.equal(stopped.gameSpeedKmh,0);
});
test('game movement maintains independent per-player state',()=>{
  const a=beginGameFlight({x:0,z:0}), b=beginGameFlight({x:100,z:100});
  gamePose({x:1,z:0,power:.65},a,1);
  assert.equal(b.x,100);
  assert.equal(b.z,100);
});
