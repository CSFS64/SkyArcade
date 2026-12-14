import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {villageForTile} from '../public/countryside-layout.mjs';
import {auditVillage} from '../scripts/placement-audit.mjs';
// No settlement detail may overlap where it must not: houses and fences, cars and trees, poles and gateways,
// gas supports and roads, trunks and pavements, neighbouring eaves (scripts/placement-audit.mjs).
test('settlements have no overlapping buildings, fences, cars, props, poles, pipes or trees',()=>{
 const world=JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url),'utf8'));
 const types=new Set(),bad=[];let n=0;
 for(let tz=-5;tz<=5;tz++)for(let tx=-5;tx<=5;tx++){const v=villageForTile(world,tx,tz);if(!v)continue;n++;types.add(v.type);
  for(const b of auditVillage(world,v).bad)bad.push(`${v.type} ${tx},${tz}: ${b.a} × ${b.b} at ${b.x},${b.z}`);}
 assert.ok(n>=30&&types.size===4,`${n} settlements of ${[...types]}`);
 assert.deepEqual(bad.slice(0,12),[],bad.length+' overlaps');
});
