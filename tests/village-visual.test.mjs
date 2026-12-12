import test from 'node:test';
import assert from 'node:assert/strict';
import {FAMILIES,FACADE_TEXTURES,originalVariant,selectVisual,visualFamily} from '../public/village-visual.mjs';
test('original visual families and compound silhouettes are distinct and stable',()=>{
 const variants=new Set();for(let f=0;f<FAMILIES.length;f++)for(let i=0;i<6;i++)for(const c of [false,true]){
  const a=originalVariant(f,i,c);assert.deepEqual(a,originalVariant(f,i,c));assert.equal(a.compound,c);assert.ok(a.wallH>0&&a.roofH>0);variants.add(JSON.stringify(a));
 }assert.equal(variants.size,48);assert.equal(Object.keys(FACADE_TEXTURES).length,4);
});
test('coherent scene art retains original models and varies authored silhouettes',()=>{
 const families=new Set(),variants=new Set();let imported=0;
 for(let i=0;i<100;i++){const family=visualFamily(47183,i,0);families.add(family);for(let j=0;j<20;j++){const home={kind:'house',assetId:j%3===0?'farm-house':'brick-house',roof:j/20};const a=selectVisual(family,home,47183);if(a){assert.equal(a.family,family);variants.add(JSON.stringify(a));}else imported++;}}
 assert.equal(families.size,4);assert.ok(variants.size>20);assert.ok(imported>0);assert.equal(selectVisual(0,{kind:'apartment'},1),null);
});

test('authored geometry builds with actual Three.js and has finite bounds and UVs',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../public/village-original-art.mjs',import.meta.url),'utf8')
  .replace("'/vendor/three.module.js'",JSON.stringify(import.meta.resolve('three')))
  .replace("'/vendor/addons/utils/BufferGeometryUtils.js'",JSON.stringify(import.meta.resolve('three/addons/utils/BufferGeometryUtils.js')))
  .replace("'./village-visual.mjs'",JSON.stringify(new URL('../public/village-visual.mjs',import.meta.url).href));
 const {makeOriginalVillageArt}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const library=makeOriginalVillageArt({});assert.equal(library.assets.size,48);
 const geometries=new Set(),materials=new Set();
 try{
  for(const a of library.assets.values()){
   assert.ok(a.parts.length>2&&a.parts.length<12);
   assert.ok([a.size.x,a.size.y,a.size.z].every(n=>Number.isFinite(n)&&n>0));
   assert.ok(a.size.x<26&&a.size.z<21&&a.size.y<8);
   for(const p of a.parts){
    geometries.add(p.geometry);materials.add(p.material);
    assert.ok(p.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(p.geometry.attributes.normal.array.every(Number.isFinite));
    assert.ok(p.geometry.attributes.uv.array.every(Number.isFinite));
    p.geometry.computeBoundingBox();assert.ok(p.geometry.boundingBox.min.y>=-1e-5);
   }
  }
 }finally{for(const g of geometries)g.dispose();for(const m of materials)m.dispose();}
});
