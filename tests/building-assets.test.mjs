import test from 'node:test';
import assert from 'node:assert/strict';
import {BUILDING_ASSETS,buildingURL,chooseBuilding,buildingScale} from '../public/building-assets.mjs';
import {validateBuildingGLB} from '../scripts/fetch-buildings.mjs';
const glb=g=>{const json=Buffer.from(JSON.stringify(g)),b=Buffer.alloc(20+json.length);b.writeUInt32LE(0x46546c67,0);b.writeUInt32LE(2,4);b.writeUInt32LE(b.length,8);b.writeUInt32LE(json.length,12);b.writeUInt32LE(0x4e4f534a,16);json.copy(b,20);return b;};
test('licensed catalogue is stable, unique and local',()=>{
 assert.equal(BUILDING_ASSETS.length,5);assert.equal(new Set(BUILDING_ASSETS.map(a=>a.uid)).size,5);
 for(const a of BUILDING_ASSETS){assert.match(a.uid,/^[0-9a-f]{32}$/);assert.match(buildingURL(a),/^\/assets\/models\/buildings\/[a-z-]+\.glb$/);}
 assert.equal(chooseBuilding(BUILDING_ASSETS,'house',0).id,'brick-house');
 assert.equal(chooseBuilding(BUILDING_ASSETS,'apartment',1).id,'apartment-block');
 assert.equal(chooseBuilding([], 'house',.5),null);
});
test('only self-contained GLB meshes are accepted',()=>{
 const g={asset:{version:'2.0'},meshes:[{}]};assert.deepEqual(validateBuildingGLB(glb(g)),g);
 assert.throws(()=>validateBuildingGLB(Buffer.from('invalid')));
 assert.throws(()=>validateBuildingGLB(glb({...g,images:[{uri:'https://example.org/image.png'}]})));
 assert.throws(()=>validateBuildingGLB(glb({...g,extensionsRequired:['KHR_draco_mesh_compression']})));
});

test('fixed asset dimensions preserve original proportions across lots',()=>{const a=BUILDING_ASSETS[0];assert.equal(buildingScale(a,{x:24,y:10,z:18}),.5);assert.equal(buildingScale(a,{x:18,y:10,z:24}),.5);assert.throws(()=>buildingScale(a,{x:0,y:10,z:24}));});
