import test from 'node:test';
import assert from 'node:assert/strict';
import {FAMILIES,FACADE_TEXTURES,originalVariant,selectVisual,visualFamily,surfaceUV,materialRepeat,facadeAmbient,edgeBlend,visualSkirt,ART_MAP_MEDIANS,srgbToLinear,mappedTint,mapReference} from '../public/village-visual.mjs';
test('original visual families and compound silhouettes are distinct and stable',()=>{
 const variants=new Set();for(let f=0;f<FAMILIES.length;f++)for(let i=0;i<6;i++)for(const c of [false,true]){
  const a=originalVariant(f,i,c);assert.deepEqual(a,originalVariant(f,i,c));assert.equal(a.compound,c);assert.ok(a.wallH>0&&a.roofH>0);variants.add(JSON.stringify(a));
 }assert.equal(variants.size,48);assert.equal(Object.keys(FACADE_TEXTURES).length,4);
});
test('coherent scene art retains original models and varies authored silhouettes',()=>{
 const families=new Set(),variants=new Set();let imported=0,same=0,total=0;
 for(let i=0;i<100;i++){const family=visualFamily(47183,i,0);families.add(family);for(let j=0;j<20;j++){const home={kind:'house',assetId:j%3===0?'farm-house':'brick-house',roof:j/20};const a=selectVisual(family,home,47183);if(a){same+=a.family===family;total++;variants.add(JSON.stringify(a));}else imported++;}}
 assert.ok(same/total>.5&&same<total,'most houses follow the village family, some differ');assert.equal(families.size,4);assert.ok(variants.size>20);assert.ok(imported>0);assert.equal(selectVisual(0,{kind:'apartment'},1),null);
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
   assert.ok(a.parts.length>2&&a.parts.length<12);assert.ok(a.baseRects.length>=1&&a.baseRects.length<=5);
   assert.ok([a.size.x,a.size.y,a.size.z].every(n=>Number.isFinite(n)&&n>0));
   assert.ok(a.size.x<26&&a.size.z<21&&a.size.y<10);
   const triangles=parts=>parts.reduce((n,p)=>n+(p.geometry.index?.count??p.geometry.attributes.position.count)/3,0);
   assert.ok(triangles(a.lodParts)<triangles(a.parts));
   for(const p of [...a.parts,...a.lodParts]){
    geometries.add(p.geometry);materials.add(p.material);
    assert.ok(p.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(p.geometry.attributes.normal.array.every(Number.isFinite));
    assert.ok(p.geometry.attributes.uv.array.every(Number.isFinite));
    assert.equal(p.geometry.attributes.color.count,p.geometry.attributes.position.count);assert.ok(p.geometry.attributes.color.array.every(v=>v>=.69&&v<=1));
    p.geometry.computeBoundingBox();assert.ok(p.geometry.boundingBox.min.y>=-1e-5);
    const pos=p.geometry.attributes.position.array;for(let i=0;i<pos.length;i+=9){const ax=pos[i+3]-pos[i],ay=pos[i+4]-pos[i+1],az=pos[i+5]-pos[i+2],bx=pos[i+6]-pos[i],by=pos[i+7]-pos[i+1],bz=pos[i+8]-pos[i+2];assert.ok(Math.hypot(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx)>1e-9,'degenerate triangle');}
   }
  }
 }finally{for(const g of geometries)g.dispose();for(const m of materials)m.dispose();}
});

test('facade UV repeat is metric and independent of roof triangle orientation',()=>{
 assert.deepEqual(surfaceUV([3,2,4],[1,2,1],[1,0,0],[0,0,1],2,3),[1,1]);
 assert.deepEqual(materialRepeat('tileRoof'),[1.5,1.5]);
 for(let f=0;f<4;f++)for(let i=0;i<6;i++){const s=originalVariant(f,i);assert.ok(s.facadeTone>=.88&&s.facadeTone<=1);assert.ok(s.eaveDepth>=.1&&s.eaveDepth<=.18);}
});

test('facade base shading is restrained and reaches neutral albedo above base',()=>{assert.equal(facadeAmbient(-1,3),.79);assert.equal(facadeAmbient(0,3),.79);assert.equal(facadeAmbient(.65,3),1);assert.ok(facadeAmbient(.3,3)> .79&&facadeAmbient(.3,3)<1);});

