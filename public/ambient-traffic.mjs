import * as THREE from '/vendor/three.module.js';
import {GLTFLoader} from '/vendor/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from '/vendor/addons/utils/BufferGeometryUtils.js';
import {batchBuildingParts} from './building-assets.mjs';
import {VEHICLE_ART,vehicleURL,VEHICLE_LIMIT,VEHICLE_SOURCE_TRIANGLES,visualJunctionOwner} from './vehicle-art.mjs';
import {scenicRoadPaths,nearGroundHeight,hash,villageForTile} from './countryside-layout.mjs';
import {elevation} from './world-pack.mjs';
// Cosmetic background animation only: local display meshes, no game entities,
// networking, collision, or route/position export. Local visual state only.
export function makeAmbientTraffic(scene,world){
 const loader=new GLTFLoader(),assets=[],tiles=new Map(),dummy=new THREE.Object3D(),matrix=new THREE.Matrix4(),color=new THREE.Color();
 let disposed=false,started=false,ready=false,visibleCount=0,dirty=true,lastSeconds=null,serial=0;
 const cars=[],nodes=new Map(),strips=new Map(),viewDir=new THREE.Vector3();
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t;
 const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
 const nodeKey=p=>Math.round(p.x*100)+','+Math.round(p.z*100);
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
    const fade=new THREE.InstancedBufferAttribute(new Float32Array(VEHICLE_LIMIT),1).setUsage(THREE.DynamicDrawUsage);
    const meshes=batched.map(p=>{
     p.geometry.setAttribute('ambientFade',fade);fadeMaterial(p.material);
     resources.add(p.geometry);materials.add(p.material);for(const t of Object.values(p.material))if(t?.isTexture)textures.add(t);
     const mesh=new THREE.InstancedMesh(p.geometry,p.material,VEHICLE_LIMIT);mesh.count=0;mesh.frustumCulled=false;mesh.castShadow=false;mesh.receiveShadow=true;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);return {mesh,local:p.matrix};
    });
    assets.push({...a,scale,yaw:size.x>size.z?Math.PI/2:0,meshes,fade,tris,count:0});
    console.info('Optional civilian vehicle art:',a.id,tris,'triangles;',meshes.length,'batches');
   }catch(e){releaseRoot(root);console.warn('Optional vehicle unavailable:',a.id,e.message);}
  }
  ready=true;
 }
 // Connect the already drawn fictional ribbons for continuous background
 // animation. Only the loaded neighbourhood participates, never game state.
 function add(key,t){
  tiles.delete(key);dirty=true;if(t.lod>1)return;
  const paths=scenicRoadPaths(world,t.x,t.z),list=[];
  function addStrip(id,points,width,type){
   if(points.length<2)return;
   const dist=[0];
   for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(elevation(world,b.x,b.z)<7||elevation(world,(a.x+b.x)/2,(a.z+b.z)/2)<7)return;
    dist.push(dist.at(-1)+Math.hypot(b.x-a.x,b.z-a.z));
   }
   if(elevation(world,points[0].x,points[0].z)<7||dist.at(-1)<20)return;
   list.push({id,points,dist,length:dist.at(-1),width,type,lod:t.lod,a:nodeKey(points[0]),b:nodeKey(points.at(-1))});
  }
  for(let i=0;i<paths.length;i++){const p=paths[i];addStrip(key+':'+i,p.points,p.width,p.type);}
  // The central village street joins the two ribbon endpoints.
  const v=villageForTile(world,t.x,t.z),row=v?.rows.find(r=>r.offset===0);
  if(row){
   const from=row.start+5,to=row.end-5,n=Math.max(2,Math.ceil((to-from)/12)),points=[];
   for(let i=0;i<=n;i++){const u=i===n?to:mix(from,to,i/n);points.push(v.point(u,v.rowAt(row,u)));}
   addStrip(key+':village',points,row.width,1/3);
  }
  tiles.set(key,list);
 }
 function drop(key){if(tiles.delete(key))dirty=true;}
 function rebuild(){
  nodes.clear();strips.clear();
  for(const list of tiles.values())for(const s of list){
   strips.set(s.id,s);
   for(const [id,dir] of [[s.a,1],[s.b,-1]]){
    let n=nodes.get(id);if(!n){n={links:[],owner:null};nodes.set(id,n);}n.links.push({s,dir});
   }
  }
  for(const c of cars){
   const s=strips.get(c.s.id);
   if(s){c.s=s;c.d=clamp(c.d,0,s.length);}else c.retire=true;
  }
  dirty=false;
 }
 function sample(s,d,dir){
  const pos=clamp(dir===1?d:s.length-d,0,s.length);
  let lo=1,hi=s.dist.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(s.dist[mid]<pos)lo=mid+1;else hi=mid;}
  const a=s.points[lo-1],b=s.points[lo],span=s.dist[lo]-s.dist[lo-1]||1,t=clamp((pos-s.dist[lo-1])/span,0,1);
  const dx=(b.x-a.x)/span*dir,dz=(b.z-a.z)/span*dir;
  const start=nodes.get(dir===1?s.a:s.b),end=nodes.get(dir===1?s.b:s.a);
  const taper=Math.min(start?.links.length===2?1:smooth(d/10),end?.links.length===2?1:smooth((s.length-d)/10));
  const off=Math.min(1.65,s.width*.25)*taper;
  return {x:mix(a.x,b.x,t)-dz*off,z:mix(a.z,b.z,t)+dx*off,dx,dz};
 }
 function choice(c){
  const n=nodes.get(c.dir===1?c.s.b:c.s.a);if(!n)return null;
  const links=n.links.filter(l=>l.s.id!==c.s.id);
  if(!links.length)return null;
  // Prefer a visually straight continuation, with occasional turns at junctions.
  const here=sample(c.s,c.s.length,c.dir);
  let best=null,score=-Infinity;
  for(const l of links){
   const next=sample(l.s,0,l.dir),dot=here.dx*next.dx+here.dz*next.dz;
   const varied=hash(c.id,c.hops+Math.round(next.x),world.seed+1913+Math.round(next.z));
   const value=dot*.65+varied*.65+(l.s.type===0?.12:0);
   if(value>score){best=l;score=value;}
  }
  return best;
 }
 function targetAsset(seed,budget){
  const allowed=assets.filter(a=>a.tris<=budget);if(!allowed.length)return null;
  const pool=allowed.filter(a=>seed>.82?a.kind==='truck':seed>.68?a.kind==='van':a.kind==='car'),list=pool.length?pool:allowed;
  return list[Math.min(list.length-1,Math.floor((seed*997%1)*list.length))];
 }
 function populate(camera,initial){
  const active=cars.filter(c=>!c.retire),remaining=VEHICLE_LIMIT-cars.length;
  if(remaining<=0)return;
  let budget=triangleBudget-cars.reduce((n,c)=>n+c.asset.tris,0);
  const choices=[];
  camera.getWorldDirection(viewDir);
  for(const s of strips.values()){
   if(s.lod>1||s.length<90||!nodes.get(s.a)?.links.length||!nodes.get(s.b)?.links.length)continue;
   const seed=hash(Math.round(s.points[0].x),Math.round(s.points[0].z),world.seed+1901);
   for(const dir of [1,-1]){
    const n=Math.max(1,Math.floor(s.length/260));
    for(let i=0;i<n;i++){
     const r=hash(i+dir*17,Math.round(seed*100000),world.seed+1910),d=(i+.25+.5*r)*s.length/n;
     if(d<22||s.length-d<22)continue;
     const p=sample(s,d,dir),dx=p.x-camera.position.x,dz=p.z-camera.position.z,range=Math.hypot(dx,dz);
     if(range>far+150)continue;
     // Once running, new cars enter outside the central view or at distance.
     const facing=(dx*viewDir.x+dz*viewDir.z)/Math.max(1,range);
     if(!initial&&range<near&&facing>-.15)continue;
     if(active.some(c=>c.s.id===s.id&&c.dir===dir&&Math.abs(c.d-d)<125))continue;
     choices.push({s,d,dir,r,p,range});
    }
   }
  }
  choices.sort((a,b)=>initial?a.range-b.range:b.range-a.range);
  for(const v of choices.slice(0,remaining)){
   const a=targetAsset(v.r,budget);if(!a)continue;
   budget-=a.tris;
   cars.push({id:++serial,s:v.s,d:v.d,dir:v.dir,asset:a,speed:0,cruise:10+v.r*7,hops:0,fade:0,wait:0,retire:false,yaw:Math.atan2(v.p.dx,v.p.dz),pos:v.p});
  }
 }
 function update(camera,seconds){
  if(disposed||!ready||!assets.length)return;
  if(dirty)rebuild();
  const initial=lastSeconds===null,dt=initial?0:clamp(seconds-lastSeconds,0,.12);lastSeconds=seconds;
  // Refresh membership only when needed. Cars are not reselected by distance
  // each frame; each retains its model and local animation state.
  if(initial||Math.floor(seconds)!==Math.floor(seconds-dt))populate(camera,initial);
  const laneGroups=new Map();
  for(const c of cars)if(!c.retire){const k=c.s.id+':'+c.dir;const list=laneGroups.get(k)||[];list.push(c);laneGroups.set(k,list);}
  for(const list of laneGroups.values())list.sort((a,b)=>a.d-b.d);
  const plans=new Map(),approaches=new Map(),clearing=new Map();
  // Only the first car in a lane may request a junction. A car still
  // clearing the junction holds it; waiting cars never hold each other.
  for(const list of laneGroups.values()){
   const front=list.at(-1);
   for(const c of list){
    const startNode=nodes.get(c.dir===1?c.s.a:c.s.b);
    if(startNode?.links.length>2&&c.d<14){
     const occupants=clearing.get(startNode)||[];occupants.push(c);clearing.set(startNode,occupants);
    }
    const remaining=c.s.length-c.d,endNode=nodes.get(c.dir===1?c.s.b:c.s.a),next=choice(c);
    plans.set(c,next);
    if(c!==front||endNode?.links.length<=2||!endNode||remaining>20||!next)continue;
    const outgoing=laneGroups.get(next.s.id+':'+next.dir)||[];
    const exitClear=!outgoing.some(v=>v.d<24);
    c.wait+=dt;
    const requests=approaches.get(endNode)||[];
    requests.push({car:c,exitClear,wait:c.wait,distance:remaining});approaches.set(endNode,requests);
   }
  }
  for(const n of nodes.values())n.owner=visualJunctionOwner(n.owner,clearing.get(n)||[],approaches.get(n)||[]);
  for(const list of laneGroups.values())for(let i=list.length-1;i>=0;i--){
   const c=list[i];if(c.retire)continue;
   const n=nodes.get(c.dir===1?c.s.b:c.s.a),remaining=c.s.length-c.d,lead=list[i+1];
   let desired=c.cruise;
   if(c.s.type!==0)desired*=.75;
   if(lead){const gap=lead.d-c.d;desired=Math.min(desired,Math.max(0,(gap-9)*.65));}
   const next=plans.get(c),junction=n?.links.length>2;
   if(junction){
    if(remaining<34)desired=Math.min(desired,4.5+remaining*.15);
    if(remaining<12){
     if(n.owner!==c)desired=Math.min(desired,Math.max(0,(remaining-7)*.8));
    }
   }
   if(!next&&remaining<28)desired=Math.min(desired,Math.max(0,(remaining-3)*.6));
   c.speed+=clamp(desired-c.speed,-4*dt,2.2*dt);
   let travel=Math.max(0,c.speed*dt);
   if(lead)travel=Math.min(travel,Math.max(0,lead.d-c.d-8));
   if(junction&&n.owner!==c)travel=Math.min(travel,Math.max(0,remaining-7));
   c.d+=travel;
   if(c.d>=c.s.length-.02&&next&&(!junction||n.owner===c)){
    c.d=Math.max(0,c.d-c.s.length);c.s=next.s;c.dir=next.dir;c.hops++;c.wait=0;
   }else if(!next&&remaining<5&&c.speed<.7){
    // At a genuine end of available scenery keep the car parked until it
    // is distant or behind the view; never teleport it to the strip start.
    c.speed=0;
   }
   c.pos=sample(c.s,c.d,c.dir);
   const yaw=Math.atan2(c.pos.dx,c.pos.dz),angle=Math.atan2(Math.sin(yaw-c.yaw),Math.cos(yaw-c.yaw));
   c.yaw+=clamp(angle,-dt*2.4,dt*2.4);
   const range=Math.hypot(c.pos.x-camera.position.x,c.pos.z-camera.position.z);
   if(range>far+200)c.retire=true;
  }
  visibleCount=0;for(const a of assets)a.count=0;
  for(let j=cars.length-1;j>=0;j--){
   const c=cars[j],a=c.asset,p=c.pos;
   const range=Math.hypot(p.x-camera.position.x,p.z-camera.position.z);
   const goal=c.retire?0:1-smooth((range-near)/(far-near));
   c.fade+=clamp(goal-c.fade,-dt*.8,dt*.8);
   if(c.retire&&c.fade<=.001){cars.splice(j,1);continue;}
   if(c.fade<=.001)continue;
   const i=a.count++;visibleCount++;
   dummy.position.set(p.x,nearGroundHeight(world,p.x,p.z,c.s.lod)+.045,p.z);
   dummy.rotation.set(0,c.yaw+a.yaw,0);dummy.scale.setScalar(a.scale);dummy.updateMatrix();
   a.fade.setX(i,c.fade);
   for(const {mesh,local} of a.meshes)mesh.setMatrixAt(i,matrix.multiplyMatrices(dummy.matrix,local));
  }
  for(const a of assets){
   a.fade.needsUpdate=true;
   for(const {mesh} of a.meshes){mesh.count=a.count;mesh.visible=a.count>0;mesh.instanceMatrix.needsUpdate=true;}
  }
 }
 return {start,add,drop,update,get count(){return visibleCount;},dispose(){disposed=true;tiles.clear();cars.length=0;nodes.clear();strips.clear();for(const a of assets)for(const {mesh} of a.meshes){scene.remove(mesh);mesh.dispose();}for(const g of resources)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();assets.length=0;}};
}
