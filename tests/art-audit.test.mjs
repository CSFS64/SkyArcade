import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {auditAssets,checkJpeg,requiredFiles,inspectMeshMetadata,inspectVehicleUV} from '../scripts/check-art.mjs';
test('asset check refuses empty or non-JPEG files',()=>{
 assert.throws(()=>checkJpeg(Buffer.from('not jpeg')));
 const b=Buffer.alloc(20);b.set([255,216,255],0);b.set([255,217],18);checkJpeg(b);
});
test('asset check reports missing required and optional files independently',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'sky-art-audit-'));
 try{
  const report=await auditAssets(dir);assert.equal(report.pass,false);assert.ok(report.entries.some(e=>e.optional&&!e.ok));assert.equal(report.entries.filter(e=>!e.optional).length,requiredFiles.length);assert.equal(new Set(requiredFiles.map(e=>e.path)).size,requiredFiles.length);
  await mkdir(join(dir,'surfaces'));await writeFile(join(dir,'surfaces/asphalt.jpg'),Buffer.from('invalid'));
  const next=await auditAssets(dir);assert.match(next.entries.find(e=>e.path==='surfaces/asphalt.jpg').error,/JPEG/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('model inspection counts triangle primitives and flags high complexity without treating it as file corruption',()=>{
 const g={accessors:[{count:9},{count:600000}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1},{attributes:{POSITION:0}}]}],materials:[{}]};
 const m=inspectMeshMetadata(g);assert.equal(m.triangles,200003);assert.equal(m.primitives,2);assert.equal(m.materials,1);assert.equal(m.warnings.length,1);
 assert.throws(()=>inspectMeshMetadata({meshes:[{primitives:[{}]}]}),/accessor/);
});
test('external buffer that is shorter than declared is flagged',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'sky-art-audit-'));
 try{const base=join(dir,'models','grass_medium_01');await mkdir(base,{recursive:true});await writeFile(join(base,'data.bin'),Buffer.alloc(4));await writeFile(join(base,'tree.gltf'),JSON.stringify({asset:{version:'2.0'},accessors:[{count:3}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{uri:'data.bin',byteLength:16}]}));
 const result=await auditAssets(dir);assert.match(result.entries.find(e=>e.path==='models/grass_medium_01/tree.gltf').error,/Truncated dependency/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('vehicle audit includes all ten local GLBs and reports unsupported texture coordinates',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'sky-vehicle-audit-'));
 try{
  const report=await auditAssets(dir);assert.equal(report.entries.filter(e=>e.vehicle).length,10);
  const warnings=inspectVehicleUV({materials:[{name:'paint',occlusionTexture:{index:0,texCoord:4},normalTexture:{index:1,texCoord:0,extensions:{KHR_texture_transform:{texCoord:5}}}}]});
  assert.equal(warnings.length,2);assert.match(warnings[0],/UV4.*optional AO/);assert.match(warnings[1],/UV5.*required map/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
