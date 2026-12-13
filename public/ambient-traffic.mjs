import * as THREE from '/vendor/three.module.js';
import {GLTFLoader} from '/vendor/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from '/vendor/addons/utils/BufferGeometryUtils.js';
import {batchBuildingParts,bakePartMatrices} from './building-assets.mjs';
import {VEHICLE_ART,vehicleURL,VEHICLE_LIMIT,VEHICLE_SOURCE_TRIANGLES,VEHICLE_PART_LIMIT,VEHICLE_BATCH_LIMIT,prepareVehicleMaterial} from './vehicle-art.mjs';
import {nearGroundHeight} from './countryside-layout.mjs';
import {THERMAL_CLASS,setThermalFrame,vehicleThermalFrame} from './thermal.mjs';
// Render-only presentation of server-owned decorative scenery.
export function makeAmbientTraffic(scene,world){
 const loader=new GLTFLoader(),assets=[],tiles=new Map(),dummy=new THREE.Object3D(),matrix=new THREE.Matrix4(),color=new THREE.Color();
 let disposed=false,started=false,ready=false,visibleCount=0,lastSeconds=null,sequence=-1,lastSnapshotTime=null;
 const cars=new Map();let loadingPaused=false,loadWaiters=[];
 function setLoadingPaused(on){loadingPaused=on;if(!on)for(const resume of loadWaiters.splice(0))resume();}
 async function waitLoading(){while(loadingPaused&&!disposed)await new Promise(resolve=>loadWaiters.push(resolve));}
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t;
 const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
 const near=1550,far=2250,triangleBudget=420000;
 const resources=new Set(),materials=new Set(),textures=new Set();
 // Ordered screen-door fading avoids per-vehicle transparent material sorting.
 function fadeMaterial(m){
  if(m.userData.ambientCarFade)return;
  m.userData.ambientCarFade=true;
  const prior=m.onBeforeCompile,key=m.customProgramCacheKey();
  m.onBeforeCompile=function(shader,r){
   prior.call(this,shader,r);
   shader.vertexShader='attribute float ambientFade; varying float vAmbientFade;\n'+shader.vertexShader;
   shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvAmbientFade=ambientFade;');
   shader.fragmentShader='varying float vAmbientFade;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nfloat carThreshold=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715)))); if(vAmbientFade<carThreshold)discard;');
  };
  m.customProgramCacheKey=()=>key+'|ambient-car-fade-v1';
  m.needsUpdate=true;
 }
 function releaseRoot(root){root?.traverse(o=>{if(!o.isMesh)return;o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material]){for(const t of Object.values(m))if(t?.isTexture)t.dispose();m.dispose();}});}
 async function start(){
  if(started)return;started=true;
  for(const a of VEHICLE_ART){
   if(disposed)return;let root=null;const ignoredMaps=new Set();
   try{
    await waitLoading();if(disposed)return;({scene:root}=await loader.loadAsync(vehicleURL(a)));await waitLoading();
    if(disposed){releaseRoot(root);return;}
    root.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(root),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3()),long=Math.max(size.x,size.z);
    if(![size.x,size.y,size.z].every(n=>Number.isFinite(n)&&n>.001)||long<.001)throw Error('Invalid vehicle bounds');
    const scale=Math.min(a.length/long,2.65/Math.min(size.x,size.z),3.4/size.y),parts=[];let tris=0;
    const materialParts=new Map();
    const origin=new THREE.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z);
    root.traverse(o=>{
     if(!o.isMesh)return;
     if(o.isSkinnedMesh||o.isInstancedMesh||Array.isArray(o.material)||!o.geometry.attributes.position)throw Error('Unsupported vehicle primitive');
     tris+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
     parts.push({geometry:o.geometry,material:o.material,matrix:origin.clone().multiply(o.matrixWorld)});
    });
    if(!parts.length||parts.length>VEHICLE_PART_LIMIT||tris>VEHICLE_SOURCE_TRIANGLES)throw Error('Vehicle art exceeds visual budget: '+tris+' triangles, '+parts.length+' parts');
    for(const p of parts){
     const list=materialParts.get(p.material)||[];list.push(p.geometry);materialParts.set(p.material,list);
    }
    for(const [material,geometries] of materialParts){
     material.userData.thermalClass=THERMAL_CLASS.VEHICLE;setThermalFrame(material,vehicleThermalFrame(size,a.kind));
     for(const ignored of prepareVehicleMaterial(material,geometries)){
      ignoredMaps.add(ignored.texture);
      console.info('Vehicle material compatibility:',a.id,material.name,'optional AO UV'+ignored.channel+' omitted');
     }
    }
    // These are instanced decorative meshes, not individually sorted glass.
    // Exact-material transparent batches can therefore share the static mesh.
    // Every part in the vehicle's own frame, so the LWIR view can place engine, tyres and exhaust.
    const batched=bakePartMatrices(batchBuildingParts(parts,mergeGeometries,{allowTransparent:true}));
    if(batched.length>VEHICLE_BATCH_LIMIT){for(const p of batched)if(!parts.some(q=>q.geometry===p.geometry))p.geometry.dispose();throw Error('Too many material batches: '+batched.length);}
    // An omitted texture can still be shared by another material.
    const usedTextures=new Set(parts.flatMap(p=>Object.values(p.material).filter(v=>v?.isTexture)));
    for(const tex of ignoredMaps)if(!usedTextures.has(tex))tex.dispose();
    const retained=new Set(batched.map(p=>p.geometry));
    for(const p of parts)if(!retained.has(p.geometry))p.geometry.dispose();
    const fade=new THREE.InstancedBufferAttribute(new Float32Array(VEHICLE_LIMIT),1).setUsage(THREE.DynamicDrawUsage);
    const meshes=batched.map(p=>{
     p.geometry.setAttribute('ambientFade',fade);fadeMaterial(p.material);
     resources.add(p.geometry);materials.add(p.material);for(const t of Object.values(p.material))if(t?.isTexture)textures.add(t);
     const mesh=new THREE.InstancedMesh(p.geometry,p.material,VEHICLE_LIMIT);mesh.name=a.id;mesh.count=0;mesh.frustumCulled=false;mesh.castShadow=false;mesh.receiveShadow=true;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);return {mesh,local:p.matrix};
    });
    assets.push({...a,scale,yaw:size.x>size.z?Math.PI/2:0,meshes,fade,tris,count:0});
    console.info('Optional civilian vehicle art:',a.id,tris,'triangles;',meshes.length,'batches');
   }catch(e){releaseRoot(root);for(const t of ignoredMaps)t.dispose();console.warn('Optional vehicle unavailable:',a.id,e.message);}
  }
  ready=true;
 }
 function pose(c,now){
  const t=clamp((now-c.start)/c.duration,0,1),a=c.from,b=c.to;
  const delta=Math.atan2(Math.sin(b.yaw-a.yaw),Math.cos(b.yaw-a.yaw));
  return {x:mix(a.x,b.x,t),z:mix(a.z,b.z,t),yaw:a.yaw+delta*t};
 }
 function accept(snapshot,now=performance.now()){
  if(!snapshot||!Number.isSafeInteger(snapshot.seq)||snapshot.seq<=sequence||!Array.isArray(snapshot.cars))return;
  const duration=lastSnapshotTime===null?200:clamp(snapshot.time-lastSnapshotTime,100,500);
  sequence=snapshot.seq;lastSnapshotTime=snapshot.time;
  const seen=new Set();
  for(const row of snapshot.cars){
   const [id,model,x,z,yaw]=row;
   if(!Number.isSafeInteger(id)||typeof model!=='string'||![x,z,yaw].every(Number.isFinite))continue;
   seen.add(id);const to={x,z,yaw},c=cars.get(id);
   if(c){c.from=pose(c,now);c.to=to;c.start=now;c.duration=duration;c.retire=false;}
   else cars.set(id,{id,model,from:to,to,start:now,duration,fade:0,retire:false});
  }
  for(const c of cars.values())if(!seen.has(c.id))c.retire=true;
 }
 function update(camera,seconds){
  if(disposed||!ready||!assets.length)return;
  const dt=lastSeconds===null?0:clamp(seconds-lastSeconds,0,.12);lastSeconds=seconds;
  const now=performance.now(),candidates=[];
  for(const [id,c] of cars){
   const p=pose(c,now),range=Math.hypot(p.x-camera.position.x,p.z-camera.position.z),goal=c.retire?0:1-smooth((range-near)/(far-near));
   c.fade+=clamp(goal-c.fade,-dt*.8,dt*.8);
   if(c.retire&&c.fade<=.001){cars.delete(id);continue;}
   const asset=assets.find(a=>a.id===c.model);
   if(asset&&c.fade>.001)candidates.push({c,p,range,asset});
  }
  // Previously displayed instances get a small hysteresis margin.
  candidates.sort((a,b)=>(a.range-(a.c.drawn?150:0))-(b.range-(b.c.drawn?150:0))||a.c.id-b.c.id);
  for(const c of cars.values())c.drawn=false;
  let budget=triangleBudget;visibleCount=0;for(const a of assets)a.count=0;
  for(const {c,p,asset:a} of candidates){
   if(visibleCount>=VEHICLE_LIMIT||a.tris>budget)continue;
   budget-=a.tris;visibleCount++;c.drawn=true;const i=a.count++;
   const tx=Math.floor(p.x/world.tileSize),tz=Math.floor(p.z/world.tileSize),cx=Math.floor(camera.position.x/world.tileSize),cz=Math.floor(camera.position.z/world.tileSize);
   const lod=Math.max(Math.abs(tx-cx),Math.abs(tz-cz))<=1?0:1;
   dummy.position.set(p.x,nearGroundHeight(world,p.x,p.z,lod)+.045,p.z);
   dummy.rotation.set(0,p.yaw+a.yaw,0);dummy.scale.setScalar(a.scale);dummy.updateMatrix();
   a.fade.setX(i,c.fade);
   for(const {mesh,local} of a.meshes)mesh.setMatrixAt(i,matrix.multiplyMatrices(dummy.matrix,local));
  }
  for(const a of assets){a.fade.needsUpdate=true;for(const {mesh} of a.meshes){mesh.count=a.count;mesh.visible=a.count>0;mesh.instanceMatrix.needsUpdate=true;}}
 }
 return {start,accept,setLoadingPaused,get sequence(){return sequence;},update,get count(){return visibleCount;},dispose(){disposed=true;setLoadingPaused(false);cars.clear();for(const a of assets)for(const {mesh} of a.meshes){scene.remove(mesh);mesh.dispose();}for(const g of resources)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();assets.length=0;}};
}
