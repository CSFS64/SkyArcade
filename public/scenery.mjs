import {WIND,WIND_GLSL,windMaterial} from './wind.mjs';
import {ROAD_FILES} from './road-art.mjs';
import {FACADE_TEXTURES,SCENE_PROFILE,WALK_LOD,walkDetailDistance,walkTreeCap} from './village-visual.mjs';
import {loadBuildingArt,loadYardArt} from './countryside-props.mjs';
import * as THREE from '/vendor/three.module.js';
import { Sky } from '/vendor/Sky.js';
import { Water } from '/vendor/addons/objects/Water.js';
import { GLTFLoader } from '/vendor/addons/loaders/GLTFLoader.js';
import { elevation, vegetation } from './world-pack.mjs';
import { streamTerrain } from './stream-terrain.mjs';
import { installAtmosphere, hazeSky } from './atmosphere.mjs';
import { THERMAL_CLASS, THERMAL_PROFILE, setThermalFrame, treeThermalClass, THERMAL_PARS_CLASSES, THERMAL_PARS_SKY, THERMAL_SKY_PARS_EXTRA, THERMAL_SKY_GLSL, THERMAL_TREE_GLSL, THERMAL_WATER_GLSL } from './thermal.mjs';
installAtmosphere(THREE);
import { shelterAt, villageForTile, villageMask, fieldAt, surfaceAt, nearGroundHeight } from './countryside-layout.mjs';
// Standalone fictional scenery: cutout forest assets and animated shoreline water.
const tau=Math.PI*2;
// Shadow-only low-poly canopies. The actual visible tree asset is unchanged.
// No color or depth is written in the normal camera pass.
const canopyShadowGeometry=new THREE.CylinderGeometry(.16,.34,.66,6,1);
const canopyShadowMaterial=new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false});
function forestShadow(list,scene,species){if(!list.length)return null;const mesh=new THREE.InstancedMesh(canopyShadowGeometry,canopyShadowMaterial,list.length),d=new THREE.Object3D();for(let i=0;i<list.length;i++){const p=list[i],h=p.height??(10+p.r*9);d.position.set(p.x,p.y+h*.63,p.z);d.rotation.set(0,p.s*tau,0);d.scale.set(h*(species===1?.72:1.15),h,h*(species===1?.72:1.15));d.updateMatrix();mesh.setMatrixAt(i,d.matrix);}mesh.computeBoundingSphere();mesh.castShadow=true;scene.add(mesh);return mesh;}

function grain(x,y){let n=Math.imul(x+17,374761393)^Math.imul(y+31,668265263);return ((Math.imul(n^(n>>>13),1274126177)>>>0)/4294967295);}
const cloudFunctions=`
 float skyCloudHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float skyCloudNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(skyCloudHash(i),skyCloudHash(i+vec2(1,0)),f.x),mix(skyCloudHash(i+vec2(0,1)),skyCloudHash(i+vec2(1,1)),f.x),f.y);}
 float skyCloudFbm(vec2 p){float v=0.0,a=.5;for(int i=0;i<4;i++){v+=a*skyCloudNoise(p);p=mat2(.8,-.6,.6,.8)*p*2.04+vec2(5.2,1.3);a*=.5;}return v;}
 vec2 cloudCoord(vec2 p,float t){return p*.00036+vec2(t*.0012,t*.00033);}
 float cloudOpacity(float d){return smoothstep(.44,.69,d);}
 `;
// Ray-marched participating cloud volume. The weather coverage field is shared
// with ground cloud shadows; fine 3-D erosion changes cloud shape, not the map.
export const VOLUME_CLOUD_GLSL=`
 ${cloudFunctions}
 uniform float volumeTime;uniform float volumeDay;uniform vec3 volumeSun;uniform vec3 volumeSunColor;
 float volumeHash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
 float volumeNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(mix(volumeHash(i),volumeHash(i+vec3(1,0,0)),f.x),mix(volumeHash(i+vec3(0,1,0)),volumeHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(volumeHash(i+vec3(0,0,1)),volumeHash(i+vec3(1,0,1)),f.x),mix(volumeHash(i+vec3(0,1,1)),volumeHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
 float volumeDensity(vec3 p){float h=(p.y-1500.0)/1600.0;float profile=smoothstep(0.0,.18,h)*(1.0-smoothstep(.55,1.0,h));if(profile<=0.0)return 0.0;
 vec2 uv=cloudCoord(p.xz,volumeTime);float cover=skyCloudFbm(uv);float shape=smoothstep(.44,.69,cover);if(shape<.002)return 0.0;
 vec3 q=vec3(uv.x*4.0,h*3.1,uv.y*4.0);float detail=volumeNoise(q)*.67+volumeNoise(q*2.03+7.1)*.33;
 return clamp((shape-(1.0-detail)*.28)*profile*1.7,0.0,1.0);}
 vec3 cloudVolume(vec3 background,vec3 origin,vec3 ray){
 if(abs(ray.y)<.008)return background;
 float a=(1500.0-origin.y)/ray.y,b=(3100.0-origin.y)/ray.y;
 float t0=max(0.0,min(a,b)),t1=min(28000.0,max(a,b));if(t1<=t0)return background;
 // Adapt step count to ray length instead of sampling a long horizon ray at 32 planes.
 float steps=clamp(ceil((t1-t0)/300.0),24.0,48.0);
 float ds=(t1-t0)/steps;
 // Interleaved, static pixel jitter breaks up the coherent horizontal bands.
 float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 float trans=1.0;vec3 scatter=vec3(0.0);float mu=dot(ray,normalize(volumeSun));
 float phase=.35+.65*pow(max(0.0,mu),8.0);vec3 skyFill=mix(vec3(.006,.009,.021),vec3(.29,.40,.55),volumeDay);
 for(int i=0;i<48;i++){if(float(i)>=steps)break;vec3 p=origin+ray*(t0+(float(i)+mix(.15,.85,jitter))*ds);float den=volumeDensity(p);if(den>.004){
 float optical=0.0;for(int j=0;j<3;j++){optical+=volumeDensity(p+volumeSun*(180.0+float(j)*350.0))*350.0;}
 float sunlight=exp(-optical*.0038);float extinction=1.0-exp(-den*ds*.0035);
 vec3 light=skyFill*(.55+.45*exp(-den*1.6))+volumeSunColor*volumeDay*sunlight*(.65+1.3*phase)*smoothstep(0.0,.12,volumeSun.y);
 scatter+=trans*extinction*light;trans*=1.0-extinction;if(trans<.015)break;}}
 float edge=1.0-smoothstep(17000.0,28000.0,t0);return mix(background,background*trans+scatter,edge*smoothstep(.008,.075,abs(ray.y)));}
 `;
