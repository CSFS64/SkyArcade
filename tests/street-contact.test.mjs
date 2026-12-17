import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {contactField,makeStreetContact} from '../public/street-contact.mjs';
import {makeKit,villageLife} from '../public/village-life.mjs';
import {villageForTile} from '../public/countryside-layout.mjs';
import {groundCover} from '../public/ground-areas.mjs';
import {visualSkirt} from '../public/village-visual.mjs';
import {rect} from '../public/placement.mjs';

const world=JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url)));
function sample(f,x,z){
 const [ox,oz,scale]=f.window,ppm=f.size*scale;
 return f.data[Math.floor((z-oz)*ppm)*f.size+Math.floor((x-ox)*ppm)];
}

test('contact follows rotated footings across a recenter and disappears on tile release',()=>{
 const f=contactField(),x=-9012,z=13224;
 const site=new Map([[{x,z,angle:Math.PI/2},{asset:{baseRects:[{x:4,z:1,w:5,d:1}]}}]]);
 f.add('lot',site,[],[]);
 assert.ok(f.update(x,z,[]));
 assert.equal(f.update(x+3,z,[]),false);
 const centre=sample(f,x+1,z-4),near=sample(f,x+1.7,z-4);
 assert.ok(centre>near&&near>0);
 assert.equal(sample(f,x+3,z-4),0);
 assert.ok(f.update(x+9,z,[]));
 assert.equal(sample(f,x+1.7,z-4),near);
 f.drop('lot');
 assert.ok(f.update(x+9,z,[]));
 assert.ok(!f.data.some(Boolean));
});

test('only selected props have contact, with gaps between swing legs and across gates',()=>{
 const f=contactField();
 f.add('garden',[],[],[rect(-2,7,2,.14),rect(2,7,2,.14),rect(4,4,3,3)]);
 const props=['car',0,0,Math.PI/2,'swing',-6,0,0,'cycle',9,0,0];
 f.update(0,0,props);
 assert.equal(sample(f,0,7),0);
 assert.ok(sample(f,2,7)>0);
 assert.equal(sample(f,4,4),0);
 assert.ok(sample(f,1.3,.75)>0);
 assert.equal(sample(f,.75,1.7),0);
 assert.ok(sample(f,-6+1.75,.95)>0);
 assert.equal(sample(f,-6,0),0);
 assert.ok(sample(f,9.53,-.286)>sample(f,9.53,.286));
 assert.equal(f.update(0,0,[...props]),false);
 assert.ok(f.update(0,0,[]));
 assert.equal(sample(f,0,0),0);
});

test('ground receivers share one bounded texture, respect detail range and chain existing shading',()=>{
 const range={value:1},contact=makeStreetContact(THREE,range);
 const textures=[];
 for(let i=0;i<2;i++){
  const material=new THREE.MeshStandardMaterial();
  material.onBeforeCompile=sh=>{sh.uniforms.prior={value:1};};
  contact.receive(material);
  const sh={...THREE.ShaderLib.standard,uniforms:{}};
  material.onBeforeCompile(sh);
  assert.equal(sh.uniforms.prior.value,1);
  assert.equal(sh.uniforms.streetRange,range);
  assert.match(sh.fragmentShader,/streetContact,/);
  textures.push(sh.uniforms.streetContact.value);
 }
 assert.equal(textures[0],textures[1]);
 assert.equal(textures[0].image.data.byteLength,256*1024);
 contact.update(0,0,[]);
 const version=textures[0].version;
 range.value=.63;
 contact.update(1,1,[]);
 assert.equal(textures[0].version,version);
 let released=false;
 textures[0].addEventListener('dispose',()=>released=true);
 contact.dispose();
 assert.ok(released);
});

test('slab courses turn with paths on both sides, retaining the same flight footprint and ramps',()=>{
 const length=13.2,width=2.2;
 for(const side of [-1,1]){
  const path=(t,d)=>({x:9021+.8*t-.6*side*d,z:11188+.6*t+.8*side*d});
  const areas=[],flight=makeKit(world),walk=makeKit(world,areas);
  assert.deepEqual(walk.pavementStrip(path,length,width),flight.pavementStrip(path,length,width));
  for(const t of [.03,7.99,8.01,length-.03]){
   const centre=path(t,width/2),lawn=path(t,width+.5);
   assert.equal(groundCover(centre.x,centre.z,areas),1);
   assert.equal(groundCover(lawn.x,lawn.z,areas),0);
  }
  const slab=walk.finish().slab,base=flight.finish().slab;
  const top=[];
  for(let i=0;i<slab.color.length;i+=3){
   if(!slab.color[i])continue;
   const j=i/3*2;
   assert.ok(Math.abs(slab.uv[j+1]*4-Math.round(slab.uv[j+1]*4))<1e-5);
   const along=(slab.position[i]-9021)*.8+(slab.position[i+2]-11188)*.6;
   assert.ok(Math.abs(slab.uv[j]*4*slab.color[i+1]-along)<.002);
   top.push(...slab.position.subarray(i,i+3));
  }
  assert.deepEqual(top,[...base.position]);
 }
});

test('natural tree and fence contact uses generated layouts on both sides of the map',()=>{
 for(const [tx,tz] of [[4,5],[-8,-5]]){
  const v=villageForTile(world,tx,tz),life=villageLife(world,v,{walk:true});
  const tree=v.gardenTrees.find(t=>t.height>6);
  const f=contactField();
  f.add('village',[],v.gardenTrees,life.obstacles);
  f.update(tree.x,tree.z,[]);
  assert.ok(sample(f,tree.x,tree.z)>0);
  const fence=life.obstacles.find(q=>q.type==='rect'&&q.hd<=.075);
  assert.ok(fence);
  f.update(fence.x,fence.z,[]);
  assert.ok(sample(f,fence.x,fence.z)>0);
 }
});

test('the plinth splash band follows sloping ground without changing geometry',()=>{
 const above=[],args=[{x:3,z:7,w:8,d:4},3,(x,z)=>.15*x+.08*z,(x,z)=>({x,z})];
 const m=visualSkirt(...args,above);
 assert.deepEqual(m,visualSkirt(...args));
 assert.equal(above.length,m.vertices.length/3);
 for(let i=0;i<above.length-4;i++){
  const [x,y,z]=m.vertices.slice(i*3,i*3+3);
  assert.ok(Math.abs(y-args[2](x,z)-above[i])<1e-6);
 }
});
