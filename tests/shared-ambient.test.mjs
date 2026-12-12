import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSharedAmbient,AMBIENT_TICK_MS,AMBIENT_MAX_CARS} from '../shared-ambient.mjs';
const world={generator:'fictional-rolling-v1',seed:47183,tileSize:2000,bounds:{minX:-4,maxX:4,minZ:-4,maxZ:4},tiles:{},edits:[],spawn:{x:2000,z:2000,y:350}};
test('shared scene sends the same state to two nearby viewers',()=>{
 const a=makeSharedAmbient(world,['realistic-modern-car']);
 for(let t=0;t<=3000;t+=AMBIENT_TICK_MS)a.advance([{x:2000,z:2000},{x:2000,z:2000}],t);
 const first=a.snapshot(2000,2000),second=a.snapshot(2000,2000);
 assert.deepEqual(first,second);assert.ok(first.cars.length>0);assert.equal(a.snapshot(2000,2000,first.seq),undefined);
 assert.ok(first.cars.every(c=>c[1]==='realistic-modern-car'));assert.ok(a.stats().vehicles<=AMBIENT_MAX_CARS);
});
test('no installed art produces no vehicle state',()=>{
 const a=makeSharedAmbient(world,[]);a.advance([{x:2000,z:2000}],0);assert.equal(a.stats().vehicles,0);assert.deepEqual(a.snapshot(2000,2000).cars,[]);
});
