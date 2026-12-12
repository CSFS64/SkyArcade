import * as THREE from '/vendor/three.module.js';
import {GLTFLoader} from '/vendor/addons/loaders/GLTFLoader.js';
import {SimplifyModifier} from '/vendor/addons/modifiers/SimplifyModifier.js';
import {BUILDING_ASSETS,buildingURL,buildingScale} from './building-assets.mjs';
import { elevation, vegetation, contains } from './world-pack.mjs';
import { villageForTile, fieldAt, surfaceAt, hash, nearGroundHeight, villageRoadType } from './countryside-layout.mjs';
// Decorative scenery only. No collision, navigation or gameplay state.
// Keep the actual source silhouette at every LOD. Decimate small static
// primitives only when attributes and bounding extents remain valid.
function meshLOD(part){
 const g=part.geometry,n=g.attributes.position.count;
 if(n<180||n>5000||g.drawRange.count!==Infinity||g.morphAttributes.position?.length)return part;
 const source=g.clone();let reduced=null;
 try{
  reduced=new SimplifyModifier().modify(source,Math.floor(n*.48));
  if(!reduced.attributes.position||reduced.attributes.position.count<12||reduced.attributes.position.count>=n)throw Error('Invalid simplified mesh');
  for(const attr of ['uv','normal','color','uv1','tangent'])if(g.attributes[attr]&&!reduced.attributes[attr])throw Error('Missing '+attr);
  g.computeBoundingBox();reduced.computeBoundingBox();
  const size=g.boundingBox.getSize(new THREE.Vector3()),small=reduced.boundingBox.getSize(new THREE.Vector3());
  if(['x','y','z'].some(axis=>size[axis]>.001&&Math.abs(size[axis]-small[axis])/size[axis]>.12))throw Error('Silhouette changed');
  return {...part,geometry:reduced};
 }catch{reduced?.dispose();return part;}finally{source.dispose();}
}
export async function loadBuildingArt(renderer){
 const loader=new GLTFLoader(),out=[],failures=[];
 for(const a of BUILDING_ASSETS){
  try{
   const {scene:root}=await loader.loadAsync(buildingURL(a));root.updateMatrixWorld(true);
   const bounds=new THREE.Box3().setFromObject(root),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
   const parts=[];let triangles=0;
   root.traverse(o=>{
    if(!o.isMesh)return;
    if(o.isSkinnedMesh||o.isInstancedMesh)throw Error('Animated or instanced source requires static export');
    const geometry=o.geometry,materials=Array.isArray(o.material)?o.material:[o.material];
    if(!geometry.attributes.position)throw Error('Missing mesh positions');
    triangles+=(geometry.index?.count??geometry.attributes.position.count)/3;
    if(materials.length===1)parts.push({geometry,material:materials[0],matrix:o.matrixWorld.clone()});
    else for(const group of geometry.groups){
     const g=geometry.clone();g.clearGroups();g.setDrawRange(group.start,group.count);
     parts.push({geometry:g,material:materials[group.materialIndex],matrix:o.matrixWorld.clone()});
    }
   });
   if(!parts.length||parts.length>96||triangles>100000)throw Error('Source mesh budget exceeded: '+triangles+' triangles, '+parts.length+' parts');
   const scale=buildingScale(a,size),origin=new THREE.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z);
   for(const part of parts)part.matrix.premultiply(origin);
   const lodParts=parts.map(meshLOD),yaw=size.z>size.x?Math.PI/2:0;
   out.push({...a,parts,lodParts,size,scale,yaw});
   console.info('Building art loaded:',a.id,'source',size.toArray(),'scale',scale,'triangles',triangles);
  }catch(e){failures.push(a.id+': '+e.message);console.error('Building art rejected:',a.id,e);}
 }
 // Test branch must not silently reproduce the old buildings.
 if(failures.length)throw Error('Building assets '+out.length+'/'+BUILDING_ASSETS.length+' loaded; '+failures.join('; '));
 return out;
}
export function makeCountryside(scene,world,surfaces={},buildingArt=[]){
 const chunks=new Map(),unit=new THREE.BoxGeometry(1,1,1),dummy=new THREE.Object3D();
 const trimMat=new THREE.MeshStandardMaterial({color:0xffffff,map:surfaces.wood||null,normalMap:surfaces.woodNormal||null,roughnessMap:surfaces.woodRough||null,roughness:.95});
 const roadMats=Object.fromEntries(['asphalt','concrete','gravel','dirt'].map(k=>[k,new THREE.MeshStandardMaterial({map:surfaces[k]||null,normalMap:surfaces[k+'Normal']||null,roughnessMap:surfaces[k+'Rough']||null,color:surfaces[k]?0xffffff:k==='asphalt'?0x62615c:k==='concrete'?0x9b9889:0x82745b,roughness:.93,side:THREE.DoubleSide})]));
 const assets=new Map(buildingArt.map(a=>[a.id,a]));
 function ribbon(batches,point,length,width,material,raise){
  if(length<1)return;const data=batches.get(material)||{vertices:[],uv:[],indices:[]};batches.set(material,data);
  const {vertices,uv,indices}=data,base=vertices.length/3,n=Math.ceil(length/2),cols=3;
  for(let i=0;i<=n;i++)for(let j=0;j<cols;j++){const along=-length/2+length*i/n,off=(j/(cols-1)-.5)*width,q=point(along,off);vertices.push(q.x,nearGroundHeight(world,q.x,q.z)+raise,q.z);uv.push(off/3,along/3);}
  for(let i=0;i<n;i++)for(let j=0;j<cols-1;j++){const a=base+i*cols+j,b=a+cols;indices.push(a,a+1,b,a+1,b+1,b);}
 }
 function flushRibbons(group,batches){for(const [material,{vertices,uv,indices}] of batches){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();const m=new THREE.Mesh(g,material);m.receiveShadow=true;group.add(m);}}
 function batch(group,items){
  if(!items.length)return;const mesh=new THREE.InstancedMesh(unit,trimMat,items.length);
  for(let i=0;i<items.length;i++){const a=items[i];dummy.position.set(a.x,a.y,a.z);dummy.rotation.set(0,a.angle,0);dummy.scale.set(a.w,a.h,a.d);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);mesh.setColorAt(i,new THREE.Color(a.color));}
  mesh.computeBoundingSphere();mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
 }
 function drop(key){const g=chunks.get(key);if(!g)return;scene.remove(g);g.traverse(o=>{if(o.isInstancedMesh)o.dispose();else if(o.isMesh)o.geometry.dispose();});chunks.delete(key);}
 return {drop,get count(){return chunks.size;},add(key,t){
  drop(key);const v=villageForTile(world,t.x,t.z);if(!v)return;
  const group=new THREE.Group(),models=new Map(),trim=[],ribbons=new Map();
  if(t.lod===0){
   const road=roadMats[villageRoadType(world,v)===1/3?'concrete':'asphalt'];
   for(const row of v.rows){
    const mid=(row.start+row.end)/2,point=(u,off)=>v.point(u+mid,v.rowAt(row,u+mid)+off);
    ribbon(ribbons,point,row.end-row.start,row.width+2.6,roadMats.gravel,.055);
    ribbon(ribbons,point,row.end-row.start,row.width,road,.085);
   }
   for(const u of v.cross){const lo=v.rowAt(v.rows[0],u),hi=v.rowAt(v.rows.at(-1),u),point=(along,off)=>v.point(u+off,(lo+hi)/2+along);ribbon(ribbons,point,hi-lo,5,road,.095);}
   for(const lot of v.lots){
    const length=lot.setback+1,mid=lot.front+lot.side*length/2;
    const point=(along,off)=>v.point(lot.u+off,mid+lot.side*along);
    ribbon(ribbons,point,length,lot.kind==='apartment'?4:2.6,roadMats[lot.style>.55?'gravel':'dirt'],.07);
   }
   flushRibbons(group,ribbons);
  }
  for(const a of v.homes){const asset=assets.get(a.assetId);if(!asset)throw Error('Missing building art '+a.assetId);const list=models.get(asset)||[];list.push(a);models.set(asset,list);}
  for(const [asset,homes] of models){
   for(const part of t.lod===0?asset.parts:asset.lodParts){
    const mesh=new THREE.InstancedMesh(part.geometry,part.material,homes.length);
    for(let i=0;i<homes.length;i++){
     const a=homes[i];dummy.position.set(a.x,nearGroundHeight(world,a.x,a.z,t.lod)-.12,a.z);dummy.rotation.set(0,a.angle+asset.yaw,0);dummy.scale.setScalar(asset.scale);dummy.updateMatrix();
     mesh.setMatrixAt(i,new THREE.Matrix4().multiplyMatrices(dummy.matrix,part.matrix));mesh.setColorAt(i,new THREE.Color().setScalar(a.tint));
    }
    mesh.computeBoundingSphere();mesh.castShadow=t.lod===0;mesh.receiveShadow=true;group.add(mesh);
   }
  }
  if(t.lod===0)for(const lot of v.lots){
   if(lot.kind==='apartment'||lot.style<.22)continue;
   const back=lot.v+lot.side*(lot.depth/2+3),left=lot.u-lot.width/2+.8,right=lot.u+lot.width/2-.8;
   let prev=null;
   for(let u=left;u<=right+.01;u+=2.4){const q=v.point(u,back),y=nearGroundHeight(world,q.x,q.z);
    trim.push({...q,y:y+.55,w:.13,h:1.1,d:.13,color:0x76654e,angle:0});
    if(prev)for(const h of [.38,.82])trim.push({x:(q.x+prev.x)/2,z:(q.z+prev.z)/2,y:(y+prev.y)/2+h,w:Math.hypot(q.x-prev.x,q.z-prev.z),h:.10,d:.12,color:0x8d7859,angle:-Math.atan2(q.z-prev.z,q.x-prev.x)});
    prev={...q,y};
   }
  }
  batch(group,trim);scene.add(group);chunks.set(key,group);
 },dispose(){
  for(const k of [...chunks.keys()])drop(k);unit.dispose();trimMat.dispose();for(const m of Object.values(roadMats))m.dispose();
  const geometries=new Set(),materials=new Set(),textures=new Set();
  for(const a of buildingArt)for(const p of [...a.parts,...a.lodParts]){geometries.add(p.geometry);materials.add(p.material);for(const t of Object.values(p.material))if(t?.isTexture)textures.add(t);}
  for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();
 }};
}

