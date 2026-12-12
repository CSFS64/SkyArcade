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
