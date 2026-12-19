import {makeStreetContact} from './street-contact.mjs';
import {streetFinish,turfUniforms} from './summer-surfaces.mjs';
import {makeClaims,circle} from './placement.mjs';
import {STREET_LIMITS,streetFixtures} from './street-art.mjs';
import {windMaterial,WIND} from './wind.mjs';
import {GROUND_AREAS,GROUND_AREAS_VERSION,setGroundAreas,groundCover} from './ground-areas.mjs';
import * as THREE from '/vendor/three.module.js';
import {GLTFLoader} from '/vendor/addons/loaders/GLTFLoader.js';
import {SimplifyModifier} from '/vendor/addons/modifiers/SimplifyModifier.js';
import {mergeGeometries} from '/vendor/addons/utils/BufferGeometryUtils.js';
import {YARD_ART} from './yard-art.mjs';
import {ROAD_SURFACES,roadVisual} from './road-art.mjs';
import {parkedFinish,visualFamily,selectVisual,edgeBlend,visualSkirt,FAMILIES,SCENE_PROFILE,WALK_LOD,walkDetailDistance,INTERIOR_NIGHT,mapReference,KIT_UV_SPAN} from './village-visual.mjs';
import {makeOriginalVillageArt} from './village-original-art.mjs';
import {makeSettlementArt} from './settlement-art.mjs';
import {isPaved,isHomestead,SETTLEMENT_PROXIES} from './settlement-catalog.mjs';
import {makeProxyBuffers,appendProxy,boundsProxy} from './building-proxy.mjs';
import {villageLife,houseLinks,LIFE_TILES,populateYard,PROP_KINDS,PATCH_MATERIALS} from './village-life.mjs';
import {picketPixels,chainPixels,leafyPixels,cornPixels,slabPixels,paverPixels} from './life-textures.mjs';
import {BUILDING_ASSETS,buildingURL,buildingScale,batchBuildingParts,bakePartMatrices} from './building-assets.mjs';
import { elevation, vegetation, contains } from './world-pack.mjs';
import { villageForTile, fieldAt, surfaceAt, hash, nearGroundHeight, villageRoadType, footingHeights, scenicRoadPaths } from './countryside-layout.mjs';
import { THERMAL_CLASS, THERMAL_PROFILE, setThermalFrame, buildingThermalClass } from './thermal.mjs';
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
// Blender-built village houses (scripts/blender/village-kit.py), meshopt-compressed. Optional: without it
// makeOriginalVillageArt falls back to the procedural houses.
export const VILLAGE_KIT_URL='/assets/models/village-kit/village-kit.glb';
export async function loadVillageKit(){
 try{
  const {MeshoptDecoder}=await import('/vendor/addons/libs/meshopt_decoder.module.js');await MeshoptDecoder.ready;
  const {scene}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(VILLAGE_KIT_URL);scene.updateMatrixWorld(true);
  console.info('Village kit loaded:',scene.children.length,'house variants');return scene;
 }catch(e){console.warn('Village kit unavailable, using procedural houses:',e.message);return null;}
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
   const reduced=parts.map(meshLOD),batched=bakePartMatrices(batchBuildingParts(parts,mergeGeometries)),lodParts=bakePartMatrices(batchBuildingParts(reduced,mergeGeometries)),yaw=size.z>size.x?Math.PI/2:0;
   const retained=new Set([...batched,...lodParts].map(p=>p.geometry));
   for(const g of new Set([...parts,...reduced].map(p=>p.geometry)))if(!retained.has(g))g.dispose();
   out.push({...a,parts:batched,lodParts,size,scale,yaw});
   console.info('Building art loaded:',a.id,'source',size.toArray(),'scale',scale,'triangles',triangles,'batches',parts.length+' → '+batched.length,'LOD',lodParts.length);
  }catch(e){failures.push(a.id+': '+e.message);console.error('Building art rejected:',a.id,e);}
 }
 // Test branch must not silently reproduce the old buildings.
 if(failures.length)throw Error('Building assets '+out.length+'/'+BUILDING_ASSETS.length+' loaded; '+failures.join('; '));
 out.villageKit=await loadVillageKit();
 return out;
}
// Optional licensed props never replace required building meshes.
// Parked cars reuse the civilian vehicle models already loaded by the traffic (see setParkedArt).
import {PARKED_CARS} from './vehicle-art.mjs';
export {PARKED_CARS};
export async function loadYardArt(){
 const loader=new GLTFLoader(),out=[];let shrubFallback=null;
 for(const a of YARD_ART){
  let root=null;
  try{
   ({scene:root}=await loader.loadAsync('/assets/models/'+a.id+'/tree.gltf'));root.updateMatrixWorld(true);
   const parts=[];let triangles=0;
   // Some sources hold several variants: a.nodes picks one by node name.
   const pick=a.nodes?new RegExp(a.nodes):null,named=o=>{for(let p=o;p;p=p.parent)if(pick.test(p.name||''))return true;return false;};
   root.traverse(o=>{if(!o.isMesh)return;if(pick&&!named(o))return;if(o.isSkinnedMesh||o.isInstancedMesh||Array.isArray(o.material))return;
    if(!o.geometry.attributes.position)return;
    triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
    parts.push({geometry:o.geometry,material:o.material,matrix:o.matrixWorld.clone()});
   });
   // Bounds of the selected parts only.
   const bounds=new THREE.Box3(),box=new THREE.Box3();for(const p of parts){p.geometry.computeBoundingBox();bounds.union(box.copy(p.geometry.boundingBox).applyMatrix4(p.matrix));}
   const size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
   if(a.id==='shrub_01'&&triangles>28000)shrubFallback=a;
   if(!parts.length||parts.length>12||triangles>28000||size.y<.001||!Number.isFinite(size.y))throw Error('Prop outside detail budget: '+triangles+' triangles');
   const origin=new THREE.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z);
   for(const part of parts)part.matrix.premultiply(origin);
   // Low rosettes can be several times wider than they are tall.
   // Keep a single weed from spreading across a whole gate or footway.
   const herb=SCENE_PROFILE.walk&&a.kind==='weed'&&!a.id.startsWith('shrub');
   const scale=Math.min(a.height/size.y,herb?.58/Math.max(size.x,size.z):Infinity);
   out.push({...a,parts,scale});console.info('Yard art loaded:',a.id,triangles);
  }catch(e){if(a!==shrubFallback)console.warn('Optional yard art:',a.id,e.message);else console.info('Yard art over budget; trying low-poly shrub fallback:',a.id);if(root)root.traverse(o=>{if(o.isMesh){o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material]){for(const t of Object.values(m))if(t?.isTexture)t.dispose();m.dispose();}}});}
 }
 if(shrubFallback){
  const low=out.find(a=>a.id==='shrub_02');
  if(low){out.unshift({...shrubFallback,parts:low.parts,scale:low.scale*shrubFallback.height/low.height});console.info('Yard art fallback: shrub_01 uses shrub_02 geometry at its own height');}
  else console.warn('Optional yard art: shrub_01 over budget and shrub_02 unavailable');
 }
 if(SCENE_PROFILE.walk){
  const {scene}=await loader.loadAsync('/assets/models/village-kit/street.glb');
  scene.updateMatrixWorld(true);
  for(const id of Object.keys(STREET_LIMITS)){
   if(id==='flag')continue; // cloth, from props.glb
   const part=scene.getObjectByName(id);
   if(!part?.isMesh)throw Error('Missing street mesh '+id);
   if(id==='sapling'){
    part.material=part.material.clone();
    windMaterial(part.material,{amp:.09,height:2.1});
   }
   part.material.map.anisotropy=8;
   out.push({id,kind:'street',scale:1,parts:[{geometry:part.geometry,material:part.material,matrix:part.matrixWorld.clone()}]});
  }
 }
 // Blender street furniture (scripts/blender/street-props.py): materials are assigned per surface role in
 // makeCountryside, where the surface textures are known.
 try{
  const {MeshoptDecoder}=await import('/vendor/addons/libs/meshopt_decoder.module.js');await MeshoptDecoder.ready;
  const {scene}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(PROPS_URL);scene.updateMatrixWorld(true);
  for(const id of [...PROP_KINDS,'flag']){
   const node=scene.getObjectByName(id);if(!node){console.warn('Missing street prop',id);continue;}
   const parts=[];node.traverse(o=>{if(o.isMesh)parts.push({geometry:o.geometry,material:o.material,matrix:o.matrixWorld.clone(),role:String(o.material?.name||'paint').replace(/\.\d+$/,'')});});
   out.push({id,kind:id==='flag'?'street':'prop',scale:1,parts,blender:true});
  }
 }catch(e){console.warn('Optional street props unavailable:',e.message);}
 return out;
}
export const PROPS_URL='/assets/models/village-kit/props.glb';
// Instances kept near the camera and how far each kind is drawn.
const PROP_LIMITS={'mailbox-a':[30,60],'mailbox-b':[30,60],'mailbox-c':[30,60],kiosk:[4,200],goal:[8,150],hoop:[8,150],domino:[12,110],bench:[40,90],'bench-plain':[40,80],urn:[30,70],bins:[10,170],swing:[8,150],slide:[8,150],carousel:[8,150],climber:[8,150],sandbox:[8,150],bars:[8,150],
 'garage-a':[40,230],'garage-b':[40,230],'garage-c':[40,230],busstop:[3,230],memorial:[2,270],well:[12,130],'lamp-arm':[60,210],lamppost:[40,260],'branch-a':[60,45],'branch-b':[60,45],stump:[30,60]};
