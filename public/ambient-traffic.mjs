import * as THREE from '/vendor/three.module.js';
import {GLTFLoader} from '/vendor/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from '/vendor/addons/utils/BufferGeometryUtils.js';
import {batchBuildingParts} from './building-assets.mjs';
import {VEHICLE_ART,vehicleURL,VEHICLE_LIMIT,VEHICLE_SOURCE_TRIANGLES} from './vehicle-art.mjs';
import {scenicRoadPaths,nearGroundHeight,hash} from './countryside-layout.mjs';
import {elevation} from './world-pack.mjs';
// Cosmetic background animation only: local display meshes, no game entities,
// networking, collision, persistent vehicles, or route/position export.
export function makeAmbientTraffic(scene,world){
 const loader=new GLTFLoader(),assets=[],tiles=new Map(),dummy=new THREE.Object3D(),matrix=new THREE.Matrix4(),color=new THREE.Color();
 let disposed=false,started=false,visibleCount=0;
 const resources=new Set(),materials=new Set(),textures=new Set();
 function releaseRoot(root){root?.traverse(o=>{if(!o.isMesh)return;o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material]){for(const t of Object.values(m))if(t?.isTexture)t.dispose();m.dispose();}});}
 async function start(){
  if(started)return;started=true;
  for(const a of VEHICLE_ART){
   if(disposed)return;let root=null;
   try{
    ({scene:root}=await loader.loadAsync(vehicleURL(a)));
    if(disposed){releaseRoot(root);return;}
    root.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(root),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3()),long=Math.max(size.x,size.z);
    if(![size.x,size.y,size.z].every(n=>Number.isFinite(n)&&n>.001)||long<.001)throw Error('Invalid vehicle bounds');
    const scale=Math.min(a.length/long,2.65/Math.min(size.x,size.z),3.4/size.y),parts=[];let tris=0;
    const origin=new THREE.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z);
    root.traverse(o=>{
     if(!o.isMesh)return;
     if(o.isSkinnedMesh||o.isInstancedMesh||Array.isArray(o.material)||!o.geometry.attributes.position)throw Error('Unsupported vehicle primitive');
     tris+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
     parts.push({geometry:o.geometry,material:o.material,matrix:origin.clone().multiply(o.matrixWorld)});
    });
    if(!parts.length||parts.length>32||tris>VEHICLE_SOURCE_TRIANGLES)throw Error('Vehicle art exceeds visual budget: '+tris+' triangles');
    const batched=batchBuildingParts(parts,mergeGeometries);
    if(batched.length>8){for(const p of batched)if(!parts.some(q=>q.geometry===p.geometry))p.geometry.dispose();throw Error('Too many material batches');}
    const retained=new Set(batched.map(p=>p.geometry));
    for(const p of parts)if(!retained.has(p.geometry))p.geometry.dispose();
    const meshes=batched.map(p=>{
     resources.add(p.geometry);materials.add(p.material);for(const t of Object.values(p.material))if(t?.isTexture)textures.add(t);
     const mesh=new THREE.InstancedMesh(p.geometry,p.material,VEHICLE_LIMIT);mesh.count=0;mesh.frustumCulled=false;mesh.castShadow=false;mesh.receiveShadow=true;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);return {mesh,local:p.matrix};
    });
    assets.push({...a,scale,yaw:size.x>size.z?Math.PI/2:0,meshes,count:0});
    console.info('Optional civilian vehicle art:',a.id,tris,'triangles;',meshes.length,'batches');
   }catch(e){releaseRoot(root);console.warn('Optional vehicle unavailable:',a.id,e.message);}
  }
 }
 // Each local strip is independently decorated; never constructs a world traffic graph.
 function add(key,t){
  tiles.delete(key);if(t.lod!==0)return;
  const strips=[];
  for(const path of scenicRoadPaths(world,t.x,t.z)){
   if(path.type===1||path.points.length<4)continue;
   const points=path.points,dist=[0];
   for(let i=1;i<points.length;i++)dist.push(dist.at(-1)+Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z));
   const length=dist.at(-1);if(length<260)continue;
   const seed=hash(Math.round(points[0].x),Math.round(points[0].z),world.seed+1901);
   if(seed<.28)continue;
   strips.push({points,dist,length,seed,width:path.width});
  }
  tiles.set(key,strips);
 }
 function update(camera,seconds){
  if(disposed||!assets.length)return;
  const candidates=[];
  for(const strips of tiles.values())for(const s of strips){
   // A sparse loop of visual instances; the endpoint gap hides the loop reset.
   const rate=9+7*s.seed,phase=((seconds*rate+s.seed*s.length)%s.length+s.length)%s.length;
   if(phase<18||phase>s.length-18)continue;
   let lo=1,hi=s.dist.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(s.dist[mid]<phase)lo=mid+1;else hi=mid;}
   const a=s.points[lo-1],b=s.points[lo],span=s.dist[lo]-s.dist[lo-1];if(span<.001)continue;
   const t=(phase-s.dist[lo-1])/span,dx=(b.x-a.x)/span,dz=(b.z-a.z)/span;
   const x=a.x+(b.x-a.x)*t-dz*s.width*.22,z=a.z+(b.z-a.z)*t+dx*s.width*.22;
   const distance=(x-camera.position.x)**2+(z-camera.position.z)**2;
   if(distance>1100**2||elevation(world,x,z)<7)continue;
   candidates.push({x,z,dx,dz,distance,seed:s.seed});
  }
  candidates.sort((a,b)=>a.distance-b.distance);visibleCount=Math.min(VEHICLE_LIMIT,candidates.length);
  for(const a of assets)a.count=0;
  for(const c of candidates.slice(0,VEHICLE_LIMIT)){
   const pool=assets.filter(a=>c.seed>.83?a.kind==='truck':c.seed>.68?a.kind==='van':a.kind==='car'),list=pool.length?pool:assets;
   const a=list[Math.min(list.length-1,Math.floor(c.seed*997%1*list.length))],i=a.count++;
   dummy.position.set(c.x,nearGroundHeight(world,c.x,c.z,0)+.045,c.z);
   dummy.rotation.set(0,Math.atan2(c.dx,c.dz)+a.yaw,0);dummy.scale.setScalar(a.scale);dummy.updateMatrix();
   for(const {mesh,local} of a.meshes){mesh.setMatrixAt(i,matrix.multiplyMatrices(dummy.matrix,local));}
  }
  for(const a of assets)for(const {mesh} of a.meshes){mesh.count=a.count;mesh.visible=a.count>0;mesh.instanceMatrix.needsUpdate=true;}
 }
 return {start,add,drop:key=>tiles.delete(key),update,get count(){return visibleCount;},dispose(){disposed=true;tiles.clear();for(const a of assets)for(const {mesh} of a.meshes){scene.remove(mesh);mesh.dispose();}for(const g of resources)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();assets.length=0;}};
}
