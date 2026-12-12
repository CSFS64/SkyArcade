import * as THREE from '/vendor/three.module.js';
import {OrbitControls} from '/vendor/addons/controls/OrbitControls.js';
import {GLTFLoader} from '/vendor/addons/loaders/GLTFLoader.js';
import {BUILDING_ASSETS,buildingURL} from './building-assets.mjs';
import {FACADE_TEXTURES} from './village-visual.mjs';
import {makeOriginalVillageArt} from './village-original-art.mjs';

const byId=id=>document.getElementById(id);
const status=byId('status'),select=byId('asset'),lod=byId('lod'),stage=byId('stage');
async function main(){
 const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;stage.append(renderer.domElement);
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x343b40);
 const camera=new THREE.PerspectiveCamera(39,1,.01,500),controls=new OrbitControls(camera,renderer.domElement);
 controls.enableDamping=true;
 scene.add(new THREE.HemisphereLight(0xffffff,0x8d8479,2.1));const key=new THREE.DirectionalLight(0xfff4e6,2.2);key.position.set(4,7,3);scene.add(key);const fill=new THREE.DirectionalLight(0xcad8e4,.65);fill.position.set(-5,3,-4);scene.add(fill);
 const loader=new THREE.TextureLoader(),surfaces={},missing=[];
 await Promise.all(['wood','foundation',...Object.keys(FACADE_TEXTURES)].flatMap(k=>['','Normal','Rough'].map(async suffix=>{
  const path='/assets/surfaces/'+k+(suffix?'-'+suffix.toLowerCase():'')+'.jpg';
  try{const t=await loader.loadAsync(path);t.colorSpace=suffix?THREE.NoColorSpace:THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());surfaces[k+suffix]=t;}catch{missing.push(path);}
 })));
 const art=makeOriginalVillageArt(surfaces),gltf=new GLTFLoader(),imported=new Map();
 const add=(id,title)=>{const o=document.createElement('option');o.value=id;o.textContent=title;select.append(o);};
 for(const a of BUILDING_ASSETS)add(a.id,a.title);
 for(const a of art.assets.values())add(a.id,a.id);
 let current=null,serial=0;
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();status.textContent='WebGL 上下文丢失，请重新加载检查页面。';renderer.setAnimationLoop(null);});
 function frame(){if(!current)return;const b=new THREE.Box3().setFromObject(current),c=b.getCenter(new THREE.Vector3()),size=b.getSize(new THREE.Vector3()),r=Math.max(size.x,size.y,size.z);controls.target.copy(c);camera.position.copy(c).add(new THREE.Vector3(1,.65,1.3).multiplyScalar(r*1.4));camera.near=Math.max(.005,r/5000);camera.far=Math.max(100,r*50);camera.updateProjectionMatrix();controls.update();}
 async function show(){
  const id=select.value,job=++serial;status.textContent='加载 '+id+'…';if(current){scene.remove(current);current=null;}
  try{
   const a=art.assets.get(id);let group=new THREE.Group(),triangles=0,meshes=0;
   lod.disabled=!a;
   if(a){for(const p of lod.value==='far'?a.lodParts:a.parts){const m=new THREE.Mesh(p.geometry,p.material);m.applyMatrix4(p.matrix);group.add(m);}}
   else{
    let src=imported.get(id);if(!src){const item=BUILDING_ASSETS.find(x=>x.id===id);src=(await gltf.loadAsync(buildingURL(item))).scene;imported.set(id,src);}
    group.add(src.clone(true));
   }
   if(job!==serial)return;
   group.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(group),size=b.getSize(new THREE.Vector3());
   if(![size.x,size.y,size.z].every(n=>Number.isFinite(n)&&n>0))throw Error('模型尺寸异常');
   group.traverse(o=>{if(o.isMesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;}});
   scene.add(group);current=group;frame();status.textContent=id+'\n网格：'+meshes+'\n三角面：'+Math.round(triangles)+'\n模型原始尺寸：'+size.toArray().map(n=>n.toFixed(2)).join(' × ')+'\n'+(missing.length?'缺失材质（原创建筑库）：\n'+missing.sort().join('\n'):'原创建筑材质：全部加载');
  }catch(e){if(job===serial)status.textContent='加载失败：'+id+'\n'+e.message;}
 }
 select.onchange=show;lod.onchange=show;byId('reset').onclick=frame;
 function resize(){const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
 new ResizeObserver(resize).observe(stage);resize();renderer.setAnimationLoop(()=>{if(document.hidden)return;controls.update();renderer.render(scene,camera);});
 await show();
}
main().catch(e=>{status.textContent='预览初始化失败：'+e.message;console.error(e);});