// GLSL value noise shared by the ground patches and the road edges.
const EDGE_NOISE=`
float edgeHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float edgeNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(edgeHash(i),edgeHash(i+vec2(1,0)),f.x),mix(edgeHash(i+vec2(0,1)),edgeHash(i+vec2(1,1)),f.x),f.y);}
`;
// One photographic repeat contains 4 x 4 slabs. Interpolate the metric strip
// coordinates across bends and ramps, keeping the outer joints at the edges.
// The existing colour stream holds [courses across, metres per course, seed].
// Zero courses mark the vertical and horizontal faces of the kerbstones.
function pavingMaterial(m,photo){
 if(!photo)m.map.repeat.set(2,2); // fallback atlas is 2 x 2
 m.normalScale.setScalar(.72);
 m.onBeforeCompile=sh=>{
  sh.uniforms.pavingRange=SCENE_PROFILE.range;
  sh.vertexShader='attribute vec3 color;varying vec3 vPaving;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vPaving=color;');
  sh.fragmentShader='uniform float pavingRange;varying vec3 vPaving;\n'+EDGE_NOISE+
   sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec2 grid=vMapUv*${photo?'4.':'2.'};
    vec2 scale=fwidth(grid);
    bool kerb=vPaving.x<.5;
    vec2 metres=grid*vPaving.y;
    // Quantize before hashing: interpolation noise in a nominally constant seed
    // would otherwise amplify into a moving pattern on oblique slabs.
    float seed=floor(vPaving.z*81.+.5);
    float closePaving=1.-smoothstep(9.,41.,length(vViewPosition)/pavingRange);
    float luma=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
    vec3 stone=mix(diffuseColor.rgb,luma*vec3(1.105,1.04,.947),.78);
    diffuseColor.rgb=stone*${photo?'1.54':'1.'};
    if(closePaving>0.){
     vec2 id=floor(grid)+seed;
     vec2 margin=abs(fract(grid+.5)-.5);
     float age=edgeHash(id);
     float chips=edgeNoise(metres*26.+seed);
     float patina=edgeNoise(metres*1.63+seed);
     float recess=.009+.008*chips;
     vec2 aa=clamp(scale,.001,.15);
     vec2 groove=(1.-smoothstep(vec2(.0),aa+recess,margin))*min(vec2(1.),vec2(.021)/aa);
     float joint=kerb?groove.x:max(groove.x,groove.y);
     float verge=kerb?0.:1.-smoothstep(.0,.25,(vPaving.x-grid.y)*vPaving.y+.095*(patina-.5));
     float gutter=kerb?0.:1.-smoothstep(.0,.18,metres.y);
     float dirt=clamp(.46*joint+.27*verge+.21*gutter,0.,1.);
     float detail=1.-smoothstep(.06,.22,length(scale));
     vec3 worn=diffuseColor.rgb*(1.+(.18*(age-.5)+.17*(chips-.5))*detail+.16*(patina-.5));
     worn*=1.-vec3(.77,.88,.98)*dirt;
     float moss=smoothstep(.49,.74,patina)*min(1.,joint+verge);
     worn=mix(worn,vec3(.074,.079,.036),.42*moss);
     diffuseColor.rgb=mix(diffuseColor.rgb,worn,closePaving);
    }`);
 };
 m.customProgramCacheKey=()=> 'pavement-courses-v1-'+photo;
}

// Match existing sky/terrain illumination using one generic material hook.
export function applySceneryCloud(material,weather){
 if(!weather||!material?.isMeshStandardMaterial||material.userData.sceneryCloud)return;
 material.userData.sceneryCloud=true;
 const previous=material.onBeforeCompile,cache=material.customProgramCacheKey();
 material.onBeforeCompile=function(shader,renderer){
  previous.call(this,shader,renderer);
  shader.uniforms.artCloudTime=weather.time;
  shader.uniforms.artSolarDirection=weather.light.direction;
  shader.uniforms.artSolarDirect=weather.light.direct;
  shader.vertexShader='varying float artCloudShade; uniform float artCloudTime; uniform vec3 artSolarDirection; uniform float artSolarDirect;\n'+weather.glsl+shader.vertexShader.replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
   vec4 artWorld=vec4(transformed,1.0);
   #ifdef USE_INSTANCING
    artWorld=instanceMatrix*artWorld;
   #endif
   artWorld=modelMatrix*artWorld;
   vec2 artHit=artWorld.xz+max(0.0,2200.0-artWorld.y)*artSolarDirection.xz/max(.08,artSolarDirection.y);
   artCloudShade=1.0-.16*artSolarDirect*cloudOpacity(skyCloudFbm(cloudCoord(artHit,artCloudTime)));
  `);
  shader.fragmentShader='varying float artCloudShade;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
   reflectedLight.directDiffuse*=artCloudShade;reflectedLight.directSpecular*=artCloudShade;
  `);
 };
 material.customProgramCacheKey=()=>cache+'|scenery-cloud-v1';
 material.needsUpdate=true;
}
// Every placed full-detail building by id "tileX,tileZ,homeIndex" (the same ids the server's damage uses):
// its art, placement and the instance slots that draw it, so a damaged building's instances can be hidden
// while its destructible replacement (destruction.mjs) stands in.
export const BUILDINGS=new Map();
const HIDDEN_BUILDINGS=new Set(),ZERO_MATRIX=new THREE.Matrix4().makeScale(0,0,0),slotMatrix=new THREE.Matrix4();
export function setBuildingHidden(bid,hidden){
 if(hidden)HIDDEN_BUILDINGS.add(bid);else HIDDEN_BUILDINGS.delete(bid);
 const b=BUILDINGS.get(bid);if(!b)return;
 for(const mesh of b.meshes){const u=mesh.userData;if(!u.bids)continue;
  for(let i=0;i<mesh.count;i++)if(u.bids[i]===bid){mesh.setMatrixAt(i,hidden?ZERO_MATRIX:slotMatrix.multiplyMatrices(u.src[i][0],u.src[i][1]));mesh.instanceMatrix.needsUpdate=true;}}
}
// Street fixtures (street-art.mjs) taken down by destruction: "bid#index".
export const HIDDEN_FIXTURES=new Set();
// Paint of a building part (the instance colour its batch gives it): same rule as the batches below.
export function buildingPaint(reg,material,color){
 const role=String(material.userData.thermalRole||''),p=reg.paint||{tint:1};
 const key=material.userData.noPaint?null:role==='plaster'?'wall':role==='wood'&&p.authored&&material.map?'plank':/metalRoof/.test(role)&&!/dome|steel/.test(role)?'roof':null;
 const paint=key&&p[key];
 return paint?color.setRGB(paint[0]*p.tint,paint[1]*p.tint,paint[2]*p.tint):color.setScalar(p.tint);
}
// Vertex ranges of merged street-life meshes that belong to a building: [tag, material, first, count].
function attach(list,bidOf,meshes){
 for(const [tag,k,start,count] of list||[]){const bid=bidOf(tag),reg=bid&&BUILDINGS.get(bid),mesh=meshes[k];if(!reg||!mesh)continue;
  (reg.attached??=[]).push({mesh,start,count});}
}
export function makeCountryside(scene,world,surfaces={},buildingArt=[],yardArt=[],weather=null,{flightCoverage=false}={}){
 const contact=SCENE_PROFILE.walk?makeStreetContact(THREE,SCENE_PROFILE.range):null;
 const chunks=new Map(),unit=new THREE.BoxGeometry(1,1,1),dummy=new THREE.Object3D();
 const footingMat=new THREE.MeshStandardMaterial({color:0xffffff,map:surfaces.foundation||null,normalMap:surfaces.foundationNormal||null,roughnessMap:surfaces.foundationRough||null,roughness:1,side:THREE.DoubleSide});
 const trimMat=new THREE.MeshStandardMaterial({color:0xffffff,map:surfaces.wood||null,normalMap:surfaces.woodNormal||null,roughnessMap:surfaces.woodRough||null,roughness:.95});
 const roadMats=Object.fromEntries(['asphalt','concrete','gravel','dirt',...ROAD_SURFACES].map(k=>[k,new THREE.MeshStandardMaterial({map:surfaces[k]||null,normalMap:surfaces[k+'Normal']||null,roughnessMap:surfaces[k+'Rough']||null,alphaMap:k==='roadDamage'?surfaces.roadDamageOpacity||null:null,color:surfaces[k]?0xffffff:k==='asphalt'||['roadHighway','roadClean','roadWorn'].includes(k)?0x62615c:k==='concrete'||['roadConcrete','roadCracked'].includes(k)?0x9b9889:0x82745b,roughness:.93,side:THREE.DoubleSide,vertexColors:true,transparent:true,forceSinglePass:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})]));
 // The gravel photo is orange-brown; roadside gravel here is grey crushed stone (linear multiplier).
 if(surfaces.gravel)roadMats.gravel.color.setRGB(.85,1.5,2.3);
 const assets=new Map(buildingArt.map(a=>[a.id,a])),originalArt=makeOriginalVillageArt(surfaces,buildingArt.villageKit||null),settlementArt=makeSettlementArt(surfaces,buildingArt.villageKit||null),allKit=!!buildingArt.villageKit,_kitFreed=(()=>{buildingArt.villageKit?.traverse(o=>o.geometry?.dispose());buildingArt.villageKit=null;})();
 for(const [id,a] of settlementArt.assets)assets.set(id,a);
 const generatedArt=()=>[...originalArt.assets.values(),...settlementArt.assets.values()];
 // LWIR surface classes for footings, trim and roads.
 const thermalTag=(m,c)=>{if(m&&m.userData.thermalClass===undefined)m.userData.thermalClass=c;};
 thermalTag(footingMat,THERMAL_CLASS.CONCRETE);thermalTag(trimMat,THERMAL_CLASS.WALL);
 for(const [k,m] of Object.entries(roadMats))thermalTag(m,/concrete|cracked/i.test(k)?THERMAL_CLASS.CONCRETE:k==='gravel'?THERMAL_CLASS.ROCK:k==='dirt'?THERMAL_CLASS.SOIL:THERMAL_CLASS.ASPHALT);
 // Buildings: class from the original art's surface role or the imported material's name, plus the model
 // frame for indoor heat, glazing and base-course detail.
 for(const a of [...buildingArt,...generatedArt()])for(const p of [...a.parts,...(a.lodParts||[])]){const m=p.material;if(!m||m.userData.thermalFrame)continue;const role=String(m.userData.thermalRole??m.name??''),t=role==='glass'?{cls:THERMAL_CLASS.GLASS,metalEps:.6}:role==='wood'?{cls:THERMAL_CLASS.WALL,metalEps:.6}:buildingThermalClass(role);if(m.userData.thermalClass===undefined)m.userData.thermalClass=t.cls;setThermalFrame(m,{profile:THERMAL_PROFILE.BUILDING,min:[-a.size.x/2,0,-a.size.z/2],max:[a.size.x/2,a.size.y,a.size.z/2],metalEps:t.metalEps});}
 // Far tiles (2 km and beyond): every building becomes a coloured block with its roof, two draws per tile.
 const proxyMats={wall:new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.92}),roof:new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.8})};
 proxyMats.wall.userData.thermalClass=THERMAL_CLASS.WALL;proxyMats.roof.userData.thermalClass=THERMAL_CLASS.ROOF;
 for(const m of Object.values(proxyMats))setThermalFrame(m,{profile:THERMAL_PROFILE.BUILDING,min:[-1e4,-800,-1e4],max:[1e4,2000,1e4],metalEps:.5});
 // Street-level life (fences, poles, wires, gas pipes): a few merged meshes per near tile.
 const dataTex=(p,srgb=true)=>{const t=new THREE.DataTexture(p.data,p.width,p.height,THREE.RGBAFormat);t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true;return t;};
 const scaled=(t,[tu,tv],[ru,rv])=>{if(!t)return null;const c=t.clone();c.repeat.set(tu/ru,tv/rv);c.needsUpdate=true;return c;};
 const lifeMats={
  picket:new THREE.MeshStandardMaterial({color:0xffffff,map:dataTex(picketPixels()),alphaTest:.5,side:THREE.DoubleSide,vertexColors:true,roughness:.9}),
  sheet:new THREE.MeshStandardMaterial({color:0xffffff,map:scaled(surfaces.metalRoof,LIFE_TILES.sheet,[2,2]),normalMap:scaled(surfaces.metalRoofNormal,LIFE_TILES.sheet,[2,2]),roughnessMap:scaled(surfaces.metalRoofRough,LIFE_TILES.sheet,[2,2]),metalness:.25,roughness:.55,side:THREE.DoubleSide,vertexColors:true}),
  chain:new THREE.MeshStandardMaterial({color:0xffffff,map:dataTex(chainPixels()),alphaTest:.5,side:THREE.DoubleSide,vertexColors:true,metalness:.4,roughness:.5}),
  metal:new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,metalness:.3,roughness:.55}),
  concrete:new THREE.MeshStandardMaterial({color:0xffffff,map:scaled(surfaces.concrete,LIFE_TILES.concrete,[2,2]),vertexColors:true,roughness:.95}),
  wood:new THREE.MeshStandardMaterial({color:0xffffff,map:scaled(surfaces.wood,LIFE_TILES.wood,[2,1.5]),normalMap:scaled(surfaces.woodNormal,LIFE_TILES.wood,[2,1.5]),vertexColors:true,roughness:.92,side:THREE.DoubleSide}),
  wire:new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,metalness:.2,roughness:.6}),
  // Pavements: photo-scanned concrete slabs and grey stone pavers (CC0 Poly Haven grey_tiles, large_grey_tiles); drawn ones as fallback.
  slab:new THREE.MeshStandardMaterial({color:surfaces.slab?0xe8e8e8:0xffffff,map:surfaces.slab||dataTex(slabPixels()),normalMap:surfaces.slabNormal||null,roughnessMap:surfaces.slabRough||null,roughness:surfaces.slab?1:.92,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),
  paver:new THREE.MeshStandardMaterial({color:0xffffff,map:surfaces.paver||dataTex(paverPixels()),normalMap:surfaces.paverNormal||null,roughnessMap:surfaces.paverRough||null,roughness:surfaces.paver?1:.9,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),
  // Street lamp lenses: grey by day, glowing sodium-white at night.
  lamp:new THREE.MeshStandardMaterial({color:0x9a9c9e,emissive:0xffc98a,emissiveIntensity:7,roughness:.3})
 };
 if(SCENE_PROFILE.walk)pavingMaterial(lifeMats.slab,!!surfaces.slab);
// Street lamps stay dark in both flight and visit for now (lenses unlit, no light pools or halos); they come back
 // with the first-person ground scene. Set to true to restore them.
 const STREET_LAMPS=false;
 const lampNight={value:0},thermalOn=weather?.light?.thermalOn||{value:0};
 const stableDetails=flightCoverage&&!SCENE_PROFILE.walk;
 const wire=lifeMats.wire,wireProjectedDiameter={value:0},wireViewport=new THREE.Vector4();
 function updateWireMaterial(){
  if(!stableDetails)return;
  const visiblePass=!thermalOn.value;
  if(wire.transparent===visiblePass)return;
  wire.transparent=visiblePass;wire.depthWrite=!visiblePass;wire.needsUpdate=true;
 }
 function updateWireCoverage(r,_scene,c){
  if(!wire.transparent)return;
  // Use the span diameter as a conservative upper bound for both cable batches.
  // The projected size is shared by the material, so it must be constant per camera/pass.
  wireProjectedDiameter.value=c.isPerspectiveCamera
   ? .036*Math.abs(c.projectionMatrix.elements[5])*r.getCurrentViewport(wireViewport).w*.5
   : 1e6;
 }
 function makeStreetMesh(geometry,material){
  const mesh=new THREE.Mesh(geometry,material);
  if(stableDetails&&material===wire)mesh.onBeforeRender=updateWireCoverage;
  return mesh;
 }
 if(stableDetails){
  updateWireMaterial();
  wire.onBeforeCompile=shader=>{
   shader.uniforms.wireProjectedDiameter=wireProjectedDiameter;
   shader.fragmentShader='uniform float wireProjectedDiameter;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`#ifndef OPAQUE
    // Let tiny cables fade instead of flashing between solid and missing pixels.
    diffuseColor.a *= smoothstep(.065,.35,wireProjectedDiameter/max(vViewPosition.z,1.0));
    #endif
    #include <opaque_fragment>`);
  };
  wire.customProgramCacheKey=()=>'subpixel-street-wire-v1';
 }
 lifeMats.lamp.onBeforeCompile=sh=>{sh.uniforms.lampNight=lampNight;sh.fragmentShader='uniform float lampNight;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance*=lampNight;');};
 lifeMats.lamp.customProgramCacheKey=()=>'street-lamp-v1';
 // Pools of lamp light on the ground: additive, follow the terrain, only at night and never in LWIR.
 const poolMat=new THREE.ShaderMaterial({uniforms:{lampNight,thermalOn},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
  vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:'uniform float lampNight,thermalOn;varying vec2 vUv;void main(){float r=length(vUv-.5)*2.;float a=pow(max(0.,1.-r),2.2)*lampNight*(1.-thermalOn);gl_FragColor=vec4(vec3(1.,.72,.40)*a*1.15,1.);}'});
 poolMat.userData.noThermal=true;
 lifeMats.lamp.userData.thermalClass=THERMAL_CLASS.ELECTRONICS;
 for(const [k,m] of Object.entries(lifeMats)){if(k==='lamp')continue;m.userData.thermalClass=k==='concrete'||k==='slab'||k==='paver'?THERMAL_CLASS.CONCRETE:k==='sheet'||k==='metal'||k==='chain'||k==='wire'?THERMAL_CLASS.ROOF:THERMAL_CLASS.WALL;if(k==='sheet'||k==='metal'||k==='wire')m.userData.thermalMetalEps=.3;}
 // Weathering on fences, posts and street steel: soil splashed up the bottom, rust runs from the top, sun-faded
 // patches, a little variation per panel. UV v is metres up the face (x the tile scale), u metres along.
 for(const [k,rust,fade] of [['picket',.35,.4],['sheet',.6,.35],['chain',.5,.2],['wood',.15,.35],['metal',.55,.2]]){const m=lifeMats[k],[tu,tv]=LIFE_TILES[k]||[1,1],prev=m.onBeforeCompile;
  m.onBeforeCompile=function(sh,r){prev.call(this,sh,r);
   sh.vertexShader='varying vec2 vWear;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vWear=uv*vec2('+tu.toFixed(3)+','+tv.toFixed(3)+');');
   sh.fragmentShader='varying vec2 vWear;\n'+EDGE_NOISE+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   {float al=vWear.x,h=vWear.y;
    float splash=1.-smoothstep(.06,.32+.22*edgeNoise(vec2(al*2.7,3.)),h);
    diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.55,.47,.38),splash*.65);
    float runs=smoothstep(.62,.9,edgeNoise(vec2(al*7.3,h*.45+al*.2)))*(.4+.6*edgeNoise(vec2(al*.6,7.)));
    diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.62,.44,.3),runs*${rust.toFixed(2)});
    float fade=smoothstep(.5,.85,edgeNoise(vec2(al*.4,h*.5)+13.));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.3,.45,.25)))*1.1,fade*${fade.toFixed(2)});
    diffuseColor.rgb*=.88+.2*edgeNoise(vec2(floor(al/2.5)*3.7,1.));}`);};
  const key=m.customProgramCacheKey();m.customProgramCacheKey=()=>key+'|wear-v1';}
 // Paint multipliers (linear): whitewash, pale blue, mint, ochre, pink, light grey, sky blue; roofs: slate, green, red-brown, blue, brown.
 const WALL_PAINT=[[1,1,1],[1,1,1],[.74,.86,1.06],[.82,.98,.86],[1.05,.93,.68],[1.04,.86,.82],[.9,.9,.88],[.7,.82,1.02]];
 const ROOF_PAINT=[[1,1,1],[1,1,1],[.5,.78,.55],[.95,.52,.42],[.55,.66,.98],[.78,.62,.5],[.85,.86,.88]];
 const LICENSED_PROXY={'brick-house':{wall:0x9c6e58,roof:0x6e6a66},'wood-house':{wall:0x7f6c58,roof:0x6f7a74},'farm-house':{wall:0xb0a08e,roof:0x8a5a48},'apartment-small':{wall:0xc8c0b0,roof:0x5e5c58},'apartment-block':{wall:0xb9b1a5,roof:0x5e5c58}};
 // Old roads have stretches of intact aggregate. Reuse the matching
 // clean photograph and its mips for both streets and courtyard drives.
 function resurfacing(key,m){
  if(!SCENE_PROFILE.walk||!m.map)return null;
  const base=key==='roadCracked'?surfaces.roadConcrete:key==='roadWorn'||key==='patchAsphalt'?surfaces.roadClean:null;
  if(!base)return null;
  m.normalScale.setScalar(.38);
  return base;
 }
 function repairShader(sh,base){
  if(!base)return;
  sh.uniforms.intactRoad={value:base};
  sh.fragmentShader='uniform sampler2D intactRoad;\n'+sh.fragmentShader;
 }
 // ---- Ground patches from street life (pv-*): paving, asphalt, concrete aprons, playground sand, trodden
 // litter. The edge is cut by noise into soil and grass, with leaves along it (see PATCH_MATERIALS).
 const PATCH_TEX={'pv-paver':'paver','pv-asphalt':'patchAsphalt','pv-concrete':'concrete','pv-sand':'dirt','pv-litter':'litter','pv-dirt':'dirt'};
 const PATCH_TINT={'pv-paver':[1,1,1],'pv-asphalt':[1.05,1.05,1.05],'pv-concrete':[1.5,1.85,2.3],'pv-sand':[1.6,1.5,1.45],'pv-litter':[1,1,1],'pv-dirt':[.95,.9,.85],'pv-road':[1,1,1]};
 // Fixed draw order (all are blended without depth writes): later ones cover earlier ones where they overlap,
 // the same from every view. Litter < sand < trodden earth < aprons < paving < asphalt < street-surface drives.
 const PATCH_ORDER={'pv-litter':5,'pv-sand':6,'pv-dirt':7,'pv-concrete':8,'pv-paver':9,'pv-asphalt':10,'pv-road':11};
 function patchMaterial(k,key){
  const tex=surfaces[key]||null,leaves=k==='pv-litter'?.3:k==='pv-sand'?.8:k==='pv-dirt'?.7:k==='pv-road'?.72:.62,holes=k==='pv-dirt'?.68:.74;
  const m=new THREE.MeshStandardMaterial({color:new THREE.Color(...PATCH_TINT[k]),map:tex,normalMap:surfaces[key+'Normal']||null,roughnessMap:surfaces[key+'Rough']||null,roughness:1,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-6});
  const base=resurfacing(key,m);
  if(contact&&k==='pv-concrete')m.color.setRGB(.87,1.04,1.23);
  if(!tex)m.color.set(k==='pv-asphalt'||k==='pv-road'?0x4a4a48:k==='pv-sand'?0xb8a27c:k==='pv-litter'?0x5a4a32:k==='pv-dirt'?0x6b5a44:0x9c988e);
  m.onBeforeCompile=sh=>{
   repairShader(sh,base);
   sh.vertexShader='attribute vec3 color;\nvarying vec3 vPatch;varying vec3 vPatchW;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vPatch=color;vPatchW=(modelMatrix*vec4(transformed,1.)).xyz;');
   sh.uniforms.summerRange=SCENE_PROFILE.range;
   sh.fragmentShader='uniform float summerRange;varying vec3 vPatch;varying vec3 vPatchW;\n'+EDGE_NOISE+sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
   {vec2 w=vPatchW.xz;float e=(vPatch.y-.5)*3.;
    float n=edgeNoise(w*.85+vPatch.z*37.)*.6+edgeNoise(w*2.6)*.28+edgeNoise(w*7.3)*.12;
    float thr=(n-.5)+.08,cov=smoothstep(thr-.07,thr+.07,e);
    float band=1.-smoothstep(thr,thr+.22+.4*edgeNoise(w*3.1+7.),e);
    float leaf=smoothstep(${leaves.toFixed(2)},${(leaves+.08).toFixed(2)},edgeNoise(w*8.7+3.)*.7+edgeNoise(w*21.)*.3)*max(band,.22);
    vec3 soil=vec3(.15,.12,.085)*(.75+.5*edgeNoise(w*5.3));
    vec3 leafc=mix(vec3(.26,.16,.07),vec3(.40,.31,.12),edgeNoise(w*13.));
    float outside=(1.-cov)*smoothstep(thr-.45-.25*edgeNoise(w*2.2),thr,e)*smoothstep(.3,.5,edgeNoise(w*4.2+5.));
    diffuseColor.rgb*=vPatch.x*(.86+.24*edgeNoise(w*.31+vPatch.z*9.));
    diffuseColor.rgb=mix(diffuseColor.rgb,soil,max(band*.7,outside));
    diffuseColor.rgb=mix(diffuseColor.rgb,leafc,leaf*.75);
    ${SCENE_PROFILE.walk?streetFinish(key,!!base):''}
    float holes=smoothstep(${holes.toFixed(2)},${(holes+.06).toFixed(2)},edgeNoise(w*5.7+11.))*(1.-smoothstep(thr+.2,thr+.8,e));
    ${SCENE_PROFILE.walk&&k==='pv-litter'?`
    // The signed edge is in metres. Break up the fringe with the same
    // stationary noise as the other patches, leaving gaps for the sod.
    float mulch=smoothstep(-.26,1.32,e+.92*(.46-n));
    float fragments=smoothstep(.32,.72,edgeNoise(w*3.1+vPatch.z));
    diffuseColor.rgb=mix(soil,diffuseColor.rgb*vec3(.61,.59,.54),.78);
    diffuseColor.a*=mulch*(.48+.37*fragments);
    `:`diffuseColor.a*=max(cov*(1.-holes),outside*.8);`}
    }`);
  };
  m.customProgramCacheKey=()=>'patch-v3-'+k+'-'+key;
  contact?.receive(m);
  m.userData.thermalClass=k==='pv-sand'||k==='pv-litter'||k==='pv-dirt'?THERMAL_CLASS.SOIL:k==='pv-asphalt'||k==='pv-road'?THERMAL_CLASS.ASPHALT:THERMAL_CLASS.CONCRETE;
  return m;
 }
 for(const k of PATCH_MATERIALS)if(k!=='pv-road')lifeMats[k]=patchMaterial(k,PATCH_TEX[k]);
 // Gable murals (scripts/murals.py atlas): sun-faded paint over the panel joints, flaking off to the concrete
 // (most near the bottom), dark sealant lines and grime run down from each floor joint. The vertex colour is
 // data: [gable panel widths, floors, seed] (see village-life).
 {const m=new THREE.MeshStandardMaterial({color:0xffffff,map:surfaces.murals||null,roughness:.93,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-4});
  if(!surfaces.murals)m.color.set(0x8a8478);
  m.onBeforeCompile=sh=>{
   sh.vertexShader='attribute vec3 color;\nvarying vec3 vMur;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vMur=color;');
   sh.fragmentShader='varying vec3 vMur;\n'+EDGE_NOISE+sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
   {vec2 mp=vec2(vMur.x*3.25,vMur.y*2.8);float s=vMur.z*91.;vec3 conc=vec3(.55,.53,.48),c=diffuseColor.rgb;
    float l=dot(c,vec3(.3,.55,.15)),fade=.3+.3*edgeNoise(mp*.12+s)+.12*clamp(vMur.y/14.,0.,1.);
    c=mix(c,vec3(l)*1.02+.05,fade*.55);c=mix(c,conc,fade*.2);
    float n=edgeNoise(mp*1.1+s)*.55+edgeNoise(mp*3.7+s*2.)*.3+edgeNoise(mp*12.)*.15,amt=.3+.14*(1.-smoothstep(1.,3.2,vMur.y));
    float peel=smoothstep(1.-amt-.015,1.-amt+.015,n),rim=smoothstep(1.-amt-.06,1.-amt-.015,n)*(1.-peel);
    c=mix(c,c*.72,rim*.6);c=mix(c,conc*(.85+.25*edgeNoise(mp*6.)),peel);
    float jx=abs(fract(vMur.x+.5)-.5)*3.25,jy=abs(fract(vMur.y+.5)-.5)*2.8,jd=min(jx,jy);
    c=mix(c,vec3(.15,.14,.13),(1.-smoothstep(.012,.035,jd))*.8);
    c*=1.-.14*(1.-smoothstep(.03,.3,jd))*edgeNoise(mp*9.);
    float runs=smoothstep(.55,.95,edgeNoise(vec2(mp.x*4.3,mp.y*.22)+s))*(1.-smoothstep(0.,2.2,(1.-fract(vMur.y))*2.8));
    c*=1.-.3*runs;diffuseColor.rgb=c;}`);};
  m.customProgramCacheKey=()=>'gable-mural-v1';m.userData.thermalClass=THERMAL_CLASS.CONCRETE;lifeMats.mural=m;}
 const roadPatchMats=new Map(),roadPatch=key=>{if(!roadPatchMats.has(key)){const m=patchMaterial('pv-road',key);applySceneryCloud(m,weather);roadPatchMats.set(key,m);}return roadPatchMats.get(key);};
 // Road ribbons: the vertex alpha runs 0 at the edge to 1 inside; cut it with noise and darken a soil band, so
 // verges are ragged instead of an even fade.
 for(const [k,m] of Object.entries(roadMats)){if(k==='roadDamage')continue;const soil=k==='gravel'||k==='dirt'?'.25':'.55',prev=m.onBeforeCompile,key=m.customProgramCacheKey();
  const base=resurfacing(k,m);
  m.onBeforeCompile=function(sh,r){prev.call(this,sh,r);repairShader(sh,base);
   sh.vertexShader='varying vec3 vRoadW;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vRoadW=(modelMatrix*vec4(transformed,1.)).xyz;');
   sh.uniforms.summerRange=SCENE_PROFILE.range;
   sh.fragmentShader='uniform float summerRange;varying vec3 vRoadW;\n'+EDGE_NOISE+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   #ifdef USE_COLOR_ALPHA
   {float a0=vColor.a;vec2 w=vRoadW.xz;float n=edgeNoise(w*.7)*.55+edgeNoise(w*2.3)*.3+edgeNoise(w*6.1)*.15;
    float thr=.08+.62*n,cov=smoothstep(thr-.05,thr+.05,a0),band=1.-smoothstep(thr,thr+.3,a0);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.13,.09)*(.75+.5*edgeNoise(w*4.7)),band*${soil});
    ${SCENE_PROFILE.walk?streetFinish(k,!!base):''}
    diffuseColor.a=min(1.,diffuseColor.a/max(a0,.004))*cov;}
   #endif`);};
  const finish=SCENE_PROFILE.walk?k:soil;
  m.customProgramCacheKey=()=>key+'|road-edge-v2-'+finish;m.needsUpdate=true;}
 // ---- Blender street furniture: one material per surface role; UVs unpacked from metres to texture repeats.
 const PROP_TEX={concrete:['concrete',[2,2]],stone:['concrete',[1.4,1.4]],granite:['concrete',[1,1]],brick:['brick',[2,2]],wood:['wood',[1.2,1.2]],bark:['wood',[.7,.7]],felt:['asphalt',[1.5,1.5]],sand:['dirt',[1.5,1.5]]};
 const propMats=new Map();
 function propMaterial(role){
  if(propMats.has(role))return propMats.get(role);
  const t=PROP_TEX[role],key=t?.[0],map=key?surfaces[key]||null:null;
  const cfg={paint:{roughness:.6,metalness:.25,roughnessMap:surfaces.concreteRough||null},steel:{roughness:.42,metalness:.7},plastic:{roughness:.55},rubber:{roughness:.92},leaf:{roughness:.8},tile:{roughness:.25,envMapIntensity:1},
   gold:{roughness:.35,metalness:.8},granite:{roughness:.3,envMapIntensity:1.1},lens:{roughness:.3,emissive:0xffc98a,emissiveIntensity:7},glass:{roughness:.05,metalness:.1,transparent:true,opacity:.32,depthWrite:false,envMapIntensity:1.4},cloth:{roughness:.9,side:THREE.DoubleSide},concrete:{roughness:.95},stone:{roughness:.85}}[role]||{};
  const m=new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.85,metalness:0,envMapIntensity:.7,...cfg});
  if(map){m.map=map;m.normalMap=surfaces[key+'Normal']||null;m.roughnessMap=surfaces[key+'Rough']||m.roughnessMap;m.normalScale.set(.6,.6);m.color.setScalar(Math.min(8,1/Math.max(.02,mapReference(key))));}
  if(role==='lens'){m.onBeforeCompile=sh=>{sh.uniforms.lampNight=lampNight;sh.fragmentShader='uniform float lampNight;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance*=lampNight;');};m.customProgramCacheKey=()=>'prop-lens-v1';}
  if(role==='cloth'){
   // The flag turns about its pole to trail downwind and ripples along its length (origin at the hoist).
   m.onBeforeCompile=sh=>{Object.assign(sh.uniforms,WIND);
    sh.vertexShader=`uniform float windTime;uniform vec2 windDir;uniform float windStrength;
float flagAngle(){
#ifdef USE_INSTANCING
 mat3 m=mat3(modelMatrix*instanceMatrix);
#else
 mat3 m=mat3(modelMatrix);
#endif
 vec3 wl=transpose(m)*vec3(windDir.x,0.,windDir.y);return atan(wl.z,wl.x);}
vec3 flagRot(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z);}
`+sh.vertexShader.replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\n float flagA=flagAngle();objectNormal=flagRot(objectNormal,flagA);')
     .replace('#include <begin_vertex>',`#include <begin_vertex>
 {float u=clamp((position.x-.05)/1.5,0.,1.),st=max(windStrength,.45),t=windTime;
  float wave=(sin(u*6.5-t*7.)*.1+sin(u*13.-t*11.3+position.y*2.7)*.035)*u*st;
  vec3 p=transformed;p.z+=wave;p.y-=(1.-min(st,1.))*u*u*.35;p.x*=1.-.05*u*abs(sin(u*6.5-t*7.));
  transformed=flagRot(p,flagA);}`);};
   m.customProgramCacheKey=()=>'prop-cloth-v1';
  }
  m.userData.thermalClass=['paint','steel','gold','felt'].includes(role)?THERMAL_CLASS.ROOF:['concrete','stone','granite','brick','tile'].includes(role)?THERMAL_CLASS.CONCRETE:role==='lens'?THERMAL_CLASS.ELECTRONICS:
   role==='cloth'||role==='leaf'?THERMAL_CLASS.CANOPY:role==='sand'?THERMAL_CLASS.SOIL:THERMAL_CLASS.WALL;
  if(['paint','steel','gold'].includes(role))m.userData.thermalMetalEps=.35;
  applySceneryCloud(m,weather);propMats.set(role,m);return m;
 }
 for(const a of yardArt){if(!a.blender||a.prepared)continue;a.prepared=true;
  a.parts=a.parts.map(p=>{const src=p.geometry.attributes,n=src.position.count,[tu,tv]=PROP_TEX[p.role]?.[1]||[1,1],v=new THREE.Vector3(),nm=new THREE.Matrix3().getNormalMatrix(p.matrix);
   const pos=new Float32Array(n*3),nor=new Float32Array(n*3),uv=new Float32Array(n*2),col=new Float32Array(n*3);
   for(let i=0;i<n;i++){v.fromBufferAttribute(src.position,i).applyMatrix4(p.matrix);pos[i*3]=v.x;pos[i*3+1]=v.y;pos[i*3+2]=v.z;
    v.fromBufferAttribute(src.normal,i).applyMatrix3(nm).normalize();nor[i*3]=v.x;nor[i*3+1]=v.y;nor[i*3+2]=v.z;
    if(src.uv){uv[i*2]=(src.uv.getX(i)-.5)*KIT_UV_SPAN/tu;uv[i*2+1]=(src.uv.getY(i)-.5)*KIT_UV_SPAN/tv;}
    col[i*3]=src.color?src.color.getX(i):1;col[i*3+1]=src.color?src.color.getY(i):1;col[i*3+2]=src.color?src.color.getZ(i):1;}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(nor,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.setAttribute('color',new THREE.BufferAttribute(col,3));
   if(p.geometry.index)g.setIndex(new THREE.BufferAttribute(Uint32Array.from(p.geometry.index.array),1));g.computeBoundingSphere();p.geometry.dispose();
   return {geometry:g,material:propMaterial(p.role),matrix:new THREE.Matrix4()};});}
 // Halo round each street lamp at night (billboards; additive; scaled a little with distance).
 const glowMat=new THREE.ShaderMaterial({uniforms:{lampNight,thermalOn},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  vertexShader:'attribute vec3 center;varying vec2 vUv;varying float vFar;void main(){vUv=position.xy;vec4 mv=viewMatrix*vec4(center,1.);float d=max(1.,-mv.z);mv.xy+=position.xy*(1.1+d*.018);vFar=clamp(d/400.,0.,1.);gl_Position=projectionMatrix*mv;}',
  fragmentShader:'uniform float lampNight,thermalOn;varying vec2 vUv;varying float vFar;void main(){float r2=dot(vUv,vUv);float a=(exp(-r2*9.)*.9+exp(-r2*2.2)*.16)*lampNight*(1.-thermalOn)*(1.-.5*vFar);if(a<.002)discard;gl_FragColor=vec4(vec3(1.,.68,.36)*a*1.6,1.);}'});
 glowMat.userData.noThermal=true;
 // Building skirts continue the plinth into the ground: plain grey concrete, not rubble stone.
 const skirtMat=new THREE.MeshStandardMaterial({color:new THREE.Color().setScalar(Math.min(4,.3/Math.max(.02,mapReference('concrete')))),map:surfaces.concrete||null,normalMap:surfaces.concreteNormal||null,roughnessMap:surfaces.concreteRough||null,roughness:1,side:THREE.DoubleSide});
 skirtMat.userData.thermalClass=THERMAL_CLASS.CONCRETE;
 if(contact){
  // Height above the sampled terrain, including on stepped foundations.
  skirtMat.onBeforeCompile=sh=>{
   sh.vertexShader='attribute float aboveSoil;varying float vHeight;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vHeight=aboveSoil;');
   sh.fragmentShader='varying float vHeight;\n'+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    float splash=1.-smoothstep(.025,.38,vHeight);
    diffuseColor.rgb*=1.-vec3(.39,.41,.43)*splash*(1.-smoothstep(14.,48.,length(vViewPosition)));`);
  };
  skirtMat.customProgramCacheKey=()=> 'footing-height-v1';
 }
 if(contact)for(const m of [lifeMats.slab,lifeMats.paver,...Object.values(roadMats)])contact.receive(m);
 if(stableDetails){
  const buildingMaterials=new Set([...buildingArt,...generatedArt()].flatMap(a=>[...a.parts,...(a.lodParts||[])].map(p=>p.material)));
  for(const m of buildingMaterials){
   if(!m?.isMeshStandardMaterial||!m.normalMap||!/roof/i.test(m.userData.thermalRole??m.name))continue;
   const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
   m.onBeforeCompile=function(shader,r){
    previous.call(this,shader,r);
    shader.uniforms.roofInfrared=thermalOn;
    shader.fragmentShader='uniform float roofInfrared;\n'+shader.fragmentShader.replace('#include <normal_fragment_maps>',`vec3 roofBaseNormal = normal;
    #include <normal_fragment_maps>
    #ifdef USE_NORMALMAP_TANGENTSPACE
    // A pixel covering many roof grooves shouldn't alternate between their specular highlights.
    if (roofInfrared < .5) {
      vec2 du = dFdx(vNormalMapUv), dv = dFdy(vNormalMapUv);
      float footprint = sqrt(max(dot(du,du),dot(dv,dv)));
      normal = normalize(mix(normal,roofBaseNormal,.75*smoothstep(.012,.065,footprint)));
    }
    #endif`);
   };
   m.customProgramCacheKey=()=>key+'|visible-roof-footprint-v1';
  }
 }
 for(const m of [footingMat,skirtMat,trimMat,...Object.values(proxyMats),...Object.values(lifeMats),...Object.values(roadMats),...[...buildingArt,...yardArt,...generatedArt()].flatMap(a=>[...a.parts,...(a.lodParts||[])].map(p=>p.material))])applySceneryCloud(m,weather);
 function ribbon(batches,point,length,width,material,raise,lod=0){
  if(length<1)return;const data=batches.get(material)||{vertices:[],uv:[],indices:[],colors:[]};batches.set(material,data);
  const {vertices,uv,indices,colors}=data,base=vertices.length/3,n=Math.max(1,Math.ceil(length/(length>60?4:2))),cols=5;
  for(let i=0;i<=n;i++)for(let j=0;j<cols;j++){const along=-length/2+length*i/n,off=(j/(cols-1)-.5)*width,q=point(along,off);vertices.push(q.x,nearGroundHeight(world,q.x,q.z,lod)+raise,q.z);uv.push(off/3,along/3);colors.push(1,1,1,edgeBlend(off,length/2-Math.abs(along),width,Math.min(.65,width*.22)));}
  for(let i=0;i<n;i++)for(let j=0;j<cols-1;j++){const a=base+i*cols+j,b=a+cols;indices.push(a,a+1,b,a+1,b+1,b);}
 }
 function flushRibbons(group,batches){for(const [material,{vertices,uv,indices,colors}] of batches){if(!indices.length)continue;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setAttribute('color',new THREE.Float32BufferAttribute(colors,4));g.setIndex(indices);g.computeVertexNormals();const m=new THREE.Mesh(g,material);m.receiveShadow=true;m.renderOrder=material===roadMats.roadDamage?4:material===roadMats.gravel||material===roadMats.dirt?1:3;group.add(m);}}
 function scenicRibbons(batches,t){
  for(const path of scenicRoadPaths(world,t.x,t.z)){
   const key=roadVisual(path.type,path.variation),material=roadMats[key];
   const data=batches.get(material)||{vertices:[],uv:[],indices:[],colors:[]};batches.set(material,data);
   const pts=path.points,cols=5,sign=path.flip?-1:1;
   let distance=0,previous=null,previousWet=true;
   for(let i=0;i<pts.length;i++){
    const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],p=pts[i];
    if(i)distance+=Math.hypot(p.x-a.x,p.z-a.z);
    const length=Math.hypot(b.x-a.x,b.z-a.z)||1,nx=-(b.z-a.z)/length,nz=(b.x-a.x)/length;
    const base=data.vertices.length/3,wet=elevation(world,p.x,p.z)<6;
    for(let j=0;j<cols;j++){
     const f=j/(cols-1),off=(f-.5)*path.width,x=p.x+nx*off,z=p.z+nz*off;
     data.vertices.push(x,nearGroundHeight(world,x,z,t.lod)+.032,z);
     data.uv.push(key==='roadHighway'?(path.flip?1-f:f):off/2.1,(path.phase+sign*distance)/(key==='roadHighway'?7.5:2.1));
     data.colors.push(1,1,1,j===0||j===cols-1?0:1);
    }
    if(previous!==null&&!wet&&!previousWet)for(let j=0;j<cols-1;j++){const a=previous+j,b=base+j;data.indices.push(a,a+1,b,a+1,b+1,b);}
    previous=base;previousWet=wet;
   }
   if(t.lod===0&&key==='roadWorn'&&surfaces.roadDamage&&surfaces.roadDamageOpacity){
    for(let i=8;i<pts.length-5;i+=24){
     const p=pts[i],a=pts[i-1],b=pts[i+1],len=Math.hypot(b.x-a.x,b.z-a.z)||1,dx=(b.x-a.x)/len,dz=(b.z-a.z)/len;
     if(elevation(world,p.x,p.z)<8)continue;
     const mat=roadMats.roadDamage,d=batches.get(mat)||{vertices:[],uv:[],indices:[],colors:[]};batches.set(mat,d);const base=d.vertices.length/3;
     for(const [u,v] of [[0,0],[1,0],[0,1],[1,1]]){const off=(u-.5)*3.4,along=(v-.5)*3.4,x=p.x+dx*along-dz*off,z=p.z+dz*along+dx*off;d.vertices.push(x,nearGroundHeight(world,x,z,t.lod)+.046,z);d.uv.push(u,v);d.colors.push(1,1,1,.85);}
     d.indices.push(base,base+1,base+2,base+1,base+3,base+2);
    }
   }
  }
 }
 const trimColors=new Map(),trimColor=hex=>{let c=trimColors.get(hex);if(!c){c=new THREE.Color(hex);trimColors.set(hex,c);}return c;};
 function batch(group,items,material=trimMat){
  if(!items.length)return;const mesh=new THREE.InstancedMesh(unit,material,items.length);
  for(let i=0;i<items.length;i++){const a=items[i];dummy.position.set(a.x,a.y,a.z);dummy.rotation.set(0,a.angle,0);dummy.scale.set(a.w,a.h,a.d);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);mesh.setColorAt(i,trimColor(a.color));}
  mesh.computeBoundingSphere();mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
 }
 const decorations=new Map(),buildingLODs=new Map(),walkTiles=new Map();
 function blocksWalk(x,z,r){
  const k=Math.floor(x/world.tileSize)+','+Math.floor(z/world.tileSize);
  return !!walkTiles.get(k)?.hit(circle(x,z,r),['solid']);
 }
 // Near-camera detail from per-tile points [x,y,z,rotation,scale,type]: weeds within 28 m and parked
 // cars within ~170 m (both far too many triangles to place on every near tile).
 const NEAR=[{ids:['nettle_plant','weed_plant_02','dandelion_01','shrub_04'],caps:[32,48,48,6],range:28,shadow:false},
  {ids:PARKED_CARS.map(id=>'parked-'+id),caps:PARKED_CARS.map(()=>10),range:170,shadow:true}];
 // The detailed yard models travel with the camera. Never draw them on every distant lot.
 const yardIds=yardArt.filter(a=>!['street','weed','prop'].includes(a.kind)).map(a=>a.id);
 const streetIds=SCENE_PROFILE.walk?Object.keys(STREET_LIMITS):[];
 const YARDS=NEAR.push({ids:yardIds,caps:yardIds.map(()=>12),range:62,shadow:true})-1;
 const STREET=NEAR.push({ids:streetIds,caps:streetIds.map(id=>STREET_LIMITS[id][0]),
  ranges:streetIds.map(id=>STREET_LIMITS[id][1]),range:160,shadow:true})-1;
 const propIds=yardArt.filter(a=>a.kind==='prop').map(a=>a.id);
 const PROPS=NEAR.push({ids:propIds,caps:propIds.map(id=>PROP_LIMITS[id]?.[0]??10),ranges:propIds.map(id=>PROP_LIMITS[id]?.[1]??120),range:270,shadow:true})-1;
 const tileNear=NEAR.map(()=>new Map()),nearMatrix=new THREE.Matrix4(),nearPos=new THREE.Vector3(),nearQuat=new THREE.Quaternion(),nearScale=new THREE.Vector3(),nearUp=new THREE.Vector3(0,1,0);
 let nearSets=null,nearAt=null,nearTime=-Infinity,nearDirty=false;
 const tiltF=new THREE.Vector3(),tiltR=new THREE.Vector3(),tiltU=new THREE.Vector3(),tiltM=new THREE.Matrix4(),tiltQ=new THREE.Quaternion();
 let parkedArt=[];
 function makeNearSets(){nearSets=NEAR.map(cfg=>cfg.ids.map((id,i)=>{const asset=yardArt.find(a=>a.id===id)||parkedArt.find(a=>a.id===id);if(!asset)return null;
  if(cfg===NEAR[1]&&SCENE_PROFILE.walk)for(const p of asset.parts){parkedFinish(p.material);applySceneryCloud(p.material,weather);}
  if(cfg===NEAR[0]&&SCENE_PROFILE.walk)for(const p of asset.parts)windMaterial(p.material,{amp:.16,height:1}); // weeds sway
  const meshes=asset.parts.map(p=>{const m=new THREE.InstancedMesh(p.geometry,p.material,cfg.caps[i]);m.count=0;m.frustumCulled=false;m.castShadow=cfg.shadow;m.receiveShadow=true;m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(m);return m;});
  return {asset,meshes};}));}
 // Vegetable gardens behind the yards, generated around the camera from the plot layout: rows of
 // potatoes and beets, some plots of corn. Cheap cards (two crossed quads, both windings, normals up).
 const GARDEN_RANGE=32,gardenCaps=[7000,1800];let gardenSets=null;
 function card(w,h){const pts=[],idx=[],uv=[],nor=[];for(let i=0;i<2;i++){const a=i*Math.PI/2+.4,co=Math.cos(a)*w/2,si=Math.sin(a)*w/2,k=pts.length/3;pts.push(-co,0,-si,co,0,si,co,h,si,-co,h,-si);uv.push(0,0,1,0,1,1,0,1);nor.push(0,1,0,0,1,0,0,1,0,0,1,0);idx.push(k,k+1,k+2,k,k+2,k+3,k+2,k+1,k,k+3,k+2,k);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setIndex(idx);return g;}
 const gardenTint=new THREE.Color();
 function makeGardenSets(){gardenSets=[[leafyPixels(),.62,.48],[cornPixels(),.9,1.9]].map(([tex,w,h],i)=>{
  const m=new THREE.MeshStandardMaterial({color:0xffffff,map:dataTex(tex),alphaTest:.5,roughness:.95});m.userData.thermalClass=THERMAL_CLASS.CANOPY;applySceneryCloud(m,weather);
  const mesh=new THREE.InstancedMesh(card(w,h),m,gardenCaps[i]);mesh.count=0;mesh.frustumCulled=false;mesh.castShadow=i===1;mesh.receiveShadow=true;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);return mesh;});}
 function updateGardens(p,high){
  if(!gardenSets)makeGardenSets();const counts=[0,0],s=world.tileSize;
  // Tiles overlapped by the circle (at most 2x2).
  if(!high)for(let tz=Math.floor((p.z-GARDEN_RANGE)/s);tz<=Math.floor((p.z+GARDEN_RANGE)/s);tz++)for(let tx=Math.floor((p.x-GARDEN_RANGE)/s);tx<=Math.floor((p.x+GARDEN_RANGE)/s);tx++){
   const v=villageForTile(world,tx,tz);if(!v)continue;
   const lx=p.x-v.x,lz=p.z-v.z,cu=lx*v.co+lz*v.si;
   // Nearest plots first, so the caps never leave the plot you stand in empty.
   const near=v.lots.filter(lot=>isHomestead(lot.kind)&&lot.style>.12&&Math.abs(lot.u-cu)<=lot.width/2+GARDEN_RANGE).map(lot=>{const c=v.point(lot.u,lot.front+lot.side*lot.depth*.75);return [Math.hypot(c.x-p.x,c.z-p.z),lot];}).sort((a,b)=>a[0]-b[0]);
   for(const [,lot] of near){
    const row=v.rows[lot.rowIndex],start=lot.setback+lot.houseDepth+(lot.depth>60?29:3),end=lot.depth-1.5;if(end-start<4)continue;
    const corn=hash(Math.round(lot.u),Math.round(lot.v),world.seed+640)<.25,k=corn?1:0,rowStep=corn?.8:.72,step=corn?.35:.45;
    for(let u=lot.u-lot.width/2+1;u<lot.u+lot.width/2-.8;u+=rowStep){
     const base=v.rowAt(row,u)+lot.side*(row.width/2);
     const a=v.point(u,base+lot.side*start),b=v.point(u,base+lot.side*end);
     // Only the stretch of this row inside the range.
     const dxr=b.x-a.x,dzr=b.z-a.z,len=Math.hypot(dxr,dzr)||1,tc=((p.x-a.x)*dxr+(p.z-a.z)*dzr)/len,dist=Math.abs((p.x-a.x)*dzr-(p.z-a.z)*dxr)/len;
     if(dist>GARDEN_RANGE)continue;const half=Math.sqrt(GARDEN_RANGE*GARDEN_RANGE-dist*dist),t0=Math.max(0,tc-half),t1=Math.min(len,tc+half);
     for(let t=Math.ceil(t0/step)*step;t<t1&&counts[k]<gardenCaps[k];t+=step){
      const x=a.x+dxr*t/len,z=a.z+dzr*t/len,r=hash(Math.round(x*5),Math.round(z*5),world.seed+641);if(r<.07)continue;
      dummy.position.set(x+(r-.5)*.12,nearGroundHeight(world,x,z)-.02,z);dummy.rotation.set(0,r*6.28,0);dummy.scale.setScalar(.75+.5*r);dummy.updateMatrix();
      gardenSets[k].setColorAt(counts[k],gardenTint.setRGB(.78+.3*r,.82+.22*r,.7+.2*(1-r)));gardenSets[k].setMatrixAt(counts[k]++,dummy.matrix);
     }
    }
   }
  }
  for(let k=0;k<2;k++){gardenSets[k].count=counts[k];gardenSets[k].instanceMatrix.needsUpdate=true;if(gardenSets[k].instanceColor)gardenSets[k].instanceColor.needsUpdate=true;}
 }
 function updateNear(camera,seconds){
  const p=camera.position;if(!nearDirty&&nearAt&&seconds-nearTime<.4&&Math.hypot(p.x-nearAt.x,p.z-nearAt.z)<3)return;
  if(!nearSets)makeNearSets();nearAt={x:p.x,z:p.z};nearTime=seconds;nearDirty=false;
  const selected=contact?[]:null;
  const high=p.y-nearGroundHeight(world,p.x,p.z)>60;
  for(const updates of buildingLODs.values())for(const update of updates)update(p);
  updateGardens(p,high);
  for(let n=0;n<NEAR.length;n++){const cfg=NEAR[n],sets=nearSets[n],picks=cfg.ids.map(()=>[]);
   const quality=n===1||n===PROPS?1:SCENE_PROFILE.range.value,r2=(cfg.range*quality)**2;
   if(!high||n===1)for(const arr of tileNear[n].values())for(let i=0;i<arr.length;i+=6){const dx=arr[i]-p.x,dz=arr[i+2]-p.z,d=dx*dx+dz*dz;if(d<r2&&(!cfg.ranges||d<(cfg.ranges[arr[i+5]]*quality)**2))picks[arr[i+5]]?.push(d,i,arr);}
   for(let t=0;t<cfg.ids.length;t++){const set=sets[t];if(!set)continue;const list=picks[t],count=Math.min(list.length/3,cfg.caps[t]),order=Array.from({length:list.length/3},(_,k)=>k);
    if(order.length>count)order.sort((a,b)=>list[a*3]-list[b*3]);
    for(let k=0;k<count;k++){const j=order[k]*3,arr=list[j+2],i=list[j+1];nearPos.set(arr[i],arr[i+1],arr[i+2]);nearQuat.setFromAxisAngle(nearUp,arr[i+3]+(set.asset.yaw||0));
     if(selected&&(n===1||n===PROPS||n===STREET)&&list[j]<32*32){
      selected.push(n===1?'car':set.asset.id,arr[i],arr[i+2],arr[i+3]);
     }
     if(n===1){// Parked cars sit on all four wheels: pitch and roll from the ground.
      const yaw=arr[i+3],fx=Math.sin(yaw),fz=Math.cos(yaw),rx=fz,rz=-fx,hl=1.3,hw=.75,x=arr[i],z=arr[i+2],g=(a,b)=>nearGroundHeight(world,a,b);
      const fl=g(x+fx*hl-rx*hw,z+fz*hl-rz*hw),fr=g(x+fx*hl+rx*hw,z+fz*hl+rz*hw),bl=g(x-fx*hl-rx*hw,z-fz*hl-rz*hw),br=g(x-fx*hl+rx*hw,z-fz*hl+rz*hw);
      tiltF.set(fx*2*hl,(fl+fr-bl-br)/2,fz*2*hl).normalize();tiltR.set(rx*2*hw,(fr+br-fl-bl)/2,rz*2*hw).normalize();tiltU.crossVectors(tiltF,tiltR).normalize();tiltR.crossVectors(tiltU,tiltF).normalize();
      nearQuat.setFromRotationMatrix(tiltM.makeBasis(tiltR,tiltU,tiltF)).multiply(tiltQ.setFromAxisAngle(nearUp,set.asset.yaw||0));nearPos.y=(fl+fr+bl+br)/4+.02;}nearScale.setScalar(set.asset.scale*arr[i+4]);if(set.asset.id==='rainpipe')nearScale.set(1,arr[i+4],1);nearMatrix.compose(nearPos,nearQuat,nearScale);
     for(let m=0;m<set.meshes.length;m++)set.meshes[m].setMatrixAt(k,dummy.matrix.multiplyMatrices(nearMatrix,set.asset.parts[m].matrix));}
    for(const m of set.meshes){m.count=count;m.visible=count>0;m.instanceMatrix.needsUpdate=true;
     if(count&&(n>=YARDS||SCENE_PROFILE.walk)){m.frustumCulled=true;m.computeBoundingSphere();if(n===0)m.boundingSphere.radius+=.4;}}
   }
  }
  contact?.update(p.x,p.z,selected);
 }
 function drop(key){for(const [bid,b] of BUILDINGS)if(b.tile===key)BUILDINGS.delete(bid);contact?.drop(key);walkTiles.delete(key);if(GROUND_AREAS.has(key))setGroundAreas(key,null);buildingLODs.delete(key);decorations.delete(key);for(const m of tileNear)if(m.delete(key))nearDirty=true;const g=chunks.get(key);if(!g)return;scene.remove(g);g.traverse(o=>{if(o.isInstancedMesh)o.dispose();else if(o.isMesh)o.geometry.dispose();});chunks.delete(key);}
 return {contact,drop,blocksWalk,updateNear,updateWireMaterial,setNight(day){lampNight.value=STREET_LAMPS?Math.min(1,Math.max(0,(.32-day)/.27)):0;INTERIOR_NIGHT.value=Math.min(1,Math.max(0,(.42-day)/.3));},setParkedArt(list){if(!list?.length||parkedArt.length)return;parkedArt=list;for(const sets of nearSets||[])for(const set of sets)for(const m of set?.meshes||[]){scene.remove(m);m.dispose();}nearSets=null;nearDirty=true;},wantsLife(key){return decorations.has(key);},decorate(key,life=null){const d=decorations.get(key);decorations.delete(key);if(d&&chunks.get(key)===d.group)d.run(life);},get count(){let count=0;for(const g of chunks.values())if(g.userData.village)count++;return count;},add(key,t){
  drop(key);const v=villageForTile(world,t.x,t.z);
  const group=new THREE.Group(),models=new Map(),trim=[],footings=[],skirts={vertices:[],uv:[],indices:[],above:contact?[]:null},ribbons=new Map(),yard=new Map(),family=visualFamily(world.seed,t.x,t.z);
  // Mid/far tiles already have the continuous baked road surface mask.
  if(t.lod===0)scenicRibbons(ribbons,t);
  if(!v){flushRibbons(group,ribbons);if(group.children.length){scene.add(group);chunks.set(key,group);}return;}
  group.userData.village=true;
  const variant=hash(t.x,t.z,world.seed+901),roadKey=villageRoadType(world,v)===1/3?(variant<.65?'roadConcrete':'roadCracked'):(variant<.55?'roadWorn':'roadClean');
  if(t.lod===0){
   const road=roadMats[roadKey];
   for(const row of v.rows){
    const mid=(row.start+row.end)/2,point=(u,off)=>v.point(u+mid,v.rowAt(row,u+mid)+off);
    ribbon(ribbons,point,row.end-row.start,row.width+2.6,roadMats.gravel,.007);
    ribbon(ribbons,point,row.end-row.start,row.width,road,.013);
   }
   for(const {u,lo:l0,hi:h0} of v.crossSpans){const lo=l0-(l0<0?4:0),hi=h0+(h0>0?4:0),point=(along,off)=>v.point(u+off,(lo+hi)/2+along);ribbon(ribbons,point,hi-lo,5,road,.019);}
  }
  flushRibbons(group,ribbons);
  if(t.lod>(SCENE_PROFILE.walk?1:0)){
   const out=makeProxyBuffers(),ox=(t.x+.5)*world.tileSize,oz=(t.z+.5)*world.tileSize;
   for(const a of v.homes){
    if(a.kind==='outbuilding')continue;
    const spec=selectVisual(family,a,world.seed,allKit),asset=(spec?originalArt.get(spec):null)||assets.get(a.assetId);if(!asset)continue;
    const authored=SETTLEMENT_PROXIES[a.assetId],colors=authored||(spec?{wall:FAMILIES[spec.family].color,roof:FAMILIES[spec.family].roofColor}:LICENSED_PROXY[a.assetId]||{wall:0xb0a898,roof:0x6e6a66});
    const w=Math.max(asset.size.x,asset.size.z)*asset.scale,d=Math.min(asset.size.x,asset.size.z)*asset.scale,f=footingHeights(world,a.x,a.z,w,d,a.angle,t.lod);
    const y=a.assetId==='farm-house'||spec?.wing?f.center-.1:f.high-.07;
    appendProxy(out,authored?.boxes||boundsProxy(asset.size,asset.scale,a.kind==='apartment'),{x:a.x-ox,y,z:a.z-oz,angle:a.angle+(authored?0:asset.yaw),bottom:f.low-.4},colors.wall,colors.roof,.91+.09*a.tint);
   }
   for(const [k,buf] of Object.entries(out)){
    if(!buf.position.length)continue;
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(buf.position,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(buf.normal,3));g.setAttribute('color',new THREE.Float32BufferAttribute(buf.color,3));g.computeBoundingSphere();
    const mesh=new THREE.Mesh(g,proxyMats[k]);mesh.position.set(ox,0,oz);mesh.castShadow=t.lod<=1;mesh.receiveShadow=true;mesh.matrixAutoUpdate=false;mesh.updateMatrix();group.add(mesh);
   }
   scene.add(group);chunks.set(key,group);return;
  }
  const placed=new Map(),streetExtra=[];let fillStreet=null;
  for(const a of v.homes){const spec=selectVisual(family,a,world.seed,allKit);const asset=(spec?originalArt.get(spec):null)||assets.get(a.assetId);if(!asset)throw Error('Missing building art '+a.assetId);const list=models.get(asset)||[];const w=Math.max(asset.size.x,asset.size.z)*asset.scale,d=Math.min(asset.size.x,asset.size.z)*asset.scale;const f=footingHeights(world,a.x,a.z,w,d,a.angle,t.lod);const compound=a.assetId==='farm-house'||spec?.wing;const y=compound?f.center-.10:f.high-.07;const bid=t.x+','+t.z+','+v.homes.indexOf(a);list.push({...a,groundY:y,bid});models.set(asset,list);placed.set(a,{asset,y});
   if(t.lod===0)BUILDINGS.set(bid,{bid,tile:key,asset,home:a,x:a.x,y,z:a.z,angle:a.angle+(asset.yaw||0),scale:asset.scale||1,meshes:new Set(),
    key:spec?'kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound):'sk-'+a.assetId});// the server's name for its art
   if(asset.baseRects&&a.kind!=='outbuilding'){
    const c=Math.cos(a.angle),s=Math.sin(a.angle),transform=(x,z)=>({x:a.x+c*x+s*z,z:a.z-s*x+c*z});
    for(const r of asset.baseRects){
     const mesh=visualSkirt(r,y+.012,(x,z)=>nearGroundHeight(world,x,z,t.lod),transform,skirts.above);
     const offset=skirts.vertices.length/3;
     for(const x of mesh.vertices)skirts.vertices.push(x);for(const x of mesh.uv)skirts.uv.push(x);for(const i of mesh.indices)skirts.indices.push(i+offset);}
   }else if(!compound&&f.high-f.low>.13)footings.push({x:a.x,z:a.z,y:(y+f.low-.12)/2,w:w*.94,d:d*.94,h:Math.max(.16,y-f.low+.12),angle:a.angle,color:0xaaa49a});
  }
  if(t.lod===0&&streetIds.length){
   // Each building's fixtures are listed with it (destruction takes down what hangs on a broken wall);
   // hidden ones (already fallen) stay out when the tile's list is rebuilt.
   const regs=[];
   for(const [home,{asset,y}] of placed){
    const c=Math.cos(home.angle),s=Math.sin(home.angle),bid=t.x+','+t.z+','+v.homes.indexOf(home),reg=BUILDINGS.get(bid);
    const random=i=>hash(Math.round(home.x),Math.round(home.z),world.seed+730+i);
    const list=streetFixtures(asset,random).map((f,i)=>({i,id:f.id,x:home.x+c*f.x+s*f.z,y:y+f.y,z:home.z-s*f.x+c*f.z,angle:home.angle+(f.turn||0),scale:f.scale,
     local:[f.x,f.y,f.z]}));
    if(reg){reg.fixtures=list;regs.push(reg);}else regs.push({bid,fixtures:list});
   }
   fillStreet=()=>{const fixtures=[...streetExtra];
    for(const r of regs)for(const f of r.fixtures)if(!HIDDEN_FIXTURES.has(r.bid+'#'+f.i))fixtures.push(f.x,f.y,f.z,f.angle,f.scale,streetIds.indexOf(f.id));
    if(fixtures.length||tileNear[STREET].has(key)){tileNear[STREET].set(key,new Float32Array(fixtures));nearDirty=true;}};
   fillStreet();
   for(const r of regs)if(r.meshes){r.refreshFixtures=fillStreet;r.fixtureAsset=id=>{const a=yardArt.find(q=>q.id===id);return a&&{asset:a,mesh:nearSets?.[STREET]?.[streetIds.indexOf(id)]?.meshes};};}
  }
  if(skirts.indices.length){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(skirts.vertices,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(skirts.uv,2));if(skirts.above)g.setAttribute('aboveSoil',new THREE.Float32BufferAttribute(skirts.above,1));g.setIndex(skirts.indices);g.computeVertexNormals();const mesh=new THREE.Mesh(g,skirtMat);mesh.receiveShadow=true;mesh.castShadow=t.lod===0;group.add(mesh);}
  const combined=new THREE.Matrix4(),tint=new THREE.Color();
  for(const [asset,homes] of models){
   // A house's static transform is identical for every material batch.
   const authored=asset.id.startsWith('original-'),transforms=homes.map(a=>{
    dummy.position.set(a.x,a.groundY,a.z);dummy.rotation.set(0,a.angle+asset.yaw,0);dummy.scale.setScalar(asset.scale);dummy.updateMatrix();
    // Owners paint plastered walls and metal roofs: per-house colour multipliers (instance colours).
    const panel=SCENE_PROFILE.walk&&a.kind==='apartment'?[[1,.982,.937],[.93,.962,.981],[.98,.948,.907],[.962,.979,.942]][Math.floor(hash(Math.round(a.x),Math.round(a.z),world.seed+610)*4)]:null;
    const wall=a.kind==='house'?WALL_PAINT[Math.floor(hash(Math.round(a.x),Math.round(a.z),world.seed+611)*WALL_PAINT.length)]:panel;
    const roof=a.kind==='house'||a.kind==='outbuilding'?ROOF_PAINT[Math.floor(hash(Math.round(a.x),Math.round(a.z),world.seed+612)*ROOF_PAINT.length)]:null;
    const plank=wall&&hash(Math.round(a.x),Math.round(a.z),world.seed+613)<.75?wall.map(c=>c*2.3):null;
    const tintV=authored?.94+.06*a.tint:.91+.09*a.tint,reg=t.lod===0&&BUILDINGS.get(a.bid);if(reg)reg.paint={tint:tintV,wall,roof,plank,authored};
    return {matrix:dummy.matrix.clone(),tint:tintV,wall,roof,plank,bid:a.bid};
   });
   // Split the existing instance batch by walking distance. Refill only
   // when a building crosses a boundary, keeping each house in exactly one LOD.
   function batchParts(parts){
    const batches=parts.map(part=>{
     const mesh=new THREE.InstancedMesh(part.geometry,part.material,homes.length);
     const role=String(part.material.userData.thermalRole||'');
     const paintKey=part.material.userData.noPaint?null:role==='plaster'?'wall':
      role==='wood'&&authored&&part.material.map?'plank':/metalRoof/.test(role)&&!/dome|steel/.test(role)?'roof':null;
     mesh.castShadow=t.lod<=1;mesh.receiveShadow=true;mesh.visible=false;group.add(mesh);
     return {mesh,part,paintKey};
    });
    return list=>{
     for(const {mesh,part,paintKey} of batches){
      mesh.visible=list.length>0;mesh.count=list.length;
      if(!mesh.visible)continue;
      for(let i=0;i<list.length;i++){
       const a=list[i],paint=paintKey&&a[paintKey];
       mesh.setMatrixAt(i,combined.multiplyMatrices(a.matrix,part.matrix));
       // remember which building each slot draws (destruction hides damaged ones)
       const u=mesh.userData;(u.bids??=[])[i]=a.bid;(u.src??=[])[i]=[a.matrix,part.matrix];
       const reg=BUILDINGS.get(a.bid);if(reg)reg.meshes.add(mesh);
       if(HIDDEN_BUILDINGS.has(a.bid))mesh.setMatrixAt(i,ZERO_MATRIX);
       if(paint)tint.setRGB(paint[0]*a.tint,paint[1]*a.tint,paint[2]*a.tint);
       else tint.setScalar(a.tint);
       mesh.setColorAt(i,tint);
      }
      mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
     }
    };
   }
   if(!SCENE_PROFILE.walk||t.lod!==0||!asset.kit){
    batchParts(t.lod===0?asset.parts:asset.lodParts)(transforms);
    continue;
   }
   const near=batchParts(asset.parts),far=batchParts(asset.lodParts);
   const range=asset.id.startsWith('sa-')?WALK_LOD.apartment:WALK_LOD.house;
   if(!buildingLODs.has(key))buildingLODs.set(key,[]);
   buildingLODs.get(key).push(p=>{
    let changed=false;
    for(let i=0;i<homes.length;i++){
     const h=homes[i],a=transforms[i],limit=walkDetailDistance(range,SCENE_PROFILE.range.value,a.near,WALK_LOD.buildingHysteresis);
     const close=(p.x-h.x)**2+(p.z-h.z)**2<limit*limit;
     if(a.near!==close){a.near=close;changed=true;}
    }
    if(changed){near(transforms.filter(a=>a.near));far(transforms.filter(a=>!a.near));}
   });
   nearDirty=true;
  }
  // Small details (driveways, fences, yard props) are built on a later frame: decorate(key).
  const decorate=(prepared=null)=>{
  const drive=new Map();
   for(const lot of v.lots){
    // Courtyards, forecourts and the ways into homesteads are street-life patches; farms keep a trodden yard.
    if(lot.kind!=='farm'&&lot.kind!=='industry')continue;
    // A trodden yard at farms, paths to homes.
    const paved=isPaved(lot.kind),farm=lot.kind==='farm'||lot.kind==='industry',length=lot.setback+(farm?lot.houseDepth*.5:1),mid=lot.front+lot.side*length/2;
    const point=(along,off)=>v.point(lot.u+off,mid+lot.side*along);
    const width=farm?Math.min(lot.width-4,lot.houseWidth+6):paved?Math.min(14,Math.max(4,lot.houseWidth*.45)):lot.kind==='villa'?3.4:2.6;
    ribbon(drive,point,length,width,roadMats[farm?'dirt':paved?(lot.kind==='apartment'?'roadWorn':'concrete'):lot.style>.55?'gravel':'dirt'],.010);
   }
  flushRibbons(group,drive);
  // Fences, gates, poles, wires, gas pipes, wells, woodpiles (village-life.mjs), merged per material.
  const life=prepared||villageLife(world,v,{walk:SCENE_PROFILE.walk});
  contact?.add(key,placed,v.gardenTrees||[],life.obstacles||[]);
  if(life.obstacles?.length){
   const solid=makeClaims(5);
   for(const shape of life.obstacles)solid.add('solid',shape);
   walkTiles.set(key,solid);
  }
  if(streetIds.length){
   const extras=life.props.filter(p=>streetIds.includes(p.kind));
   if(extras.length){
    for(const p of extras)streetExtra.push(p.x,p.y,p.z,p.angle,p.scale??1,streetIds.indexOf(p.kind));
    if(fillStreet)fillStreet();else{tileNear[STREET].set(key,new Float32Array(streetExtra));nearDirty=true;}
   }
  }
  if(life.weeds?.length){tileNear[0].set(key,life.weeds);nearDirty=true;}
  if(life.areas?.length)setGroundAreas(key,life.areas);
  {const list=life.props.filter(p=>propIds.includes(p.kind));if(list.length){const arr=new Float32Array(list.length*6);list.forEach((p,i)=>arr.set([p.x,p.y,p.z,p.angle,1,propIds.indexOf(p.kind)],i*6));tileNear[PROPS].set(key,arr);nearDirty=true;}}
  {const cars=life.props.filter(p=>p.kind==='car');if(cars.length){const arr=new Float32Array(cars.length*6);cars.forEach((c,i)=>arr.set([c.x,c.y,c.z,c.angle,1,Math.min(PARKED_CARS.length-1,Math.floor(c.r*PARKED_CARS.length))],i*6));tileNear[1].set(key,arr);nearDirty=true;}}
  const lifeMeshes={};
  for(const [k,b] of Object.entries(life.batches)){
   if(!b.position.length)continue;
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(b.position,3));g.setAttribute('normal',new THREE.BufferAttribute(b.normal,3));g.setAttribute('uv',new THREE.BufferAttribute(b.uv,2));g.setAttribute('color',new THREE.BufferAttribute(b.color,3));g.computeBoundingSphere();
   const patchy=k.startsWith('pv-'),m=makeStreetMesh(g,k==='pv-road'?roadPatch(roadKey):lifeMats[k]);m.castShadow=k!=='wire'&&k!=='chain'&&k!=='mural'&&!patchy;m.receiveShadow=true;m.matrixAutoUpdate=false;if(patchy)m.renderOrder=PATCH_ORDER[k]||3;group.add(m);
   lifeMeshes[k]=m;
  }
  // What the blocks carry (murals, fire ladders, escape stairs): vertex ranges per building.
  attach(life.attached,i=>t.x+','+t.z+','+i,lifeMeshes);
  // Light pools under the street lamps (a small grid that follows the ground).
  {const lamps=STREET_LAMPS?life.props.filter(p=>p.kind==='lamp'):[];if(lamps.length){const pos=[],uv=[],idx=[],N=4,R=9;
   for(const l of lamps){const base=pos.length/3;for(let j=0;j<=N;j++)for(let i=0;i<=N;i++){const x=l.x+(i/N-.5)*2*R,z=l.z+(j/N-.5)*2*R;pos.push(x,nearGroundHeight(world,x,z)+.06,z);uv.push(i/N,j/N);}
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){const a=base+j*(N+1)+i;idx.push(a,a+N+1,a+1,a+1,a+N+1,a+N+2);}}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeBoundingSphere();
   const m=new THREE.Mesh(g,poolMat);m.renderOrder=2;m.matrixAutoUpdate=false;group.add(m);
   const gp=[],gc=[],gi=[];for(const l of lamps){const b=gp.length/3;for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]){gp.push(x,y,0);gc.push(l.x,l.y-.04,l.z);}gi.push(b,b+1,b+2,b,b+2,b+3);}
   const hg=new THREE.BufferGeometry();hg.setAttribute('position',new THREE.Float32BufferAttribute(gp,3));hg.setAttribute('center',new THREE.Float32BufferAttribute(gc,3));hg.setIndex(gi);
   hg.boundingSphere=new THREE.Sphere().setFromPoints(lamps.map(l=>new THREE.Vector3(l.x,l.y,l.z)));hg.boundingSphere.radius+=12;
   const halo=new THREE.Mesh(hg,glowMat);halo.renderOrder=9;halo.matrixAutoUpdate=false;group.add(halo);}}
  // House connections against the real street-facing wall of each placed model.
  if(life.links?.length){
   const walls=life.links.map(l=>{const lot=v.lots[l.lot];if(!lot)return null;
    const home=v.homes.find(h=>(h.kind==='house'||h.kind==='villa')&&Math.abs(h.u-lot.u)<.01&&Math.abs(h.v-lot.v)<.01),p=home&&placed.get(home);if(!p)return null;
    const A=p.asset,swap=Math.abs(Math.sin(A.yaw||0))>.7,X=(swap?A.size.z:A.size.x)*A.scale/2,Z=(swap?A.size.x:A.size.z)*A.scale/2;
    const f=A.anchors?.front||{x0:-X+.35,x1:X-.35,z:-Z+.3,eave:A.size.y*A.scale*.5};
    const c=Math.cos(home.angle),s=Math.sin(home.angle),W=(x,z)=>[home.x+c*x+s*z,p.y,home.z-s*x+c*z];
    return {a:W(f.x0,f.z),b:W(f.x1,f.z),out:[-s,-c],eave:f.eave,y:p.y,bid:t.x+','+t.z+','+v.homes.indexOf(home)};});
   const linkBatches=houseLinks(world,v,life.links,walls),linkMeshes={};
   for(const [k,b] of Object.entries(linkBatches)){
    if(!b.position.length)continue;const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(b.position,3));g.setAttribute('normal',new THREE.BufferAttribute(b.normal,3));g.setAttribute('uv',new THREE.BufferAttribute(b.uv,2));g.setAttribute('color',new THREE.BufferAttribute(b.color,3));g.computeBoundingSphere();
    const m=makeStreetMesh(g,lifeMats[k]);m.castShadow=k!=='wire';m.receiveShadow=true;m.matrixAutoUpdate=false;group.add(m);linkMeshes[k]=m;
   }
   // Gas risers, meters and service-drop brackets on each house wall.
   attach(linkBatches.attached,i=>walls[i]?.bid,linkMeshes);
  }
  // Decorative front-garden plants, seating, containers and planters. 
  // Keep these small details near the camera; no additional gameplay data.
  if(yardArt.length){
   populateYard(world,v,life,yardArt,yard);
  }
  const furnishings=[];
  for(const [asset,items] of yard){
   const id=yardIds.indexOf(asset.id);
   for(const p of items)furnishings.push(p.x,p.y,p.z,p.angle,p.scale/asset.scale,id);
  }
  if(furnishings.length){tileNear[YARDS].set(key,new Float32Array(furnishings));nearDirty=true;}
  batch(group,trim);
  };
  batch(group,footings,footingMat);scene.add(group);chunks.set(key,group);if(t.lod===0)decorations.set(key,{group,run:decorate}); // fences and yard life only on the nearest tiles
 },dispose(){
  contact?.dispose();
  for(const k of [...chunks.keys()])drop(k);for(const sets of nearSets||[])for(const set of sets)for(const m of set?.meshes||[]){scene.remove(m);m.dispose();}for(const m of gardenSets||[]){scene.remove(m);m.geometry.dispose();m.material.map?.dispose();m.material.dispose();m.dispose();}unit.dispose();trimMat.dispose();footingMat.dispose();for(const m of [...Object.values(proxyMats),...Object.values(lifeMats)]){for(const t of [m.map,m.normalMap,m.roughnessMap])t?.dispose();m.dispose();}poolMat.dispose();glowMat.dispose();for(const m of roadPatchMats.values())m.dispose();skirtMat.dispose();for(const m of propMats.values())m.dispose();for(const m of Object.values(roadMats))m.dispose();
  const geometries=new Set(),materials=new Set(),textures=new Set();
  for(const a of [...buildingArt,...yardArt,...generatedArt()])for(const p of [...a.parts,...(a.lodParts||[])]){geometries.add(p.geometry);materials.add(p.material);for(const t of Object.values(p.material))if(t?.isTexture)textures.add(t);}
  for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();
 }};
}

