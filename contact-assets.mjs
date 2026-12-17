// Read position streams from the same local assets as the browser. No texture
// decoding, network requests, WebGL or exported duplicate collision meshes.
import {readFileSync,existsSync} from 'node:fs';
import {Box3,Matrix4,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {BUILDING_ASSETS,buildingScale} from './public/building-assets.mjs';
import {VEHICLE_ART} from './public/vehicle-art.mjs';
import {YARD_ART} from './public/yard-art.mjs';
import {batches} from './flight-contact.mjs';

const base=new URL('./public/assets/models/',import.meta.url);
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function readScene(path){
 const url=new URL(path,base);
 if(!existsSync(url))return null;
 const data=readFileSync(url),packed=path.endsWith('.glb');
 const n=packed?data.readUInt32LE(12):0;
 const g=JSON.parse(packed?data.subarray(20,20+n):data);
 delete g.images;delete g.textures;delete g.materials;delete g.samplers;
 for(const m of g.meshes)for(const p of m.primitives)delete p.material;

 let bin;
 if(packed)bin=data.subarray(28+n);
 else{
  const file=new URL(g.buffers[0].uri,url);
  if(!file.href.startsWith(new URL('.',url).href))throw Error('Unexpected model buffer');
  bin=readFileSync(file);
  delete g.buffers[0].uri;
 }
 const raw=Buffer.from(JSON.stringify(g)),json=Buffer.alloc((raw.length+3)&~3,32);
 raw.copy(json);
 const glb=Buffer.alloc(28+json.length+bin.length);
 glb.write('glTF');glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8);
 glb.writeUInt32LE(json.length,12);glb.write('JSON',16);json.copy(glb,20);
 glb.writeUInt32LE(bin.length,20+json.length);glb.write('BIN',24+json.length);bin.copy(glb,28+json.length);
 const {scene}=await loader.parseAsync(glb.buffer,'');
 scene.updateMatrixWorld(true);return scene;
}
function asset(root,filter=null,keep=false){
 const box=new Box3(),meshes=[];
 root.traverse(o=>{
  if(!o.isMesh)return;
  if(filter){let p=o;while(p&&!filter.test(p.name))p=p.parent;if(!p)return;}
  o.geometry.computeBoundingBox();
  box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));meshes.push(o);
 });
 if(!meshes.length)return null;
 const size=box.getSize(new Vector3()),mid=box.getCenter(new Vector3());
 const transform=keep?new Matrix4():new Matrix4().makeTranslation(-mid.x,-box.min.y,-mid.z);
 const triangles=[],p=new Vector3();
 for(const mesh of meshes){
  const g=mesh.geometry,m=transform.clone().multiply(mesh.matrixWorld);
  const attr=g.attributes.position,N=g.index?.count??attr.count,points=new Float32Array(N*3);
  for(let i=0;i<N;i++)p.fromBufferAttribute(attr,g.index?g.index.getX(i):i).applyMatrix4(m).toArray(points,i*3);
  triangles.push(...batches(points,32));
 }
 return {triangles,size,mid,box,...(keep?{localBox:box.clone()}:{})};
}
export async function contactAssets(){
 await MeshoptDecoder.ready;
 const kit=await readScene('village-kit/village-kit.glb'),buildings=new Map(),vehicles=new Map(),yard=[],props=new Map();
 // Blender street furniture keeps its authored origin (ground centre, or the pole axis for lamp arms).
 const furniture=await readScene('village-kit/props.glb');
 if(furniture)for(const node of furniture.children){const a=asset(node,null,true);if(a)props.set(node.name,a);}
 for(const node of kit.children){
  const near=node.getObjectByName(node.name+'-near'),a=asset(near);
  const info=JSON.parse(node.userData.kit),f=info.front;
  a.baseRects=(info.baseRects||[]).map(r=>({x:r.x-a.mid.x,z:r.z-a.mid.z,w:r.w,d:r.d}));
  if(f)a.front={x0:f.x0-a.mid.x,x1:f.x1-a.mid.x,z:f.z-a.mid.z,eave:f.eave-a.box.min.y};
  buildings.set(node.name,a);
 }
 for(const spec of BUILDING_ASSETS.filter(a=>a.kind==='apartment')){
  const root=await readScene('buildings/'+spec.id+'.glb');
  if(!root)continue;
  const a=asset(root);
  buildings.set('sk-'+spec.id,{...a,scale:buildingScale(spec,a.size),yaw:a.size.z>a.size.x?Math.PI/2:0});
 }
 for(const spec of VEHICLE_ART){
  const root=await readScene('vehicles/'+spec.id+'.glb');
  if(!root)continue;
  const a=asset(root),{x,y,z}=a.size;
  const scale=Math.min(spec.length/Math.max(x,z),2.65/Math.min(x,z),3.4/y);
  vehicles.set(spec.id,{...spec,...a,yaw:x>z?Math.PI/2:0,scale});
 }
 for(const spec of YARD_ART){
  if(spec.kind==='plant'||spec.kind==='weed')continue;
  const root=await readScene(spec.id+'/tree.gltf');
  if(!root)continue;
  const a=asset(root,spec.nodes?new RegExp(spec.nodes):null);
  if(a)yard.push({...spec,...a,scale:spec.height/a.size.y});
 }
 return {buildings,vehicles,yard,props};
}
