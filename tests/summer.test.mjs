import {weatherMaterial,SCENE_PROFILE} from '../public/village-visual.mjs';
import {SETTLEMENT_ASSETS} from '../public/settlement-catalog.mjs';
import {MeshStandardMaterial,ShaderLib} from 'three';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {villageForTile,nearGroundHeight} from '../public/countryside-layout.mjs';
import {makeKit,villageLife} from '../public/village-life.mjs';
import {streetFixtures,STREET_LIMITS} from '../public/street-art.mjs';
import {groundCover} from '../public/ground-areas.mjs';
import {overlaps} from '../public/placement.mjs';
import {streetFinish,turfUniforms,writeTurfSample} from '../public/summer-surfaces.mjs';
import {inspectMeshMetadata} from '../scripts/check-art.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const world=JSON.parse(read('worlds/temperate-plains/manifest.json'));

test('walk selector retains all required scenery loading elements and material routes',()=>{
 const html=read('public/visit.html').toString();
 const src=read('public/visit.mjs').toString();
 for(const [,id] of src.matchAll(/\$\('([a-zA-Z]+)'\)/g))assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/id="art"/);
 assert.match(read('server.mjs').toString(),/routes\['\/summer-surfaces.mjs'\]/);
 assert.match(streetFinish('roadWorn'),/refill/);
 assert.doesNotMatch(streetFinish('gravel'),/refill/);
 assert.equal(streetFinish('roadHighway'),'');
});

test('willow reuses three broadleaf materials and fits the near tree budget',()=>{
 const b=read('public/assets/models/village-kit/willow.glb');
 const g=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));
 assert.deepEqual(g.materials.map(m=>m.name).sort(),['leaves','twigs','wood']);
 assert.equal(g.images?.length??0,0);
 assert.ok(inspectMeshMetadata(g).triangles<24000);
});

test('basement lights avoid landings and blankets face out on rear loggias',()=>{
 const asset={id:'sa-panel9',kit:true,anchors:{front:{x0:-20.8,x1:20.8,z:-6.5}},
  baseRects:[{x:0,z:0,w:41.6,d:13},...[-13.87,0,13.87].map(x=>({x}))]};
 const list=streetFixtures(asset,()=>.08);
 assert.ok(list.some(f=>f.id==='blanket'));
 assert.ok(list.some(f=>f.id==='cellar'));
 for(const f of list){
  assert.ok(STREET_LIMITS[f.id]);
  if(f.id==='blanket'){assert.equal(f.turn,Math.PI);assert.equal(f.z,7.74);assert.ok(f.y>4);}
  if(f.id==='cellar')assert.ok(asset.baseRects.slice(1).every(r=>Math.abs(r.x-f.x)>=1.65));
 }
 assert.equal(list.filter(f=>f.id==='rainpipe').length,2);
});

test('grass distinguishes a shaded root from a round footpath and rotated paving',()=>{
 const areas=[],kit=makeKit(world,areas);
 kit.patch('pv-litter',14,37,4,4,0,{round:true,mound:.1,step:.5});
 kit.patch('pv-dirt',22,37,4,4,0,{round:true});
 kit.patch('pv-concrete',30,37,4,4,Math.PI/4);
 assert.equal(groundCover(14,37,areas),.6);
 assert.equal(groundCover(22,37,areas),1);
 assert.equal(groundCover(32.6,37,areas),1);
 assert.equal(groundCover(37,37,areas),0);
 const p=kit.finish()['pv-litter'].position;
 let peak=0;
 for(let i=0;i<p.length;i+=3)peak=Math.max(peak,p[i+1]-nearGroundHeight(world,p[i],p[i+2]));
 assert.ok(peak>.09&&peak<.14);
});

test('courtyard details fit the existing plan and keep paths clear',()=>{
 const v=villageForTile(world,-8,-5),before=JSON.stringify([v.homes,v.gardenTrees,v.lots]);
 const life=villageLife(world,v,{walk:true,audit:true});
 assert.equal(JSON.stringify([v.homes,v.gardenTrees,v.lots]),before);
 const trails=life.claims.filter(c=>c.kind==='trail');
 assert.ok(trails.length>0);
 for(const t of trails)for(const c of life.claims){
  if(['building','road','trunk','car','fence','pole','prop','gateway'].includes(c.kind))
   assert.equal(overlaps(t.shape,c.shape),false,c.kind);
 }
 for(const kind of ['cycle','marigolds']){
  const pieces=life.props.filter(p=>p.kind===kind);
  assert.ok(pieces.length>0&&pieces.length<=v.homes.filter(h=>h.kind==='apartment').length);
  for(const p of pieces)assert.ok(life.obstacles.some(o=>Math.hypot(o.x-p.x,o.z-p.z)<.4));
 }
});