test('existing surface overlay fades at its edges without changing its geometry',()=>{assert.equal(edgeBlend(0,10,4),1);assert.equal(edgeBlend(2,10,4),0);assert.equal(edgeBlend(0,0,4),0);assert.ok(edgeBlend(1.7,10,4)>.4&&edgeBlend(1.7,10,4)<.6);});
test('visual footing strip follows sampled ground and leaves each structure footprint separate',()=>{const r={x:3,z:7,w:8,d:4},m=visualSkirt(r,5,(x,z)=>x*.15+z*.1,(x,z)=>({x,z}));assert.ok(m.vertices.length>24);assert.equal(m.uv.length,m.vertices.length/3*2);assert.ok(m.indices.every(i=>i>=0&&i<m.vertices.length/3));/* the last four vertices are the top cap */for(let i=m.vertices.length-12;i<m.vertices.length;i+=3)assert.equal(m.vertices[i+1],5);for(let i=0;i<m.vertices.length-12;i+=6){assert.equal(m.vertices[i+1],5);assert.ok(m.vertices[i+4]<5);assert.equal(m.vertices[i],m.vertices[i+3]);assert.equal(m.vertices[i+2],m.vertices[i+5]);}});

test('supplied color maps use linear reference luminance and restrained material tint',()=>{
 assert.equal(srgbToLinear(0),0);assert.equal(srgbToLinear(1),1);assert.ok(Math.abs(srgbToLinear(.5)-.21404114)<1e-6);
 for(const k of Object.keys(ART_MAP_MEDIANS)){assert.ok(mapReference(k)>0&&mapReference(k)<1);}
 assert.ok(mapReference('asphalt')<mapReference('concrete'));assert.ok(mapReference('wood')<mapReference('plaster'));
 assert.deepEqual(mappedTint(0xffffff,true),[1,1,1]);assert.deepEqual(mappedTint(0x000000,false),[0,0,0]);
 assert.ok(mappedTint(0x998877,true).every(v=>v>=.72&&v<=1));
});

test('Blender village kit: every variant loads from the glb with real geometry, anchors and footprints',async()=>{
 const {readFileSync}=await import('node:fs');
 const THREE=await import('three'),{GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js'),{MeshoptDecoder}=await import('three/addons/libs/meshopt_decoder.module.js');
 await MeshoptDecoder.ready;
 const file=readFileSync(new URL('../public/assets/models/village-kit/village-kit.glb',import.meta.url));
 const gltf=await new Promise((ok,fail)=>new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'',ok,fail));
 gltf.scene.updateMatrixWorld(true);
 const source=readFileSync(new URL('../public/village-original-art.mjs',import.meta.url),'utf8')
  .replace("'/vendor/three.module.js'",JSON.stringify(import.meta.resolve('three')))
  .replace("'/vendor/addons/utils/BufferGeometryUtils.js'",JSON.stringify(import.meta.resolve('three/addons/utils/BufferGeometryUtils.js')))
  .replace("'./village-visual.mjs'",JSON.stringify(new URL('../public/village-visual.mjs',import.meta.url).href));
 const {makeOriginalVillageArt}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const library=makeOriginalVillageArt({},gltf.scene);assert.equal(library.assets.size,48);
 const tris=parts=>parts.reduce((n,p)=>n+p.geometry.index.count/3,0);
 for(const a of library.assets.values()){
  assert.equal(a.kit,true,a.id+' from the kit');
  assert.ok(a.size.x>8&&a.size.x<27&&a.size.z>6&&a.size.z<22&&a.size.y>3&&a.size.y<11,a.id+' size '+a.size.toArray());
  assert.ok(tris(a.parts)>2500&&tris(a.parts)<32000,a.id+' near budget (bevelled edges)');assert.ok(tris(a.lodParts)<400,a.id+' far budget');
  assert.ok(a.baseRects.length>=1&&a.baseRects.length<=6);assert.ok(a.parts.length<=9,a.id+' draw calls '+a.parts.length);
  for(const r of a.baseRects)assert.ok([r.x,r.z,r.w,r.d].every(Number.isFinite)&&r.w>0&&r.d>0&&Math.abs(r.x)<a.size.x/2+.5&&Math.abs(r.z)<a.size.z/2+.5);
  const f=a.anchors.front;assert.ok(f.x1>f.x0&&f.eave>2&&f.eave<a.size.y&&f.z<0,a.id+' front anchor');
  for(const p of [...a.parts,...a.lodParts]){
   const g=p.geometry;assert.ok(g.attributes.position.array.every(Number.isFinite)&&g.attributes.uv.array.every(Number.isFinite));
   assert.ok(g.attributes.color.array.every(v=>v>.005&&v<=1.0001),'baked occlusion × detail colour in range');
   g.computeBoundingBox();assert.ok(g.boundingBox.min.y>=-1e-3);
  }
 }
 // Without the kit, the procedural houses remain.
 assert.equal([...makeOriginalVillageArt({}).assets.values()].some(a=>a.kit),false);
});

