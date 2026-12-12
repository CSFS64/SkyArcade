import * as THREE from '/vendor/three.module.js';
import {GLTFLoader} from '/vendor/addons/loaders/GLTFLoader.js';
import {BUILDING_ASSETS,buildingURL,chooseBuilding} from './building-assets.mjs';
import { elevation, vegetation, contains } from './world-pack.mjs';
import { villageForTile, fieldAt, surfaceAt, hash, nearGroundHeight } from './countryside-layout.mjs';
// Decorative scenery only. No collision, navigation or gameplay state.
export async function loadBuildingArt(){
 const loader=new GLTFLoader(),out=[];
 for(const a of BUILDING_ASSETS){
  try{
   const {scene:root}=await loader.loadAsync(buildingURL(a));root.updateMatrixWorld(true);
   const bounds=new THREE.Box3().setFromObject(root),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
   const parts=[];let triangles=0,unsupported=false;
   root.traverse(o=>{if(!o.isMesh)return;if(o.isSkinnedMesh||o.isInstancedMesh||Array.isArray(o.material)){unsupported=true;return;}
    triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
    parts.push({geometry:o.geometry,material:o.material,matrix:o.matrixWorld.clone()});
   });
   if(unsupported||!parts.length||parts.length>16||triangles>20000||![size.x,size.y,size.z].every(n=>Number.isFinite(n)&&n>.001))throw Error('model outside scenery mesh budget');
   const origin=new THREE.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z);
   for(const part of parts)part.matrix.premultiply(origin);
   out.push({...a,parts,size});console.info('Building art:',a.title,'by',a.author);
  }catch(e){console.warn('Optional building art unavailable:',a.id,e.message);}
 }
 return out;
}
export function makeCountryside(scene,world,surfaces={},buildingArt=[]){
 const chunks=new Map(),unit=new THREE.BoxGeometry(1,1,1),dummy=new THREE.Object3D();
 const roof=new THREE.BufferGeometry();const vertices=[-.5,0,-.5,.5,0,-.5,.5,0,.5,-.5,0,.5,-.5,1,0,.5,1,0];
 roof.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));roof.setIndex([0,4,5,0,5,1,4,3,2,4,2,5,0,3,4,1,5,2,0,1,2,0,2,3]);roof.computeVertexNormals();
 const wallMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95}),roofMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.92,side:THREE.DoubleSide,flatShading:true}),trimMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.92}),wireMat=new THREE.LineBasicMaterial({color:0x55534a,transparent:true,opacity:.70});
 const roadMats=Object.fromEntries(['asphalt','concrete','gravel'].map(k=>[k,new THREE.MeshStandardMaterial({map:surfaces[k]||null,color:surfaces[k]?0xffffff:k==='asphalt'?0x62615c:k==='concrete'?0x9b9889:0x82745b,roughness:.93,side:THREE.DoubleSide})]));
 function ribbon(group,v,width,material,raise){
  const vertices=[],uv=[],indices=[],n=Math.ceil(v.half*2/2),cols=5;
  for(let i=0;i<=n;i++){const u=-v.half+2*v.half*i/n,taper=Math.min(1,(v.half-Math.abs(u))/7);const w=width*(.18+.82*taper);for(let j=0;j<cols;j++){const off=(j/(cols-1)-.5)*w,q=v.point(u,off);vertices.push(q.x,nearGroundHeight(world,q.x,q.z)+raise,q.z);uv.push(off/3,u/3);}}
  for(let i=0;i<n;i++)for(let j=0;j<cols-1;j++){const a=i*cols+j,b=a+cols;indices.push(a,a+1,b,a+1,b+1,b);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();const m=new THREE.Mesh(g,material);m.receiveShadow=true;group.add(m);
 }
 const palettes=[0x7a4840,0x6b5144,0x85847a,0x575a58,0x96695a],walls=[0xc5b9a3,0xa7a18f,0xc2b7a3,0x9e8674,0xb6b7ae];
 function batch(group,geo,mat,items){if(!items.length)return;const mesh=new THREE.InstancedMesh(geo,mat,items.length);for(let i=0;i<items.length;i++){const a=items[i];dummy.position.set(a.x,a.y,a.z);dummy.rotation.set(0,a.angle,0);dummy.scale.set(a.w,a.h,a.d);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);mesh.setColorAt(i,new THREE.Color(a.color));}mesh.computeBoundingSphere();mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);}
 function drop(key){const g=chunks.get(key);if(!g)return;scene.remove(g);g.traverse(o=>{if(o.isInstancedMesh)o.dispose();else if(o.isLineSegments||o.isMesh)o.geometry.dispose();});chunks.delete(key);}
 return {drop,get count(){return chunks.size;},add(key,t){drop(key);const v=villageForTile(world,t.x,t.z);if(!v)return;const group=new THREE.Group(),body=[],tops=[],trim=[],lines=[],models=new Map();const angle=-v.angle;
 if(t.lod===0){const type=hash(t.x,t.z,world.seed+236)>.7?'concrete':'asphalt';ribbon(group,v,9,roadMats.gravel,.10);ribbon(group,v,6,roadMats[type],.17);}
 function part(list,x,z,y,w,h,d,color,a=angle){list.push({x,z,y,w,h,d,color,angle:a});}
 // Fit to the same analytical surface as the map; low plinth hides modest LOD differences.
 for(let i=0;i<v.homes.length;i++){const a=v.homes[i],y=elevation(world,a.x,a.z),base=y-.65,H=a.h+.65;const c=walls[Math.floor(a.roof*walls.length)],r=palettes[Math.floor(a.roof*palettes.length)];
  const asset=t.lod===0&&!a.shed?chooseBuilding(buildingArt,a.kind||'house',a.roof):null;
  if(asset){const list=models.get(asset)||[];list.push(a);models.set(asset,list);continue;}
  part(body,a.x,a.z,base+H/2,a.w,H,a.d,c);part(tops,a.x,a.z,y+a.h,a.w+.55,a.shed?1.05:2.1,a.d+.65,r);
  if(t.lod===0&&!a.shed){for(const side of [-1,1])for(const u of [-.25,.25]){const q=v.point(a.u+a.w*u,a.v+side*(a.d/2+.05));part(trim,q.x,q.z,y+1.85,.85,1.05,.10,0x424b4a);}
   const q=v.point(a.u,a.v-Math.sign(a.v)*(a.d/2+.08));part(trim,q.x,q.z,y+1.05,.9,2.1,.10,0x69574b);}
 }
 // Small garden fences; kept off the road and away from doorways.
 if(t.lod===0)for(const a of v.homes){if(a.shed||hash(Math.round(a.x),Math.round(a.z),world.seed+390)<.40)continue;
  const sign=Math.sign(a.v),back=a.v+sign*(a.d/2+5),left=a.u-a.w/2-2,right=a.u+a.w/2+2;
  const posts=[];for(let u=left;u<=right+.01;u+=2.2){const q=v.point(u,back),y=nearGroundHeight(world,q.x,q.z);part(trim,q.x,q.z,y+.55,.12,1.1,.12,0x76654e);posts.push({...q,y});}
  for(let i=1;i<posts.length;i++){const a=posts[i-1],b=posts[i],len=Math.hypot(b.x-a.x,b.z-a.z);for(const h of [.38,.82]){const x=(a.x+b.x)/2,z=(a.z+b.z)/2,y=(a.y+b.y)/2+h;part(trim,x,z,y,len,.09,.10,0x8d7859);}}
 }
 // Small decorative roadside poles and hanging wire in the hamlet; one line batch.
 if(t.lod<=1){let prev=null;for(let u=-v.half+8;u<=v.half-8;u+=35){const q=v.point(u,7.5),y=elevation(world,q.x,q.z);part(trim,q.x,q.z,y+2.8,.24,5.6,.24,0x77776b);part(trim,q.x,q.z,y+5.35,.95,.12,.18,0x747467,angle+Math.PI/2);
  if(prev&&t.lod===0){for(const off of [-.35,.35]){let last=null;for(let j=0;j<=5;j++){const f=j/5,point={x:prev.x+(q.x-prev.x)*f-v.si*off,z:prev.z+(q.z-prev.z)*f+v.co*off,y:prev.y+(y-prev.y)*f+5.35-.55*4*f*(1-f)};if(last)lines.push(last.x,last.y,last.z,point.x,point.y,point.z);last=point;}}}prev={...q,y};}}
 // Near tiles use the licensed meshes, with shared geometry/materials and
 // uniform fit to the decorative footprint. Far LOD retains lightweight art.
 for(const [asset,homes] of models){
  for(const part of asset.parts){
   const mesh=new THREE.InstancedMesh(part.geometry,part.material,homes.length);
   for(let i=0;i<homes.length;i++){
    const a=homes[i],scale=Math.min(a.w/asset.size.x,a.d/asset.size.z);
    dummy.position.set(a.x,nearGroundHeight(world,a.x,a.z)-.08,a.z);dummy.rotation.set(0,angle,0);dummy.scale.setScalar(scale);dummy.updateMatrix();
    mesh.setMatrixAt(i,new THREE.Matrix4().multiplyMatrices(dummy.matrix,part.matrix));
   }
   mesh.computeBoundingSphere();mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
  }
 }
 batch(group,unit,wallMat,body);batch(group,roof,roofMat,tops);batch(group,unit,trimMat,trim);if(lines.length){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(lines,3));group.add(new THREE.LineSegments(g,wireMat));}
 scene.add(group);chunks.set(key,group);
 },dispose(){for(const k of [...chunks.keys()])drop(k);unit.dispose();roof.dispose();wallMat.dispose();roofMat.dispose();trimMat.dispose();wireMat.dispose();for(const m of Object.values(roadMats))m.dispose();const geometries=new Set(),materials=new Set(),textures=new Set();for(const a of buildingArt)for(const p of a.parts){geometries.add(p.geometry);materials.add(p.material);for(const t of Object.values(p.material))if(t?.isTexture)textures.add(t);}for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();}};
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
