import test from 'node:test';
import assert from 'node:assert/strict';
import {gameEnd,endScreenTiming} from '../game-end.mjs';
const pose=y=>({x:0,y,z:0,qx:0,qy:0,qz:0,qw:1});
test('low game altitude is not itself an end condition',()=>{assert.equal(gameEnd(pose(1),true,-10),null);assert.equal(gameEnd(pose(102),true,100),null);assert.equal(gameEnd(pose(100),true,100),'ground_contact');assert.equal(gameEnd(pose(0),true,-10),'ground_contact');});
test('game boundary and invalid state are distinct from ground contact',()=>{assert.equal(gameEnd(pose(500),false,0),'world_boundary');assert.equal(gameEnd(pose(NaN),true,0),'simulation_error');assert.equal(gameEnd(pose(1500),true,0),null);assert.ok(endScreenTiming.restart>endScreenTiming.message);});