// Local ornamental grass. No physics or placement data is exported. The
// visible ground follows the same triangulated surface as the near tile mesh.
export function makeGroundCover(scene,world,grass=null){
 const points=[],indices=[],uv=[];
 // Three crossed tapered tufts, with uneven blade tips. Single batched draw.
 for(let i=0;i<3;i++){const a=i*Math.PI/3,co=Math.cos(a),si=Math.sin(a),k=points.length/3;
  // The baked clump's roots sit baseV up the card: lower the card so the grass stands on the ground.
  if(grass){const y0=-1.16*(grass.userData?.baseV??0)-.02;points.push(-.58*co,y0,-.58*si,.58*co,y0,.58*si,.58*co,y0+1.16,.58*si,-.58*co,y0+1.16,-.58*si);}
  else points.push(-.36*co,0,-.36*si,.36*co,0,.36*si,.18*co,.55,.18*si,-.16*co,.82,-.16*si);
  uv.push(0,0,1,0,1,1,0,1);
  // Both windings as separate front faces: with up-facing normals, a double-sided material would flip the
  // normal for back faces and render half the grass black.
  indices.push(k,k+1,k+2,k,k+2,k+3,k+2,k+1,k,k+3,k+2,k);
 }
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(indices);
 // Grass cards take the ground's lighting (normals up), not the dark side-lit look of vertical quads.
 geo.setAttribute('normal',new THREE.Float32BufferAttribute(new Float32Array(points.length).map((_,i)=>i%3===1?1:0),3));
 const mat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,side:THREE.FrontSide,map:grass,alphaTest:grass?0.40:0});mat.userData.thermalClass=THERMAL_CLASS.GRASS;
 if(SCENE_PROFILE.walk){
  if(grass){
   // Use the same dry/live ground as the nearby blades. Recover the tuft's
   // relative lightness without multiplying dark baked grass by a second green.
   mat.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,turfUniforms(scene));
    sh.vertexShader='uniform sampler2D turfMask;uniform vec3 turfWindow;varying float vDry;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
     vec2 root=instanceMatrix[3].xz;
     vec4 sod=texture2D(turfMask,(root-turfWindow.xy+.5)*turfWindow.z);
     float blend=(1.-smoothstep(18.,29.,length(root-cameraPosition.xz)))*step(.001,turfWindow.z);
     transformed*=mix(1.,smoothstep(.08,.52,sod.a),blend);
     vDry=blend*sod.r;`);
    sh.fragmentShader='varying float vDry;\n'+sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
     float value=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
     vec3 leaf=mix(vec3(.124,.136,.064),vec3(.241,.192,.095),vDry);
     diffuseColor.rgb=leaf*clamp(.69+value*4.2,.69,1.56);`);
   };
   mat.customProgramCacheKey=()=>'summer-tuft-v1';
  }
  windMaterial(mat,{amp:.22,height:1});
 }
 const cap=13000,mesh=new THREE.InstancedMesh(geo,mat,cap),d=new THREE.Object3D(),color=new THREE.Color();
 mesh.count=0;mesh.visible=false;mesh.receiveShadow=true;mesh.castShadow=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);
 let last='',lastCount=0,seen=-1;
 return {get count(){return lastCount;},update(camera){const x=camera.position.x,z=camera.position.z,h=elevation(world,x,z);if(camera.position.y-h>90||!contains(world,x,z)){mesh.visible=false;last='';lastCount=0;return;}
  const step=1.65,ix=Math.floor(x/step),iz=Math.floor(z/step),key=`${Math.floor(ix/10)},${Math.floor(iz/10)}`;if(key===last&&seen===GROUND_AREAS_VERSION.value)return;last=key;seen=GROUND_AREAS_VERSION.value;let count=0;
  // Street-life patches (paving keeps clumps off, litter under trees thins them).
  const near=[];for(const list of GROUND_AREAS.values())for(let i=0;i<list.length;i+=6){const r=Math.max(list[i+2],list[i+3]);if(Math.abs(list[i]-x)<r+100&&Math.abs(list[i+1]-z)<r+100)near.push(...list.subarray(i,i+6));}
  const areas=new Float32Array(near);const cx=Math.floor(ix/10)*10,cz=Math.floor(iz/10)*10,villages=new Map();
  for(let j=-56;j<=56&&count<cap;j++)for(let i=-56;i<=56&&count<cap;i++){if(i*i+j*j>56*56)continue;const gx=cx+i,gz=cz+j,px=(gx+hash(gx,gz,world.seed+350))*step,pz=(gz+hash(gx,gz,world.seed+351))*step;
   if(!contains(world,px,pz))continue;const tx=Math.floor(px/world.tileSize),tz=Math.floor(pz/world.tileSize),tile=`${tx},${tz}`;if(world.tiles?.[tile]?.albedo||world.tiles?.[tile]?.vegetation)continue;
   const py=nearGroundHeight(world,px,pz);if(py<3)continue;const forest=vegetation(world,px,pz);if(!villages.has(tile))villages.set(tile,villageForTile(world,tx,tz));const f=surfaceAt(world,px,pz,fieldAt(world,px,pz),py,forest,villages.get(tile));
   // Grass in yards too, but not on paved courts, vegetable beds or roads.
   if(f.road>.18||f.court>.3||f.garden>.35||forest>.92||f.kind===2&&f.verge<.25&&f.yard<.3)continue;
   const cover=areas.length?groundCover(px,pz,areas):0,chance=(f.yard>.65?.62:f.verge>.3?.98:forest>.45?.70:f.kind===3||f.kind===5?.93:f.kind===0?.84:f.kind===1?.57:.45)*(cover>=1?0:1-cover);if(hash(gx,gz,world.seed+352)>chance)continue;
   const r=hash(gx,gz,world.seed+353);d.position.set(px,py-.06,pz);d.rotation.set(0,r*Math.PI*2,0);const scale=(f.kind===0?.70+r*.40:f.kind===1?.45+r*.45:.75+r*.85)*(f.yard>.65?.55:1);
   d.scale.set(scale,scale*(f.kind===0?1.15:.65+r*.60),scale);d.updateMatrix();mesh.setMatrixAt(count,d.matrix);color.setHex(grass?(f.kind===1?0xd8d0a0:r>.5?0xb8dc96:0xa4c07a):(f.kind===1?0xa89b65:r>.5?0x717c43:0x8a8951)).multiplyScalar(grass?1.3:1);mesh.setColorAt(count++,color);
  }
  mesh.count=count;mesh.visible=count>0;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;if(count)mesh.computeBoundingSphere();lastCount=count;
 },dispose(){scene.remove(mesh);mesh.dispose();geo.dispose();mat.dispose();grass?.dispose();}};
}