function makeSky(shared=null,time=null){const sky=new Sky();sky.scale.setScalar(35000);sky.frustumCulled=false;sky.renderOrder=-1000;const u=sky.material.uniforms;u.turbidity.value=2.7;u.rayleigh.value=2.4;u.mieCoefficient.value=.0035;u.mieDirectionalG.value=.80;u.sunPosition.value.set(-2200,1250,1400);hazeSky(THREE,sky.material,shared);
 if(shared&&time&&new URLSearchParams(location.search).get('clouds')!=='0'){
 Object.assign(u,{volumeTime:time,volumeDay:shared.day,volumeSun:shared.direction,volumeSunColor:shared.sunColor});
 const marker='#include <tonemapping_fragment>';sky.material.fragmentShader=VOLUME_CLOUD_GLSL+'\n'+sky.material.fragmentShader.replace(marker,`gl_FragColor.rgb=cloudVolume(gl_FragColor.rgb,cameraPosition,normalize(vWorldPosition-cameraPosition));\n${marker}`);sky.material.needsUpdate=true;}
 // LWIR sky for the visible dome only (never the environment probe).
 if(shared?.thermalOn&&time){
  Object.assign(u,{thermalOn:shared.thermalOn,thermalSkyHorizon:shared.thermalSkyHorizon,thermalSkyZenith:shared.thermalSkyZenith,thermalSkyCloud:shared.thermalSkyCloud,thermalSunHot:shared.thermalSunHot});
  const marker='#include <tonemapping_fragment>',fs=sky.material.fragmentShader;
  sky.material.fragmentShader=(fs.includes('cloudVolume(')?'#define THERMAL_CLOUDS\n':'')+'uniform float thermalOn;\n'+THERMAL_PARS_SKY+THERMAL_SKY_PARS_EXTRA+'\n'+fs.replace(marker,THERMAL_SKY_GLSL+'\n'+marker);sky.material.needsUpdate=true;
 }
 return sky;}
