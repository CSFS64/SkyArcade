import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {groundGrants} from '../ground-station.mjs';
import {mapBounds,mapWorld,mapTile,mapColor,validDraft,routeLength} from '../public/ground-map.mjs';
const world=JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url)));
test('one-time pairing and separate expiring read-only grants',()=>{
 const g=groundGrants(),c=g.issue('pilot-a',0),t=g.redeem(c,1);assert.ok(t);assert.equal(g.redeem(c,2),null);assert.equal(g.playerFor(t,3),'pilot-a');assert.equal(g.playerFor('bad',3),null);assert.equal(g.playerFor(t,12*3600000+2),null);const expired=g.issue('pilot-b',0);assert.equal(g.redeem(expired,90001),null);
});
test('fictional map uses the world bounds and same generator',()=>{
 const b=mapBounds(world);assert.equal(b.maxX-b.minX,50000);assert.equal(b.maxZ-b.minZ,50000);assert.deepEqual(mapWorld(b,0,0,100,100),{x:b.minX,z:b.minZ});assert.ok(mapColor(world,0,0).every(v=>v>=0&&v<=255));const t=mapTile(world,0,0);assert.deepEqual(t,mapTile(world,0,0));
});
test('route draft uses only in-world points',()=>{
 assert.equal(routeLength([{x:0,z:0},{x:3,z:4}]),5);assert.ok(validDraft(world,[{x:0,z:0}]));assert.equal(validDraft(world,[{x:1e10,z:0}]),false);assert.equal(validDraft(world,Array(129).fill({x:0,z:0})),false);
});