test('4,5 has shade near the swings without losing play space, parking or gates',()=>{
 const v=villageForTile(world,4,5);
 const {claims,props}=villageLife(world,v,{walk:true,audit:true});
 const swings=props.filter(p=>p.kind==='swing');
 assert.equal(swings.length,8);
 assert.equal(props.filter(p=>p.kind==='car').length,23);
 const shaded=swings.filter(p=>v.gardenTrees.some(t=>t.height>7&&Math.hypot(p.x-t.x,p.z-t.z)<16));
 assert.ok(shaded.length>=swings.length/2);
 const keepClear=claims.filter(c=>['road','building','drive','gateway','car','pavement','fixture'].includes(c.kind));
 for(const t of claims.filter(c=>c.kind==='trunk')){
  const hit=keepClear.find(c=>overlaps(t.shape,c.shape));
  assert.ok(!hit,'trunk on '+hit?.kind);
 }
});

test('worn streets reuse an intact surface only when its photograph is loaded',()=>{
 for(const key of ['roadCracked','roadWorn']){
  assert.match(streetFinish(key,true),/texture2D\(intactRoad/);
  assert.doesNotMatch(streetFinish(key,false),/intactRoad/);
 }
});

test('the terrain and plants share a moving mask only within the same walking scene',()=>{
 const scene={userData:{}},other={userData:{}};
 const u=turfUniforms(scene);
 u.turfWindow.value.set([9359,11015,1/80]);
 assert.equal(turfUniforms(scene),u);
 assert.deepEqual([...turfUniforms(other).turfWindow.value],[0,0,0]);
 const buf=new Uint8Array(16);
 writeTurfSample(buf,0,1,0,.8,0);
 writeTurfSample(buf,4,1,0,.1,0);
 writeTurfSample(buf,8,1,1,.8,0);
 writeTurfSample(buf,12,1,0,.8,.6);
 assert.deepEqual([...buf.slice(0,4)],[0,0,255,255]);
 assert.ok(buf[5]>230&&buf[7]<25,'open earth has very little live grass');
 assert.ok(buf[8]===255&&buf[11]<buf[3]&&buf[11]>buf[7],'dry grass is still standing');
 assert.ok(buf[13]>buf[1]&&buf[15]<buf[3],'root collar exposes soil');
 writeTurfSample(buf,12,1,0,.8,1);
 assert.deepEqual([...buf.slice(12)],[0,0,0,0],'hard surfaces clear reused texels');
});

test('a root collar tapers into sod and cannot override paving in either order',()=>{
 const roots=[0,0,6,6,0,1],path=[0,0,3,3,0,0];
 const cover=[0,1,2,2.9,3].map(x=>groundCover(x,0,roots));
 assert.equal(cover[0],.6);
 assert.equal(cover[4],0);
 assert.ok(cover.slice(1).every((n,i)=>n<cover[i]));
 assert.equal(groundCover(0,0,[...roots,...path]),1);
 assert.equal(groundCover(0,0,[...path,...roots]),1);
});

test('Blender canopy meshes retain the three instancing batches within their historic budgets',()=>{
 for(const [name,budget] of [['birch',17922],['poplar',18726]]){
  const b=read('public/assets/models/village-kit/'+name+'.glb');
  const g=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));
  assert.equal(g.meshes.flatMap(m=>m.primitives).length,3);
  assert.ok(inspectMeshMetadata(g).triangles<=budget);
  assert.ok(g.materials.some(m=>m.name.startsWith('Orchard leaves')&&m.pbrMetallicRoughness.baseColorTexture));
 }
});

test('residential finishes follow the kit bays and keep flight materials untouched',()=>{
 const residential=SETTLEMENT_ASSETS.find(a=>a.id==='sa-panel9');
 const original=SCENE_PROFILE.walk;
 try{
  for(const walk of [false,true]){
   SCENE_PROFILE.walk=walk;
   const material=weatherMaterial(new MeshStandardMaterial(),{residential,panel:true});
   const shader={...ShaderLib.standard,uniforms:{}};
   material.onBeforeCompile(shader);
   if(!walk){
    assert.equal(shader.fragmentShader,ShaderLib.standard.fragmentShader);
    assert.equal(shader.uniforms.finishOrigin,undefined);
    continue;
   }
   assert.equal(shader.uniforms.finishRange,SCENE_PROFILE.range);
   assert.equal(shader.uniforms.finishOrigin.value,material.userData.finishOrigin);
   const [width,depth,section]=shader.uniforms.panelSize.value;
   assert.ok(Math.abs(width/3.2-13)<1e-5&&Math.abs(width/section-3)<1e-5);
   assert.equal(depth,13);
   assert.match(shader.vertexShader,/position\+finishOrigin/);
   assert.match(shader.fragmentShader,/fineGrain/);
   assert.match(shader.fragmentShader,/vec2 pores/);
  }
 }finally{SCENE_PROFILE.walk=original;}
});
