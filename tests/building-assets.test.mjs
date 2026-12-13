import test from 'node:test';
import assert from 'node:assert/strict';
import {BUILDING_ASSETS,buildingURL,chooseBuilding,buildingScale,batchBuildingParts} from '../public/building-assets.mjs';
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

test('static building batching preserves material, world bounds, UVs and triangle count',async()=>{
 const THREE=await import('three'),{mergeGeometries}=await import('three/addons/utils/BufferGeometryUtils.js');
 const a=new THREE.MeshStandardMaterial(),b=new THREE.MeshStandardMaterial(),glass=new THREE.MeshStandardMaterial({transparent:true,opacity:.5});
 const geom=new THREE.BoxGeometry(2,3,4),part=(material,x)=>({geometry:geom,material,matrix:new THREE.Matrix4().makeTranslation(x,2,0)});
 const source=[part(a,-3),part(a,3),part(b,0),part(glass,1),part(glass,2)];
 const result=batchBuildingParts(source,mergeGeometries);
 assert.equal(result.length,4);
 const merged=result.find(p=>p.material===a);
 assert.equal(merged.geometry.index.count,2*geom.index.count);
 assert.equal(merged.geometry.attributes.uv.count,2*geom.attributes.uv.count);
 assert.ok(merged.matrix.equals(new THREE.Matrix4()));
 assert.equal(merged.geometry.boundingBox.min.x,-4);
 assert.equal(merged.geometry.boundingBox.max.x,4);
 assert.equal(merged.geometry.boundingBox.min.y,.5);
 assert.equal(merged.geometry.boundingBox.max.y,3.5);
 assert.equal(result.filter(p=>p.material===glass).length,2);
 assert.equal(geom.attributes.position.getY(0),1.5);
 merged.geometry.dispose();geom.dispose();a.dispose();b.dispose();glass.dispose();
});
test('building batching leaves partial ranges, incompatible attributes and mirrored transforms alone',async()=>{
 const THREE=await import('three'),{mergeGeometries}=await import('three/addons/utils/BufferGeometryUtils.js');
 const mat=new THREE.MeshStandardMaterial(),g=new THREE.BoxGeometry(),partial=g.clone(),different=g.clone();
 partial.setDrawRange(0,6);different.deleteAttribute('uv');
 const parts=[{geometry:g,material:mat,matrix:new THREE.Matrix4()},{geometry:partial,material:mat,matrix:new THREE.Matrix4()},{geometry:different,material:mat,matrix:new THREE.Matrix4()},{geometry:g,material:mat,matrix:new THREE.Matrix4().makeScale(-1,1,1)}];
 const result=batchBuildingParts(parts,mergeGeometries);assert.equal(result.length,4);for(const p of parts)assert.ok(result.includes(p));g.dispose();partial.dispose();different.dispose();mat.dispose();
});

test('bakePartMatrices moves part transforms into geometry and keeps mirrored parts',async()=>{
 const THREE=await import('three');const {bakePartMatrices}=await import('../public/building-assets.mjs');
 const g=new THREE.BoxGeometry(1,1,1),m=new THREE.Matrix4().makeTranslation(5,0,0),identity=new THREE.Matrix4(),mirror=new THREE.Matrix4().makeScale(-1,1,1);
 const [a,b,c]=bakePartMatrices([{geometry:g,material:1,matrix:m},{geometry:g,material:2,matrix:identity},{geometry:g,material:3,matrix:mirror}]);
 assert.notEqual(a.geometry,g);assert.ok(a.matrix.equals(identity));a.geometry.computeBoundingBox();assert.equal(a.geometry.boundingBox.min.x,4.5);
 assert.equal(b.geometry,g);assert.equal(c.geometry,g);assert.ok(c.matrix.equals(mirror));
 g.computeBoundingBox();assert.equal(g.boundingBox.min.x,-.5);
});
