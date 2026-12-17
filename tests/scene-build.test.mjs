import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {buildTerrainData,buildForestData,forestLists,sceneTransfers} from '../public/scene-build.mjs';import {tileMesh} from '../public/world-pack.mjs';import {makeGpuProfiler} from '../public/render-profiler.mjs';
test('worker routes and transfer buffers are wired without changing forest density',()=>{const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');const s=read('public/scene-build.mjs'),stream=read('public/stream-terrain.mjs');assert.match(s,/density=\[.95,.95,.85\]/);assert.match(s,/shadowCount=t.lod<=1/);assert.match(stream,/buildData\('forest',t,mask\)/);assert.match(stream,/buildData\('terrain',t\)/);assert.match(read('server.mjs'),/\/scene-build-worker.mjs/);assert.match(read('public/scene-build-worker.mjs'),/sceneTransfers\(m.kind,data\)/);const data={positions:new Float32Array(3),indices:new Uint16Array(3)};assert.deepEqual(sceneTransfers('terrain',data),[data.positions.buffer,data.indices.buffer]);});
test('GPU profiling is optional and never waits on a pending query',()=>{const p=makeGpuProfiler({getExtension:()=>null});p.begin();p.end();p.poll();assert.equal(p.report().supported,false);const deleted=[],results=[];let available=false;const gl={QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,getExtension:()=>({GPU_DISJOINT_EXT:3,TIME_ELAPSED_EXT:4}),isContextLost:()=>false,getParameter:()=>false,createQuery:()=>({}),beginQuery(){},endQuery(){},deleteQuery:q=>deleted.push(q),getQueryParameter:(_q,k)=>k===1?available:2500000};const g=makeGpuProfiler(gl,(n,ms)=>results.push([n,ms]));g.begin();g.end();g.poll();assert.equal(g.report().pending,1);available=true;g.poll();assert.deepEqual(results,[['gpuRender',2.5]]);assert.equal(deleted.length,1);});

test('terrain buffers preserve every original vertex and index at all three LODs',()=>{const p=JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url),'utf8'));for(const lod of [0,1,2]){const t={x:1,z:1,lod},original=tileMesh(p,t.x,t.z,t.lod),built=buildTerrainData(p,t);for(const key of ['positions','normals','colors','uv'])assert.deepEqual(built[key],new Float32Array(original[key]));assert.deepEqual(Array.from(built.indices),original.indices);}});
// The reference tile has 170 garden broadleaves and 8 garden birches
// at every LOD. Keep a separate baseline for the surrounding forest.
test('forest data keeps deterministic counts, positions, rotations and shadow budgets',()=>{
 const p=JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url),'utf8'));
 const gardens=[170,0,0,8];
 for(const expected of [
  {lod:0,wild:[4453,3138,0,1717],shadow:[1541,1569,0,1725]},
  {lod:1,wild:[2211,1573,0,839],shadow:[794,787,0,424]},
  {lod:2,wild:[989,699,0,346],shadow:[0,0,0,0]}
 ]){
  const tile={x:1,z:1,lod:expected.lod},built=buildForestData(p,tile);
  assert.deepEqual(built.map(e=>e.list.filter(q=>q.height==null).length),expected.wild);
  assert.deepEqual(built.map(e=>e.list.filter(q=>q.height!=null).length),gardens);
  assert.deepEqual(built.map(e=>e.shadows.length/16),expected.shadow);
  assert.deepEqual(built.map(e=>e.list),forestLists(p,tile));
  for(const e of built){
   assert.equal(e.matrices.length,e.list.length*16);
   for(let i=0;i<e.list.length;i++){
    const q=e.list[i],a=e.matrices.subarray(i*16,i*16+16),h=q.height??(10+q.r*9);
    assert.equal(a[12],Math.fround(q.x));
    assert.equal(a[13],Math.fround(q.y));
    assert.equal(a[14],Math.fround(q.z));
    assert.ok(Math.abs(a[0]-h*Math.cos(q.s*2*Math.PI))<.00001);
    assert.ok(Math.abs(a[2]+h*Math.sin(q.s*2*Math.PI))<.00001);
    if(tile.lod<2&&i%e.shadowStep===0){
     const j=i/e.shadowStep*16;
     assert.equal(e.shadows[j+12],a[12]);
     assert.equal(e.shadows[j+14],a[14]);
    }
   }
  }
 }
});