// Local ornamental grass. No physics or placement data is exported. The
// visible ground follows the same triangulated surface as the near tile mesh.
export function makeGroundCover(scene,world,grass=null){
 const points=[],indices=[],uv=[];
 // Three crossed tapered tufts, with uneven blade tips. Single batched draw.
 for(let i=0;i<3;i++){const a=i*Math.PI/3,co=Math.cos(a),si=Math.sin(a),k=points.length/3;
  if(grass)points.push(-.58*co,0,-.58*si,.58*co,0,.58*si,.58*co,1.16,.58*si,-.58*co,1.16,-.58*si);
  else points.push(-.36*co,0,-.36*si,.36*co,0,.36*si,.18*co,.55,.18*si,-.16*co,.82,-.16*si);
  uv.push(0,0,1,0,1,1,0,1);
  indices.push(k,k+1,k+2,k,k+2,k+3);
 }
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(indices);geo.computeVertexNormals();
 const mat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,side:THREE.DoubleSide,map:grass,alphaTest:grass?0.40:0});const cap=13000,mesh=new THREE.InstancedMesh(geo,mat,cap),d=new THREE.Object3D(),color=new THREE.Color();
 mesh.count=0;mesh.visible=false;mesh.receiveShadow=true;mesh.castShadow=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);
 let last='',lastCount=0;
 return {get count(){return lastCount;},update(camera){const x=camera.position.x,z=camera.position.z,h=elevation(world,x,z);if(camera.position.y-h>90||!contains(world,x,z)){mesh.visible=false;last='';lastCount=0;return;}
  const step=1.65,ix=Math.floor(x/step),iz=Math.floor(z/step),key=`${Math.floor(ix/10)},${Math.floor(iz/10)}`;if(key===last)return;last=key;let count=0;const cx=Math.floor(ix/10)*10,cz=Math.floor(iz/10)*10,villages=new Map();
  for(let j=-56;j<=56&&count<cap;j++)for(let i=-56;i<=56&&count<cap;i++){if(i*i+j*j>56*56)continue;const gx=cx+i,gz=cz+j,px=(gx+hash(gx,gz,world.seed+350))*step,pz=(gz+hash(gx,gz,world.seed+351))*step;
   if(!contains(world,px,pz))continue;const tx=Math.floor(px/world.tileSize),tz=Math.floor(pz/world.tileSize),tile=`${tx},${tz}`;if(world.tiles?.[tile]?.albedo||world.tiles?.[tile]?.vegetation)continue;
   const py=nearGroundHeight(world,px,pz);if(py<3)continue;const forest=vegetation(world,px,pz);if(!villages.has(tile))villages.set(tile,villageForTile(world,tx,tz));const f=surfaceAt(world,px,pz,fieldAt(world,px,pz),py,forest,villages.get(tile));
   if(f.road>.18||f.yard>.65||forest>.92||f.kind===2&&f.verge<.25)continue;
   const chance=f.verge>.3?.98:forest>.45?.70:f.kind===3||f.kind===5?.93:f.kind===0?.84:f.kind===1?.57:.45;if(hash(gx,gz,world.seed+352)>chance)continue;
   const r=hash(gx,gz,world.seed+353);d.position.set(px,py-.06,pz);d.rotation.set(0,r*Math.PI*2,0);const scale=f.kind===0?.70+r*.40:f.kind===1?.45+r*.45:.75+r*.85;
   d.scale.set(scale,scale*(f.kind===0?1.15:.65+r*.60),scale);d.updateMatrix();mesh.setMatrixAt(count,d.matrix);color.setHex(grass?(f.kind===1?0xd3c2a0:r>.5?0xc1d0a2:0x9eaa79):(f.kind===1?0xa89b65:r>.5?0x717c43:0x8a8951));mesh.setColorAt(count++,color);
  }
  mesh.count=count;mesh.visible=count>0;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;if(count)mesh.computeBoundingSphere();lastCount=count;
 },dispose(){scene.remove(mesh);mesh.dispose();geo.dispose();mat.dispose();grass?.dispose();}};
}
