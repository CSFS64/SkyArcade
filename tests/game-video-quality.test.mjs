import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameVideoQuality} from '../public/game-video-quality.mjs';
const world={tileSize:1000,spawn:{x:0,y:350,z:0}},base={bitrate:4,delay:60,freeze:3,blocks:40,burst:1500,heal:40};
const near={x:0,y:350,z:0},far={x:5000,y:350,z:0};
test('fictional ground reference is fixed and clean at spawn',()=>{
 const q=createGameVideoQuality(world,()=>0);
 assert.deepEqual(q.station,{x:0,y:0,z:0});
 assert.equal(q.sample(0,near,{},base).blocks,0);
 assert.equal(q.sample(0,near,{},base).quality,1);
 q.sample(200,far,{},base);assert.equal(q.station.x,0);
 q.reset();assert.equal(q.sample(1000,near,{},base).quality,1);
});
test('quality changes gradually and recovers without recreating the controller',()=>{
 const q=createGameVideoQuality(world,()=>0);q.sample(0,near,{},base);
 const a=q.sample(200,far,{},base),b=q.sample(400,far,{},base);
 assert.ok(a.quality<1&&b.quality<a.quality);
 assert.ok(q.sample(600,near,{},base).quality>b.quality);
});
test('fictional scene masking affects artistic preset',()=>{
 const flat=createGameVideoQuality(world,()=>0),hill=createGameVideoQuality(world,x=>x>0&&x<5000?500:0);
 const a=flat.sample(0,far,{},base),b=hill.sample(0,far,{},base);
 assert.ok(b.scene.masking>a.scene.masking);assert.ok(b.quality<a.quality);assert.ok(b.blocks>a.blocks);
});
test('motion modifies encoding budget rather than block probability',()=>{
 const a=createGameVideoQuality(world,()=>0).sample(0,far,{speed:0},base);
 const b=createGameVideoQuality(world,()=>0).sample(0,far,{speed:50},base);
 assert.ok(b.bitrate<a.bitrate);assert.equal(b.blocks,a.blocks);
});

test('ground station follows the spawn of each flight',async()=>{
 const {createGameVideoQuality:make}=await import('../public/game-video-quality.mjs');
 const q=make({tileSize:2000,spawn:{x:0,z:900}},(x,z)=>x/100);
 assert.deepEqual({...q.station},{x:0,z:900,y:0});
 q.setStation({x:5000,z:-300,y:999});assert.deepEqual({...q.station},{x:5000,z:-300,y:50});
 q.setStation(null);q.setStation({x:NaN,z:1});assert.equal(q.station.x,5000);
});
