import test from 'node:test';
import assert from 'node:assert/strict';
import {gameEnd,endScreenTiming,endCountdown,spawnAfterGroundContact} from '../game-end.mjs';
const pose=y=>({x:0,y,z:0,qx:0,qy:0,qz:0,qw:1});
test('low game altitude is not itself an end condition',()=>{assert.equal(gameEnd(pose(1),true,-10),null);assert.equal(gameEnd(pose(102),true,100),null);assert.equal(gameEnd(pose(100),true,100),'ground_contact');assert.equal(gameEnd(pose(0),true,-10),'ground_contact');});
test('game boundary and invalid state are distinct from ground contact',()=>{assert.equal(gameEnd(pose(500),false,0),'world_boundary');assert.equal(gameEnd(pose(NaN),true,0),'simulation_error');assert.equal(gameEnd(pose(1500),true,0),null);assert.equal(endScreenTiming.message,3000);assert.equal(endScreenTiming.menuAfterNotice,5000);});

test('game-over menu countdown starts at five and reaches zero',()=>{assert.equal(endCountdown(0),5);assert.equal(endCountdown(999),5);assert.equal(endCountdown(1000),4);assert.equal(endCountdown(4999),1);assert.equal(endCountdown(5000),0);assert.equal(endCountdown(9999),0)});

test('ground contact persists map spawn; normal exits and other errors do not reset',()=>{
 const spawn={x:123,y:350,z:-456};assert.deepEqual(spawnAfterGroundContact('ground_contact',spawn),{...spawn,qx:0,qy:0,qz:0,qw:1});
 for(const reason of [null,'world_boundary','simulation_error','leave'])assert.equal(spawnAfterGroundContact(reason,spawn),null);
});