// Photographic near-ground detail modulates the unique aerial atlas instead of replacing it.
async function configureLand(material,renderer,loader){
 const [macro,detail,normal]=await Promise.all(['/assets/island-art.jpg','/assets/ground-diff.jpg','/assets/ground-normal.jpg'].map(p=>loader.loadAsync(p)));
 for(const t of [macro,detail])t.colorSpace=THREE.SRGBColorSpace;
 macro.wrapS=macro.wrapT=THREE.ClampToEdgeWrapping;
 for(const t of [detail,normal]){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());}
 macro.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());
 normal.repeat.set(400,400);material.map=macro;material.vertexColors=false;material.normalMap=normal;material.normalScale.set(.42,.42);
 material.onBeforeCompile=shader=>{
  shader.uniforms.groundDetail={value:detail};
  shader.vertexShader='varying vec2 skyUv;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nskyUv=uv;');
  shader.fragmentShader='uniform sampler2D groundDetail;\nvarying vec2 skyUv;\n'+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
   vec2 d=skyUv*400.0;vec3 da=texture2D(groundDetail,d).rgb;vec3 db=texture2D(groundDetail,mat2(.8,-.6,.6,.8)*d*.61+vec2(.37,.11)).rgb;
   vec3 variation=clamp(mix(da,db,.42)*2.4,vec3(.48),vec3(1.55));float detailWeight=1.0-smoothstep(250.0,1300.0,length(vViewPosition));
   diffuseColor.rgb*=mix(vec3(1.0),variation,detailWeight*.75);`);
 };material.customProgramCacheKey=()=> 'civilian-detail-v5';material.needsUpdate=true;
 return macro;
}
// Render the installed GLTF trees into view-dependent, alpha-tested impostors.
// The full 3D meshes are reserved for the immediate neighborhood.
function bakeTree(renderer,model,bounds,withNormals=false){
 const size=bounds.getSize(new THREE.Vector3()),mid=bounds.getCenter(new THREE.Vector3());
 const group=new THREE.Group();group.add(model);model.position.sub(new THREE.Vector3(mid.x,bounds.min.y,mid.z));
 // Use an outer transform so the imported model's root scale is preserved.
 const normalized=new THREE.Group();normalized.add(group);normalized.scale.setScalar(1/size.y);
 const scene=new THREE.Scene();scene.add(normalized,new THREE.AmbientLight(0xffffff,Math.PI));
 const span=Math.max(1.25,Math.hypot(1,size.x/size.y,size.z/size.y))*1.12;
 const N=SCENE_PROFILE.walk?768:256,target=new THREE.WebGLRenderTarget(N,N,{depthBuffer:true});target.texture.colorSpace=THREE.SRGBColorSpace;
 const normalTarget=withNormals?new THREE.WebGLRenderTarget(N,N,{depthBuffer:true}):null;
 if(normalTarget)normalTarget.texture.colorSpace=THREE.LinearSRGBColorSpace;
 const prior=renderer.getRenderTarget(),clear=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha(),auto=renderer.autoClear;
 const cam=new THREE.OrthographicCamera(-span/2,span/2,span/2,-span/2,.01,12);
 function image(elevation,normalPass=false){
  cam.position.set(0,.5+3*Math.sin(elevation),3*Math.cos(elevation));cam.up.set(0,elevation===Math.PI/2?0:1,elevation===Math.PI/2?-1:0);cam.lookAt(0,.5,0);cam.updateMatrixWorld(true);
  const buffer=normalPass?normalTarget:target;renderer.setRenderTarget(buffer);renderer.setClearColor(0x000000,0);renderer.autoClear=true;renderer.render(scene,cam);
  const raw=new Uint8Array(N*N*4);renderer.readRenderTargetPixels(buffer,0,0,N,N,raw);
  // Keep the readback in bottom-up GPU order. A 2D canvas premultiplies
  // transparent pixels, erasing the foliage colour padding before mipmapping.
  // Blended edges come out premultiplied over transparent black, and transparent texels are black: both
  // darken the mip levels (distant grass and impostors turned into black specks). Un-premultiply, then
  // fill transparent texels with the mean opaque colour so mipmaps average toward the real colour.
  {const d=raw;let sr=0,sg=0,sb=0,n=0;
   for(let i=0;i<d.length;i+=4){const a=d[i+3];if(a>0&&a<255){const k=255/a;d[i]=Math.min(255,d[i]*k);d[i+1]=Math.min(255,d[i+1]*k);d[i+2]=Math.min(255,d[i+2]*k);}if(a>160){sr+=d[i];sg+=d[i+1];sb+=d[i+2];n++;}}
   if(n){const fill=normalPass?[128,128,255]:[sr/n,sg/n,sb/n];for(let i=0;i<d.length;i+=4)if(d[i+3]<8){d[i]=fill[0];d[i+1]=fill[1];d[i+2]=fill[2];}}}
  const tex=new THREE.DataTexture(raw,N,N);
  tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;tex.needsUpdate=true;tex.colorSpace=normalPass?THREE.NoColorSpace:THREE.SRGBColorSpace;tex.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());return tex;
 }
 const swaps=[],clones=new Map();
 try{const atlas={side:image(0),oblique:image(Math.PI/4),top:image(Math.PI/2),span};
 if(withNormals){
 // Bake view-space leaf/branch normals using the original alpha-tested
 // geometry and material normal maps, not a spherical billboard normal.
 const meshes=[];model.traverse(o=>{if(o.isMesh)meshes.push(o);});
 if(meshes.every(o=>(Array.isArray(o.material)?o.material:[o.material]).every(m=>m?.isMeshStandardMaterial))){
 const normalMaterial=m=>{if(clones.has(m))return clones.get(m);const c=m.clone();c.toneMapped=false;c.fog=false;
 c.onBeforeCompile=sh=>{sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>','gl_FragColor=vec4(normal*.5+.5,diffuseColor.a);');};
 c.customProgramCacheKey=()=> 'tree-normal-bake-v1';clones.set(m,c);return c;};
 for(const o of meshes){swaps.push([o,o.material]);o.material=Array.isArray(o.material)?o.material.map(normalMaterial):normalMaterial(o.material);}
 atlas.normalSide=image(0,true);atlas.normalOblique=image(Math.PI/4,true);atlas.normalTop=image(Math.PI/2,true);
 }}return atlas;
 }finally{for(const [o,m] of swaps)o.material=m;for(const m of clones.values())m.dispose();renderer.setRenderTarget(prior);renderer.setClearColor(clear,alpha);renderer.autoClear=auto;target.dispose();normalTarget?.dispose();}
}
// One camera-facing impostor per distant tree, with three baked elevation views.
// No crossed planes or separate floating horizontal canopy are rendered.
function treeImpostor(atlas,weather=null){
 const uniforms=Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog),WIND,{sideMap:{value:atlas.side},obliqueMap:{value:atlas.oblique},topMap:{value:atlas.top},normalSide:{value:atlas.normalSide||atlas.side},normalOblique:{value:atlas.normalOblique||atlas.oblique},normalTop:{value:atlas.normalTop||atlas.top},normalReady:{value:atlas.normalSide?1:0}});
 if(weather){uniforms.cloudTime=weather.time;uniforms.solarDirection=weather.light.direction;uniforms.skyDay=weather.light.day;uniforms.solarDirect=weather.light.direct;uniforms.solarColor=weather.light.sunColor;}
 const fire=!!weather?.light?.fireLights;if(fire)uniforms.fireLights=weather.light.fireLights;
 if(weather?.light?.thermalOn)for(const k of ['thermalOn','thermalAir','thermalBase','thermalNight','thermalInterior','thermalSolar','thermalHeat','thermalSun','thermalDirect','thermalSunI'])uniforms[k]=weather.light[k];
 return new THREE.ShaderMaterial({uniforms,fog:true,side:THREE.DoubleSide,toneMapped:true,vertexShader:`
 ${weather?`uniform float cloudTime; uniform vec3 solarDirection; uniform float skyDay; uniform float solarDirect; ${weather.glsl}`:''}
 varying vec2 treeUv; varying float elevation; varying float treeTint; varying vec3 treeRight; varying vec3 treeUp; varying vec3 treeToward; varying vec3 treeWorld;
 ${WIND_GLSL}
 #include <fog_pars_vertex>
 void main(){
  mat4 transform=modelMatrix*instanceMatrix;
  vec3 center=(transform*vec4(0.0,0.5,0.0,1.0)).xyz;
  float size=length(transform[0].xyz);
  vec3 toward=normalize(cameraPosition-center+vec3(0.00001,0.0,0.0));
  vec3 right=cross(vec3(0.0,1.0,0.0),toward);
  right=length(right)>0.0001?normalize(right):vec3(1.0,0.0,0.0);
  vec3 up=normalize(cross(toward,right));
  vec3 world=center+size*(right*position.x+up*(position.y-0.5));
  // Crowns sway in the breeze (first person; strength is 0 in the flight view).
  world.xz+=windAt(center.xz,clamp(position.y,0.0,1.0),center.x*.13+center.z*.07)*size*.03;
  vec4 mvPosition=viewMatrix*vec4(world,1.0);
  gl_Position=projectionMatrix*mvPosition;
  treeUv=uv; treeRight=right; treeUp=up; treeToward=toward; treeWorld=world; elevation=asin(clamp(toward.y,0.0,1.0));
  treeTint=0.94+0.12*fract(sin(dot(center.xz,vec2(12.9898,78.233)))*43758.5453);
  ${weather?`vec2 hit=center.xz+max(0.0,2200.0-center.y)*solarDirection.xz/max(.08,solarDirection.y);treeTint*=1.0-.16*solarDirect*cloudOpacity(skyCloudFbm(cloudCoord(hit,cloudTime)));`:""}
  #include <fog_vertex>
 }`,fragmentShader:`
 ${weather?THERMAL_PARS_CLASSES:''}
 uniform sampler2D sideMap;uniform sampler2D obliqueMap;uniform sampler2D topMap;
 uniform sampler2D normalSide;uniform sampler2D normalOblique;uniform sampler2D normalTop;uniform float normalReady;
 ${weather?`uniform vec3 solarColor;uniform float skyDay;uniform vec3 solarDirection;uniform float solarDirect;`:""}
 varying vec2 treeUv;varying float elevation;varying float treeTint;varying vec3 treeRight;varying vec3 treeUp;varying vec3 treeToward;varying vec3 treeWorld;
 ${fire?'uniform vec4 fireLights[2];':''}
 #include <fog_pars_fragment>
 void main(){
  vec4 a,b;float w;
  if(elevation<0.785398){a=texture2D(sideMap,treeUv);b=texture2D(obliqueMap,treeUv);w=smoothstep(0.10,0.70,elevation);}
  else{a=texture2D(obliqueMap,treeUv);b=texture2D(topMap,treeUv);w=smoothstep(0.87,1.48,elevation);}
  float alpha=mix(a.a,b.a,w);if(alpha<0.42)discard;
  vec3 c=mix(a.rgb*a.a,b.rgb*b.a,w)/max(alpha,0.0001);
  ${weather?'vec3 thAlbedo=c;':''}
  ${weather?`vec2 xy=(treeUv-.5)*1.65;
  vec3 canopyN=normalize(treeRight*xy.x+treeUp*xy.y+treeToward*sqrt(max(.18,1.0-dot(xy,xy))));
  if(normalReady>.5){vec4 na,nb;if(elevation<.785398){na=texture2D(normalSide,treeUv);nb=texture2D(normalOblique,treeUv);}else{na=texture2D(normalOblique,treeUv);nb=texture2D(normalTop,treeUv);}
  vec3 n=mix((na.rgb*2.0-1.0)*na.a,(nb.rgb*2.0-1.0)*nb.a,w);
  if(length(n)>.02)canopyN=normalize(treeRight*n.x+treeUp*n.y+treeToward*n.z);}
  float lit=max(0.0,dot(canopyN,solarDirection));
  vec3 fill=mix(vec3(.015,.025,.045),vec3(.22,.29,.39),skyDay);
  float transmission=pow(max(0.0,dot(-treeToward,solarDirection)),3.0)*.16;
  float canopyAO=mix(.59,1.0,smoothstep(.04,.90,treeUv.y));
  c*=canopyAO*(fill+solarColor*solarDirect*(1.20*lit+transmission));`:""}
  ${weather&&fire?`// Explosion light, on the same scale as the scene's point lights (Lambert, inverse square, 450 m window).
  for(int i=0;i<2;i++){vec4 L=fireLights[i];if(L.w<=0.0)continue;vec3 d=L.xyz-treeWorld;float r2=max(dot(d,d),4.0);
   float win=clamp(1.0-r2*r2/4.1e10,0.0,1.0);
   c+=thAlbedo*canopyAO*vec3(1.0,.52,.24)*L.w/r2*win*win*.318*(.3+.7*max(0.0,dot(canopyN,d*inversesqrt(r2))));}`:''}
  gl_FragColor=vec4(c*treeTint,1.0);
  ${weather?THERMAL_TREE_GLSL:''}
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`});
}
async function makeForest(macro,ground,scene,renderer,weather){
 const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(macro.image,0,0,512,512);const pixels=ctx.getImageData(0,0,512,512).data;
 const sample=(x,z)=>{const ix=Math.max(0,Math.min(511,Math.floor((x/11000+.5)*512))),iy=Math.max(0,Math.min(511,Math.floor((z/11000+.5)*512)));const n=(iy*512+ix)*4;return pixels[n+1]>pixels[n]+5&&pixels[n]<85&&pixels[n+1]<122;};
 // Deterministic, dense forest points over the whole fictional island, partitioned into cullable chunks.
 const points=[new Map(),new Map()],N=720,chunk=1500;
 for(let j=0;j<N;j++)for(let i=0;i<N;i++){
  const x=(i+.12+.76*grain(i,j))/N*11000-5500,z=(j+.12+.76*grain(j+453,i))/N*11000-5500;
  if(!sample(x,z))continue;const y=ground.userData.heightAt(x,z);if(y<7)continue;
  const grove=grain(Math.floor(i/21)+763,Math.floor(j/21)+17),mix=grain(i+763,j+17);const k=mix>(grove>.69?.28:.85)?1:0,key=`${Math.floor(x/chunk)},${Math.floor(z/chunk)}`;
  let list=points[k].get(key);if(!list){list=[];points[k].set(key,list);}list.push({x,y,z,r:grain(i+123,j+31),s:grain(j+83,i+4)});
 }
 const loader=new GLTFLoader(),sets=[],dummy=new THREE.Object3D();let total=0;
 function matrix(p){dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,p.s*tau,0);dummy.scale.setScalar(p.height??(10+p.r*9));dummy.updateMatrix();return dummy.matrix;}
 const hidden=new THREE.Matrix4().makeScale(0,0,0);
 for(const [k,id] of ['tree_small_02','pine_tree_01'].entries()){
  const {scene:model}=await loader.loadAsync('/assets/models/'+id+'/tree.gltf');model.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3());if(!Number.isFinite(size.y)||size.y<.001)throw Error('Empty tree '+id);
  const pieces=[];let tris=0;model.traverse(o=>{if(o.isMesh&&!o.isSkinnedMesh){const g=o.geometry.clone().applyMatrix4(o.matrixWorld);g.translate(-(bounds.min.x+bounds.max.x)/2,-bounds.min.y,-(bounds.min.z+bounds.max.z)/2);g.scale(1/size.y,1/size.y,1/size.y);for(const m of [].concat(o.material))if(m){m.userData.thermalClass=treeThermalClass(m.name);setThermalFrame(m,{profile:THERMAL_PROFILE.TREE,min:[-size.x/size.y/2,0,-size.z/size.y/2],max:[size.x/size.y/2,1,size.z/size.y/2]});}pieces.push({g,material:o.material});tris+=(g.index?.count||g.attributes.position.count)/3;}});
  if(!pieces.length)throw Error('No tree meshes '+id);
  const atlas=bakeTree(renderer,model,bounds,true),billboard=new THREE.PlaneGeometry(atlas.span,atlas.span);billboard.translate(0,.5,0);
  const impostorMat=treeImpostor(atlas,weather),chunks=[];
  for(const list of points[k].values()){
   const meshes=[new THREE.InstancedMesh(billboard,impostorMat,list.length)];
   for(const m of meshes){m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);for(let i=0;i<list.length;i++)m.setMatrixAt(i,matrix(list[i]));m.computeBoundingSphere();scene.add(m);}
   chunks.push({list,meshes,shadow:forestShadow(list,scene,k)});total+=list.length;
  }
  // Keep actual mesh complexity bounded; oversized assets remain impostors.
  const cap=Math.min(24,Math.floor(180000/Math.max(1,tris)));
  const meshes=cap?pieces.map(p=>{const m=new THREE.InstancedMesh(p.g,p.material,cap);m.count=0;m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);m.frustumCulled=false;m.receiveShadow=true;m.castShadow=true;scene.add(m);return m;}):[];
  sets.push({cap,meshes,chunks,id,tris,selected:[]});
 }
 let last=-Infinity;const at=new THREE.Vector3(Infinity,Infinity,Infinity);let nearby=0;
 function show(entry,visible){for(const m of entry.chunk.meshes){m.setMatrixAt(entry.i,visible?matrix(entry.p):hidden);m.instanceMatrix.needsUpdate=true;}}
 return {total,get nearby(){return nearby;},update(camera,seconds){
  if(seconds-last<.45||camera.position.distanceTo(at)<12)return;last=seconds;at.copy(camera.position);nearby=0;
  for(const s of sets){
   if(!s.cap)continue;
   for(const e of s.selected)show(e,true);s.selected=[];
   const x=at.x,y=at.y,z=at.z;
   for(const ch of s.chunks){const center=ch.meshes[0].boundingSphere;if(center&&Math.hypot(center.center.x-x,center.center.z-z)>center.radius+300)continue;
    for(let i=0;i<ch.list.length;i++){const p=ch.list[i],d=(p.x-x)**2+(p.y-y)**2+(p.z-z)**2;if(d<260**2)s.selected.push({chunk:ch,i,p,d});}}
   s.selected.sort((a,b)=>a.d-b.d);s.selected.length=Math.min(s.selected.length,s.cap);
   for(let i=0;i<s.selected.length;i++){const e=s.selected[i];show(e,false);for(const m of s.meshes)m.setMatrixAt(i,matrix(e.p));}
   for(const m of s.meshes){m.count=s.selected.length;m.instanceMatrix.needsUpdate=true;}nearby+=s.selected.length;
  }
 }};
}
export function decorate(scene,renderer,ground,world,light,timed=(name,fn)=>fn(),initialSpawn=world.spawn,{flightCoverage=false}={}){
 const streaming=world?.generator==='fictional-rolling-v1';let stream=null;
 const cloudTime={value:0};const sky=makeSky(light,cloudTime);scene.add(sky);const weather={time:cloudTime,glsl:cloudFunctions,light};
 const landMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});if(!streaming){const land=new THREE.Mesh(ground,landMaterial);land.castShadow=true;land.receiveShadow=true;scene.add(land);}
 const loader=new THREE.TextureLoader();let water=null,forest=null;const status=document.getElementById('art');
 const ready=(async()=>{
  const normal=await loader.loadAsync('/assets/waternormals.jpg');normal.wrapS=normal.wrapT=THREE.RepeatWrapping;
  water=new Water(new THREE.PlaneGeometry(32000,32000),{textureWidth:512,textureHeight:512,waterNormals:normal,sunDirection:new THREE.Vector3(0,1,0),sunColor:0xfff4d9,waterColor:0x34443b,distortionScale:.9,fog:true});water.rotation.x=-Math.PI/2;water.position.y=0;scene.add(water);
  // Three r180 Water: preserve planar reflection, soften steep normals and glare,
  // and tint the fictional rolling river's shallow edge. River distance is a
  // visual approximation, not a physical depth calculation.
  water.material.uniforms.size.value=2.35;
  const original=water.material.fragmentShader;
  if(original.includes('float rf0 = 0.3;')&&original.includes('vec3 outgoingLight = albedo;')){
   water.material.uniforms.sceneryDayWater=light.day;
   water.material.fragmentShader='uniform float sceneryDayWater;\n'+original.replace('vec3( 0.1 ) + reflectionSample','vec3( 0.1 * sceneryDayWater ) + reflectionSample').replace('vec3( 1.5, 1.0, 1.5 )','vec3( 0.65, 1.0, 0.65 )').replace('100.0, 2.0, 0.5','150.0, 0.55, 0.5').replace('float rf0 = 0.3;','float rf0 = 0.045;').replace('vec3 outgoingLight = albedo;',`vec3 outgoingLight = albedo;
    ${streaming?`float riverDist=abs(worldPosition.z-1050.0*sin(worldPosition.x/3600.0)-700.0*sin(worldPosition.x/1250.0));
    float edgeTint=smoothstep(35.0,140.0,riverDist)*0.23;
    outgoingLight=mix(outgoingLight,vec3(.12,.125,.075)*(.06+.94*sceneryDayWater),edgeTint*(1.0-reflectance));`:''}
   `);water.material.needsUpdate=true;
  }
  // Water.js renders a second view. Refresh the reflection at most 12 times/sec.
  // LWIR water: nearly constant temperature plus reflected cold sky.
  if(light.thermalOn&&water.material.fragmentShader.includes('gl_FragColor = vec4( outgoingLight, alpha );')){
   for(const k of ['thermalOn','thermalAir','thermalBase','thermalNight','thermalInterior','thermalSolar','thermalHeat','thermalSun','thermalDirect','thermalSunI','thermalSkyHorizon','thermalSkyZenith'])water.material.uniforms[k]=light[k];
   water.material.fragmentShader=THERMAL_PARS_CLASSES+THERMAL_PARS_SKY+water.material.fragmentShader.replace('gl_FragColor = vec4( outgoingLight, alpha );',THERMAL_WATER_GLSL+'\n gl_FragColor = vec4( outgoingLight, alpha );');water.material.needsUpdate=true;
  }
  const reflect=water.onBeforeRender;let reflected=-Infinity;
  water.onBeforeRender=function(...args){const now=performance.now();if(now-reflected<1000/12){this.material.uniforms.eye.value.setFromMatrixPosition(args[2].matrixWorld);return;}reflected=now;timed('waterReflection',()=>reflect.apply(this,args));};
  if(streaming){
   const [detail,landNormal]=await Promise.all(['/assets/ground-diff.jpg','/assets/ground-normal.jpg'].map(p=>loader.loadAsync(p)));detail.colorSpace=THREE.SRGBColorSpace;for(const t of [detail,landNormal]){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());}
   const surfaces={};await Promise.all(['asphalt','concrete','gravel','dirt','forest','rock','lawn','mud','earth','murals'].map(async key=>{try{const t=await loader.loadAsync('/assets/surfaces/'+key+'.jpg');t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());surfaces[key]=t;}catch{console.warn('Optional grounded texture missing:',key);}}));
   await Promise.all(['asphalt','concrete','gravel','dirt','wood','foundation','slab','paver','panel','patchAsphalt','litter',...Object.keys(FACADE_TEXTURES)].flatMap(key=>(['wood','foundation','slab','paver','panel','patchAsphalt','litter',...Object.keys(FACADE_TEXTURES)].includes(key)?['','Normal','Rough']:['Normal','Rough']).map(async suffix=>{try{const t=await loader.loadAsync('/assets/surfaces/'+key+(suffix?'-'+suffix.toLowerCase():'')+'.jpg');t.colorSpace=suffix?THREE.NoColorSpace:THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());surfaces[key+suffix]=t;}catch{console.warn('Optional PBR texture missing:',key+suffix);}})));
   if(SCENE_PROFILE.walk){
    const anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());
    for(const key of ['wood','foundation','slab','panel',...Object.keys(FACADE_TEXTURES)])for(const suffix of ['','Normal','Rough']){
     const tex=surfaces[key+suffix];if(tex){tex.anisotropy=anisotropy;tex.needsUpdate=true;}
    }
   }
   let grass=null;try{const {scene:model}=await new GLTFLoader().loadAsync('/assets/models/grass_medium_01/tree.gltf');
    // The source lays 17 tufts out in a 5 m row; baked as is, each tuft became a speck. Gather the leafy ones into
    // one clump (the tall stems have dark seed heads that alone survive alpha mips at a distance).
    {const keep=['large_a','large_b','mid_a','mid_b','mid_c','large_c'],offs=[[0,0],[.14,.06],[-.12,.08],[.05,-.13],[-.09,-.07],[.16,-.06]],dropped=[];
     model.traverse(o=>{if(!o.isMesh)return;const k=keep.findIndex(n=>(o.name||'').includes(n));if(k<0)dropped.push(o);else o.position.set(offs[k][0],0,offs[k][1]);});
     if(dropped.length<16)for(const o of dropped){o.removeFromParent();o.geometry.dispose();}}
    model.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(model);if(bounds.getSize(new THREE.Vector3()).y>.001){const atlas=bakeTree(renderer,model,bounds);grass=atlas.side;
     // The bake centres the model: its base sits this far up the image (cards must be lowered by it).
     grass.userData.baseV=.5-.5/atlas.span;atlas.oblique.dispose();atlas.top.dispose();}model.traverse(o=>{if(o.isMesh){o.geometry.dispose();for(const m of (Array.isArray(o.material)?o.material:[o.material])){for(const t of Object.values(m))if(t?.isTexture)t.dispose();m.dispose();}}});}catch(e){console.warn('Optional grass model unavailable; using tuft fallback',e.message);}
   await Promise.all(ROAD_FILES.map(async ({key,suffix,path})=>{try{const t=await loader.loadAsync('/assets/'+path);t.colorSpace=suffix?THREE.NoColorSpace:THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());surfaces[key+({'':'','-normal':'Normal','-rough':'Rough','-opacity':'Opacity'}[suffix])]=t;}catch{console.warn('Optional road texture missing:',path);}}));
    // Start street-level props alongside buildings. Preserve the lower peak
    // loading demand of the flight client.
    const [buildingArt,yardArt]=SCENE_PROFILE.walk
     ?await Promise.all([loadBuildingArt(renderer),loadYardArt()])
     :[await loadBuildingArt(renderer),await loadYardArt()];
    forest=await makeStreamForest(world,scene,renderer,weather);stream=streamTerrain(scene,renderer,world,forest,detail,landNormal,weather,surfaces,grass,buildingArt,yardArt,{flightCoverage});await stream.initialize(initialSpawn.x,initialSpawn.z);
  }else{const macro=await configureLand(landMaterial,renderer,loader);forest=await makeForest(macro,ground,scene,renderer,weather);}
  status.textContent=`Forest: ${forest.total.toLocaleString()} trees · LOD + reflective water`;
 })();
 // Refresh image-based lighting with the actual world sun, rather than a
 // fixed midday environment. Exclude ray-marched clouds from the probe to
 // keep probe generation inexpensive. Retain the last valid probe on failure.
 const pmrem=new THREE.PMREMGenerator(renderer),envScene=new THREE.Scene(),envSky=makeSky(light);envSky.scale.setScalar(100);envScene.add(envSky);
 let probe=null,probeTime=-Infinity,probeDirection=new THREE.Vector3(),probeDay=-1;
 function refreshProbe(seconds){const dir=light.direction.value,day=light.day.value;if(probe&&seconds-probeTime<2)return;
 if(probe&&probeDirection.dot(dir)>.9986&&Math.abs(day-probeDay)<.08)return;
 probeTime=seconds;envSky.material.uniforms.sunPosition.value.copy(dir).multiplyScalar(450000);
 const pendingShadow=renderer.shadowMap.needsUpdate,shadowEnabled=renderer.shadowMap.enabled;
 try{renderer.shadowMap.enabled=false;const next=timed('skyProbe',()=>pmrem.fromScene(envScene,.02,.1,200));scene.environment=next.texture;probe?.dispose();probe=next;probeDirection.copy(dir);probeDay=day;landMaterial.envMapIntensity=.20;}catch(e){console.warn('Dynamic sky probe unavailable:',e);}finally{renderer.shadowMap.enabled=shadowEnabled;renderer.shadowMap.needsUpdate=pendingShadow;}}
 return {ready,blocksWalk:(x,z,r)=>stream?.blocksWalk(x,z,r)??false,isTileReady(x,z){return stream?.isTileReady(x,z)??false;},setLoadingPaused(on){stream?.setLoadingPaused(on);},setFrameCost(ms){stream?.setFrameCost(ms);},acceptAmbient(snapshot){stream?.acceptAmbient(snapshot);},get ambientSeq(){return stream?.ambientSeq??-1;},stats:()=>stream?stream.stats():({trees:forest?.total||0,near:forest?.nearby||0}),update(camera,seconds,epoch=Date.now()){sky.position.copy(camera.position);sky.material.uniforms.sunPosition.value.copy(light.direction.value).multiplyScalar(450000);cloudTime.value=((epoch%604800000)+604800000)%604800000/1000;refreshProbe(seconds);if(water){const u=water.material.uniforms;u.time.value=seconds*.32;u.sunDirection.value.copy(light.direction.value);u.sunColor.value.copy(light.sunColor.value).multiplyScalar(light.direct.value);u.waterColor.value.set(0x34443b).multiplyScalar(.08+.92*light.day.value);}if(streaming){if(water){water.position.x=Math.floor(camera.position.x/2000)*2000;water.position.z=Math.floor(camera.position.z/2000)*2000;}stream?.update(camera,seconds);}else forest?.update(camera,seconds);}};
}

// Blend two-sided card normals toward the crown envelope. Keep individual
// leaves readable, but light an entire spray coherently in the afternoon sun.
function crownMaterial(m,light,amp){
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
 m.onBeforeCompile=function(shader,r){
  previous.call(this,shader,r);
  shader.uniforms.leafSun=light.direction;
  shader.uniforms.leafDirect=light.direct;
  shader.uniforms.leafColor=light.sunColor;
  const varying='varying vec4 vCrown;\n';
  shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   vec3 envelope=vec3(position.x,.12+(position.y-.62)*.42,position.z);
   vCrown.xyz=mat3(modelViewMatrix)*mat3(instanceMatrix)*envelope;
   float exposed=smoothstep(.015,.19,length(position.xz)+.15*position.y);
   float tone=fract(dot(instanceMatrix[3].xz,vec2(.031,.077)));
   vCrown.w=.75+.23*exposed+.10*tone;`);
  shader.fragmentShader=varying+'uniform vec3 leafSun,leafColor;uniform float leafDirect;\n'+shader.fragmentShader
   .replace('#include <color_fragment>',`#include <color_fragment>
    diffuseColor.rgb*=vCrown.w*mix(vec3(.86,.95,.98),vec3(1.06,1.,.94),vCrown.w);`)
   .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
    normal=normalize(mix(normal,normalize(vCrown.xyz),.41));`)
   .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
    float through=max(0.,dot(-normalize(vViewPosition),mat3(viewMatrix)*leafSun));
    reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.,1.,.66)*leafColor*
        (leafDirect*.22*through*through*vCrown.w);`);
 };
 m.customProgramCacheKey=()=>key+'|crown-1';
 windMaterial(m,{amp,height:1});
}