test('Blender kit settlement buildings: catalogue sizes, footprints, per-asset materials, draw budget',async()=>{
 const {readFileSync}=await import('node:fs');
 const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js'),{MeshoptDecoder}=await import('three/addons/libs/meshopt_decoder.module.js');
 const {SETTLEMENT_ASSETS}=await import('../public/settlement-catalog.mjs');
 await MeshoptDecoder.ready;
 const file=readFileSync(new URL('../public/assets/models/village-kit/village-kit.glb',import.meta.url));
 const gltf=await new Promise((ok,fail)=>new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'',ok,fail));
 gltf.scene.updateMatrixWorld(true);
 const source=readFileSync(new URL('../public/settlement-art.mjs',import.meta.url),'utf8')
  .replace("'/vendor/three.module.js'",JSON.stringify(import.meta.resolve('three')))
  .replace("'/vendor/addons/utils/BufferGeometryUtils.js'",JSON.stringify(import.meta.resolve('three/addons/utils/BufferGeometryUtils.js')))
  .replace("'./settlement-catalog.mjs'",JSON.stringify(new URL('../public/settlement-catalog.mjs',import.meta.url).href))
  .replace("'./village-visual.mjs'",JSON.stringify(new URL('../public/village-visual.mjs',import.meta.url).href));
 const {makeSettlementArt}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const lib=makeSettlementArt({},gltf.scene),kitIds=SETTLEMENT_ASSETS.map(a=>a.id); // every settlement building is Blender-built now
 const owned=new Set();
 for(const spec of SETTLEMENT_ASSETS){
  const a=lib.get(spec.id);assert.ok(a,spec.id);assert.equal(!!a.kit,kitIds.includes(spec.id),spec.id+' source');
  if(!a.kit)continue;
  assert.ok(Math.abs(a.size.x-spec.width)<Math.max(2.5,spec.width*.1),spec.id+' width '+a.size.x);
  assert.ok(a.size.z<spec.depth*1.35+2&&a.size.z>spec.depth*.6,spec.id+' depth '+a.size.z);
  assert.ok(Math.abs(a.size.y-spec.height)<spec.height*.25+1.6,spec.id+' height '+a.size.y);
  assert.ok(a.parts.length<=9&&a.lodParts.length>0&&a.baseRects.length>0,spec.id+' parts '+a.parts.length);
  assert.ok(a.anchors?.front&&a.anchors.front.x1>a.anchors.front.x0,spec.id+' front anchor');
  for(const r of a.baseRects)assert.ok([r.x,r.z,r.w,r.d].every(Number.isFinite)&&r.w>0&&r.d>0);
  for(const p of [...a.parts,...a.lodParts]){
   for(const k of ['position','normal','uv','color'])assert.ok(p.geometry.attributes[k].array.every(Number.isFinite),spec.id+' '+k);
   assert.ok(typeof p.material.userData.thermalRole==='string');
  }
  const min=Math.min(...a.parts.map(p=>(p.geometry.computeBoundingBox(),p.geometry.boundingBox.min.y)));assert.ok(min>-.01&&min<.05,spec.id+' ground '+min);
  for(const m of new Set([...a.parts,...a.lodParts].map(p=>p.material))){assert.ok(!owned.has(m),'materials are per asset');owned.add(m);}
 }
});
