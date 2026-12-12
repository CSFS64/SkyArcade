import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ROAD_FILES,ROAD_SURFACES,roadVisual} from '../public/road-art.mjs';
import {extractMaps} from '../scripts/road-zip.mjs';
test('six road asset sets include 19 distinct maps',()=>{
 assert.equal(ROAD_SURFACES.length,6);assert.equal(new Set(ROAD_FILES.map(f=>f.path)).size,19);
 assert.ok(ROAD_FILES.some(f=>f.path==='surfaces/roadDamage-opacity.jpg'));
 assert.equal(roadVisual(0,.1),'roadHighway');assert.equal(roadVisual(0,.6),'roadClean');assert.equal(roadVisual(0,.9),'roadWorn');
 assert.equal(roadVisual(1/3,.2),'roadConcrete');assert.equal(roadVisual(1/3,.9),'roadCracked');assert.equal(roadVisual(2/3,.1),'gravel');
});
test('archive reader rejects invalid archives',()=>assert.throws(()=>extractMaps(Buffer.from('not a zip'),'Road007',['Color'])));