// A separate pack-driven forest; only tiles in the terrain streaming window
// have instance buffers. Retains the mature GLTF source assets and view-dependent LOD.
export async function makeStreamForest(world,scene,renderer,weather){
 const loader=new GLTFLoader(),sets=[],chunks=new Map(),dummy=new THREE.Object3D(),hidden=new THREE.Matrix4().makeScale(0,0,0);
 let lastQuality=-1,nearby=0,total=0,last=-Infinity,at=new THREE.Vector3(Infinity,Infinity,Infinity);
 // Species 0 broadleaf, 1 pine, 2 Lombardy poplar, 3 birch (the last two Blender-built, both views).
 for(const id of ['tree_small_02','pine_tree_01','poplar','birch']){
  // Game-ready walk meshes. The original broadleaf exceeded the triangle budget
  // even at one instance, leaving a flat card right in front of the camera.
  const own=id==='poplar'||id==='birch',tree=id==='pine_tree_01'?'pine':own?id:'orchard';
  let compact=SCENE_PROFILE.walk||own||globalThis.location?.protocol==='https:';
  const url=compact?'/assets/models/village-kit/'+tree+'.glb':'/assets/models/'+id+'/tree.gltf';
  const {scene:model}=await loader.loadAsync(url).catch(error=>{
   if(compact)throw error;
   // The full-size forest buffer is optional on a fresh checkout.
   compact=true;
   return loader.loadAsync('/assets/models/village-kit/'+tree+'.glb');
  });
  if(compact)model.traverse(o=>{
   if(o.material?.name?.startsWith('Orchard leaves')){
    o.material.transparent=false;o.material.depthWrite=true;o.material.alphaTest=.44;
    // One leaf photograph for all broadleaves: darker for poplars, a light yellow-green for birches.
    if(id==='poplar')o.material.color.setRGB(.74,.86,.7);else if(id==='birch')o.material.color.setRGB(.98,1.04,.7);
   }
  });
  model.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3());if(size.y<.001)throw Error('Empty tree '+id);
  const pieces=[];let tris=0;model.traverse(o=>{if(o.isMesh&&!o.isSkinnedMesh){const g=o.geometry.clone().applyMatrix4(o.matrixWorld);if(compact)g.translate(0,-bounds.min.y,0);
   else g.translate(-(bounds.min.x+bounds.max.x)/2,-bounds.min.y,-(bounds.min.z+bounds.max.z)/2);
   g.scale(1/size.y,1/size.y,1/size.y);for(const m of [].concat(o.material))if(m){m.userData.thermalClass=treeThermalClass(m.name);setThermalFrame(m,{profile:THERMAL_PROFILE.TREE,min:[-size.x/size.y/2,0,-size.z/size.y/2],max:[size.x/size.y/2,1,size.z/size.y/2]});}pieces.push({g,material:o.material});tris+=(g.index?.count||g.attributes.position.count)/3;}});
  if(!pieces.length)throw Error('No tree meshes '+id);const atlas=bakeTree(renderer,model,bounds,true),bill=new THREE.PlaneGeometry(atlas.span,atlas.span);bill.translate(0,.5,0);const mat=treeImpostor(atlas,weather),cap=SCENE_PROFILE.walk?walkTreeCap(tris):Math.min(48,Math.floor(260000/Math.max(1,tris)));
  if(SCENE_PROFILE.walk)for(const p of pieces){
   if(p.material.name.startsWith('Orchard leaves'))crownMaterial(p.material,weather.light,.13);
  }
  const detailed=cap?pieces.map(p=>{const m=new THREE.InstancedMesh(p.g,p.material,cap);m.count=0;m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);m.frustumCulled=false;m.receiveShadow=true;m.castShadow=true;scene.add(m);return m;}):[];
  sets.push({bill,mat,atlas,cap,detailed,pieces,selected:[]});
 }
 // A willow is a close broadleaf variant. Keep its original root, height,
 // shadow proxy and distant card. Use the same number of near tree slots.
 let willow=[];
 if(SCENE_PROFILE.walk)try{
  const model=(await loader.loadAsync('/assets/models/village-kit/willow.glb')).scene;
  model.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(model),scale=1/(box.max.y-box.min.y);
  const parts=[];
  model.traverse(o=>{
   if(!o.isMesh)return;
   const label={wood:'Poplar bark',twigs:'Poplar twigs',leaves:'Orchard leaves'}[o.material.name];
   const src=sets[2].pieces.find(p=>p.material.name===label).material;
   const g=o.geometry.applyMatrix4(o.matrixWorld).translate(0,-box.min.y,0).scale(scale,scale,scale);
   const m=src.clone();
   if(label==='Orchard leaves'){
    m.color.setRGB(.81,.93,.77);delete m.userData.wind;
    crownMaterial(m,weather.light,.17);
   }
   const mesh=new THREE.InstancedMesh(g,m,sets[0].cap);
   mesh.castShadow=mesh.receiveShadow=true;mesh.count=0;parts.push(mesh);
  });
  if(parts.length===3){willow=parts;scene.add(...parts);}
 }catch(e){console.warn('Keeping local broadleaves:',e.message);}
 function fillNear(meshes,count){
  for(const m of meshes){
   m.count=count;m.visible=count>0;m.instanceMatrix.needsUpdate=true;
   if(SCENE_PROFILE.walk&&count){
    m.frustumCulled=true;m.computeBoundingSphere();m.boundingSphere.radius+=.35;
   }
  }
 }
 function matrix(p){dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,p.s*tau,0);dummy.scale.setScalar(p.height??(10+p.r*9));dummy.updateMatrix();return dummy.matrix;}
 function show(e,visible){
  if(chunks.get(e.key)?.[e.species]!==e.entry)return;
  const {mesh,shadow,proxy,shadowStep}=e.entry;
  mesh.setMatrixAt(e.i,visible?matrix(e.p):hidden);mesh.instanceMatrix.needsUpdate=true;
  // A real, alpha-tested crown casts its own dappled shadow. Retaining
  // the solid stand-in here filled in all the gaps between branches.
  if(proxy&&e.i%shadowStep===0){
   const index=e.i/shadowStep;
   shadow.setMatrixAt(index,visible?restore.fromArray(proxy,index*16):hidden);
   shadow.instanceMatrix.needsUpdate=true;
  }
 }
 const restore=new THREE.Matrix4();
 function drop(key){const entries=chunks.get(key);if(!entries)return;for(const e of entries){if(e.mesh){scene.remove(e.mesh);e.mesh.dispose();}if(e.shadow){scene.remove(e.shadow);e.shadow.dispose();}total-=e.list.length;}chunks.delete(key);last=-Infinity;}
 return {get total(){return total;},get nearby(){return nearby;},drop,add(key,t,data){drop(key);const entries=data.map(({list,matrices,shadows,shadowStep},k)=>{if(!list.length)return {list,mesh:null};const a=sets[k],mesh=new THREE.InstancedMesh(a.bill,a.mat,list.length);mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.instanceMatrix.array.set(matrices);mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();scene.add(mesh);total+=list.length;let shadow=null;if(shadows.length){shadow=new THREE.InstancedMesh(canopyShadowGeometry,canopyShadowMaterial,shadows.length/16);shadow.instanceMatrix.array.set(shadows);shadow.instanceMatrix.needsUpdate=true;shadow.computeBoundingSphere();shadow.castShadow=true;scene.add(shadow);}return {list,mesh,shadow,shadowStep,proxy:shadow&&SCENE_PROFILE.walk?shadows:null};});chunks.set(key,entries);last=-Infinity;
 },update(camera,seconds){if(seconds-last<.45||(lastQuality===SCENE_PROFILE.range.value&&last!==-Infinity&&camera.position.distanceTo(at)<(SCENE_PROFILE.walk?2:12)))return;lastQuality=SCENE_PROFILE.range.value;last=seconds;at.copy(camera.position);nearby=0;
  for(let k=0;k<sets.length;k++){
    const a=sets[k],retained=new Map();
    for(const e of a.selected){
     show(e,true);
     if(SCENE_PROFILE.walk&&chunks.get(e.key)?.[k]===e.entry){
      let indices=retained.get(e.entry);if(!indices){indices=new Set();retained.set(e.entry,indices);}indices.add(e.i);
     }
    }
    a.selected=[];if(!a.cap)continue;
    for(const [key,entries] of chunks){
     const entry=entries[k];if(!entry.mesh)continue;
     const sphere=entry.mesh.boundingSphere;if(sphere&&Math.hypot(sphere.center.x-at.x,sphere.center.z-at.z)>sphere.radius+300)continue;
     const prior=retained.get(entry);
     for(let i=0;i<entry.list.length;i++){
      const p=entry.list[i],d=(p.x-at.x)**2+(p.y-at.y)**2+(p.z-at.z)**2;
      const keep=!!prior?.has(i);
      const range=SCENE_PROFILE.walk?walkDetailDistance(WALK_LOD.tree,SCENE_PROFILE.range.value,keep,WALK_LOD.treeHysteresis):260;
      if(d<range*range)a.selected.push({key,entry,species:k,i,p,d,rank:SCENE_PROFILE.walk&&keep?Math.max(0,Math.sqrt(d)-5)**2:d});
     }
    }
    a.selected.sort((a,b)=>a.rank-b.rank);
   a.selected.length=Math.min(Math.max(1,Math.round(a.cap*SCENE_PROFILE.range.value)),a.selected.length);
   let normal=0,pendulous=0;
   for(const e of a.selected){
    const p=e.p;
    // Larger garden trees and low river meadows only. No new tree points.
    const isWillow=k===0&&willow.length&&((p.height>=8&&p.r<.18)||(p.y<23&&p.r<.32));
    const idx=isWillow?pendulous++:normal++;
    show(e,false);
    const transform=matrix(p);
    for(const m of isWillow?willow:a.detailed)m.setMatrixAt(idx,transform);
   }
   fillNear(a.detailed,normal);
   if(k===0)fillNear(willow,pendulous);
   nearby+=a.selected.length;}
 },dispose(){for(const m of willow){scene.remove(m);m.geometry.dispose();m.material.dispose();m.dispose();}for(const k of [...chunks.keys()])drop(k);for(const a of sets){for(const m of a.detailed){scene.remove(m);m.dispose();}a.bill.dispose();a.mat.dispose();for(const t of [a.atlas.side,a.atlas.oblique,a.atlas.top,a.atlas.normalSide,a.atlas.normalOblique,a.atlas.normalTop])t?.dispose();for(const p of a.pieces)p.g.dispose();}}};
}
