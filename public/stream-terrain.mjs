import {MEADOW_DETAIL,MEADOW_NORMAL,turfUniforms} from './summer-surfaces.mjs';
import * as THREE from '/vendor/three.module.js';
import {mapReference,SCENE_PROFILE} from './village-visual.mjs';
import {makeAmbientTraffic} from './ambient-traffic.mjs';
import { makeCountryside, makeGroundCover } from './countryside-props.mjs';
import { visibleTiles, tileURL } from './world-pack.mjs';
import {buildSceneData} from './scene-build.mjs';
// Streaming is independent of the simulation loop. Geometry is limited to the
// current 9x9 tile window; custom textures are released when the tile leaves it.
// Packs ground photos (already loaded) into one mipmapped sRGB texture array, 1024² per layer.
// A missing photo becomes a mid-grey layer; the shader's ready flags keep it unused.
function makeGroundArray(surfaces,keys,renderer,size=1024){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 const ctx=canvas.getContext('2d',{willReadFrequently:true}),data=new Uint8Array(size*size*4*keys.length);
 keys.forEach((k,i)=>{
  const img=surfaces[k]?.image;
  if(img&&(img.width||img.videoWidth)){ctx.clearRect(0,0,size,size);ctx.drawImage(img,0,0,size,size);data.set(ctx.getImageData(0,0,size,size).data,i*size*size*4);}
  else data.fill(128,i*size*size*4,(i+1)*size*size*4);
 });
 const t=new THREE.DataArrayTexture(data,size,size,keys.length);
 t.format=THREE.RGBAFormat;t.type=THREE.UnsignedByteType;t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;
 t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());t.needsUpdate=true;
 return t;
}
export function streamTerrain(scene,renderer,world,forest,detail,normal,weather,surfaces={},grass=null,buildingArt=[],yardArt=[],{flightCoverage=false}={}){
 const loader=new THREE.TextureLoader(),loaded=new Map(),pending=new Map();let wanted=new Map(),queue=[],lastCenter='',disposed=false,failures=0;
 let commitsPaused=false,commitWaiters=[],trafficReady=false;
 const timings={},recent=[];let workerFallbacks=0,frameCost=0;
 function record(name,ms){const a=timings[name]??={count:0,total:0,max:0};a.count++;a.total+=ms;a.max=Math.max(a.max,ms);if(ms>=16){recent.push({name,ms:Math.round(ms*10)/10,at:Math.round(performance.now())});if(recent.length>80)recent.shift();}}
 function timed(name,fn){const start=performance.now();try{return fn();}finally{record(name,performance.now()-start);}}
 // Serialize heavyweight main-thread commits, yielding between them. Delay more
 // when the preceding actual render already consumed the frame budget.
 let commitTail=Promise.resolve();
 function commit(fn){const run=commitTail.then(async()=>{await new Promise(resolve=>setTimeout(resolve,frameCost>28?48:16));await waitCommit();return fn();});commitTail=run.catch(()=>{});return run;}
 let builder=null,buildSerial=0;const builds=new Map();
 function stopBuilder(reason){builder?.terminate();builder=null;for(const j of builds.values()){clearTimeout(j.timer);j.reject(Error(reason));}builds.clear();}
 async function buildData(kind,t,mask=null){
  try{return await new Promise((resolve,reject)=>{
   if(!builder){builder=new Worker('/scene-build-worker.mjs',{type:'module'});builder.onmessage=({data:m})=>{const j=builds.get(m.id);if(!j)return;builds.delete(m.id);clearTimeout(j.timer);if(m.error)j.reject(Error(m.error));else{record(kind+'Worker',m.ms);j.resolve(m.data);}};builder.onerror=e=>stopBuilder(e.message||'Scene worker error');builder.onmessageerror=()=>stopBuilder('Scene worker message error');}
   const id=++buildSerial,timer=setTimeout(()=>stopBuilder('Scene worker timeout'),30000);builds.set(id,{resolve,reject,timer});
   try{builder.postMessage({id,kind,world,tile:t,mask});}catch(e){stopBuilder(String(e));}
  });}catch(e){if(disposed)throw e;workerFallbacks++;console.warn('Scene worker fallback',kind,e.message);return commit(()=>disposed?null:timed(kind+'Fallback',()=>buildSceneData(kind,world,t,mask)));}
 }
 function pauseCommits(on){commitsPaused=on;if(!on){for(const resume of commitWaiters.splice(0))resume();}traffic.setLoadingPaused(on);}
 async function waitCommit(){while(commitsPaused&&!disposed)await new Promise(resolve=>commitWaiters.push(resolve));}
 const countryside=makeCountryside(scene,world,surfaces,buildingArt,yardArt,weather,{flightCoverage}),cover=makeGroundCover(scene,world,grass),traffic=makeAmbientTraffic(scene,world,weather?.light);
 // A single background worker keeps texture generation off the render thread.
 let worker=null,serial=0;const jobs=new Map();
 function stopArt(reason){worker?.terminate();worker=null;for(const j of jobs.values()){clearTimeout(j.timer);j.reject(Error(reason));}jobs.clear();}
 function art(t){return new Promise((resolve,reject)=>{try{if(!worker){worker=new Worker('/assets/landscape-worker.js',{type:'module'});worker.onmessage=({data})=>{const j=jobs.get(data.id);if(!j)return;jobs.delete(data.id);clearTimeout(j.timer);if(data.error)j.reject(Error(data.error));else j.resolve(data);};worker.onerror=e=>stopArt(e.message||'Landscape worker failed');worker.onmessageerror=()=>stopArt('Landscape worker message failed');}const id=++serial;const timer=setTimeout(()=>stopArt('Landscape texture timeout'),45000);jobs.set(id,{resolve,reject,timer});worker.postMessage({id,world,x:t.x,z:t.z,lod:t.lod});}catch(e){stopArt(String(e));reject(e);}});}
 function applyArt(e,tex){tex.colorSpace=THREE.SRGBColorSpace;tex.generateMipmaps=true;tex.minFilter=THREE.LinearMipmapLinearFilter;tex.magFilter=THREE.LinearFilter;tex.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());if(e.tex&&e.tex!==tex)e.tex.dispose();e.tex=tex;e.mesh.material.map=tex;e.mesh.material.vertexColors=false;e.mesh.material.needsUpdate=true;upload(tex);}
 // Upload (and mipmap) now, while the tile loads, instead of on the first frame it enters the view.
 function upload(tex){try{timed('textureUpload',()=>renderer.initTexture(tex));}catch(e){console.warn('Texture pre-upload skipped',e);}}
 const blankMask=new THREE.DataTexture(new Uint8Array([0,0,0,0]),1,1,THREE.RGBAFormat);blankMask.needsUpdate=true;
 function applyMask(e,tex){if(e.maskTex&&e.maskTex!==tex)e.maskTex.dispose();e.maskTex=tex;if(tex){tex.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());tex.needsUpdate=true;upload(tex);}e.mesh.material.userData.surfaceMask.value=tex||blankMask;e.mesh.material.userData.maskReady.value=tex?1:0;}
 const repeats=Math.max(1,Math.round(world.tileSize/28));normal.repeat.set(repeats,repeats);
 // Ground photos that share one texture unit (sampler2DArray): the terrain shader also carries the normal map,
 // environment map and three CSM shadow cascades, and many GPUs allow only 16 texture units per shader.
 const GROUND_LAYERS=['dirt','forest','lawn','mud','earth'],groundArray=makeGroundArray(surfaces,GROUND_LAYERS,renderer);
 const material=()=>{const m=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.92,normalMap:normal,normalScale:new THREE.Vector2(.88,.88),envMapIntensity:.07,side:THREE.DoubleSide});
 m.userData.surfaceMask={value:blankMask};m.userData.maskReady={value:0};
 m.onBeforeCompile=s=>{
 if(SCENE_PROFILE.walk){
  Object.assign(s.uniforms,turfUniforms(scene));
  s.fragmentShader='uniform sampler2D turfMask;uniform vec3 turfWindow;\n'+s.fragmentShader;
 }
 s.uniforms.summerRange=SCENE_PROFILE.range;s.uniforms.surfaceMask=m.userData.surfaceMask;s.uniforms.maskReady=m.userData.maskReady;
 for(const key of ['asphalt','concrete','gravel','rock'])s.uniforms['photo_'+key]={value:surfaces[key]||detail};s.uniforms.photo_ground={value:groundArray};s.uniforms.walkProfile={value:SCENE_PROFILE.walk?1:0};s.uniforms.photoNearReady={value:new THREE.Vector3(surfaces.lawn?1:0,surfaces.mud?1:0,surfaces.earth?1:0)};s.uniforms.photoRoadReady={value:new THREE.Vector4(...['asphalt','concrete','gravel','dirt'].map(k=>surfaces[k]?1:0))};s.uniforms.photoGroundReady={value:new THREE.Vector2(surfaces.forest?1:0,surfaces.rock?1:0)};s.uniforms.photoRefRoad={value:new THREE.Vector4(...['asphalt','concrete','gravel','dirt'].map(mapReference))};s.uniforms.photoRefForest={value:mapReference('forest')};s.uniforms.photoRefRock={value:mapReference('rock')};s.uniforms.groundDetail={value:detail};s.uniforms.cloudTime=weather.time;s.uniforms.solarDirection=weather.light.direction;s.uniforms.solarDirect=weather.light.direct;s.vertexShader='varying vec3 tileWorld; varying vec3 terrainNormal; varying vec2 surfaceUV; varying float groundCloudShade; uniform float cloudTime; uniform vec3 solarDirection; uniform float solarDirect;\n'+weather.glsl+s.vertexShader.replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
 tileWorld=(modelMatrix*vec4(transformed,1.0)).xyz; surfaceUV=uv; terrainNormal=normalize(mat3(modelMatrix)*normal);
 vec2 cloudHit=tileWorld.xz+max(0.0,2200.0-tileWorld.y)*solarDirection.xz/max(.08,solarDirection.y);
 groundCloudShade=1.0-.16*solarDirect*cloudOpacity(skyCloudFbm(cloudCoord(cloudHit,cloudTime)));`);s.fragmentShader='varying vec3 tileWorld; varying vec3 terrainNormal; varying vec2 surfaceUV; varying float groundCloudShade; uniform sampler2D groundDetail; uniform sampler2D surfaceMask; uniform float maskReady; uniform vec4 photoRoadReady; uniform vec2 photoGroundReady; uniform vec4 photoRefRoad; uniform float photoRefForest; uniform float photoRefRock; uniform sampler2D photo_asphalt; uniform sampler2D photo_concrete; uniform sampler2D photo_gravel; uniform sampler2D photo_rock; uniform highp sampler2DArray photo_ground; uniform vec3 photoNearReady; uniform float walkProfile;uniform float summerRange;\nfloat groundHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat groundNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(groundHash(i),groundHash(i+vec2(1,0)),f.x),mix(groundHash(i+vec2(0,1)),groundHash(i+vec2(1,1)),f.x),f.y);}\nfloat groundMud=0.0;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
 vec2 d=tileWorld.xz/28.0;vec3 a=texture2D(groundDetail,d).rgb;vec3 b=texture2D(groundDetail,mat2(.8,-.6,.6,.8)*d*.61+vec2(.37,.11)).rgb;vec3 c=texture2D(groundDetail,mat2(.6,.8,-.8,.6)*d*2.13+vec2(.72,.21)).rgb;
 vec4 surfaceWeights=texture2D(surfaceMask,surfaceUV);
 vec3 v=clamp((a*.44+b*.34+c*.22)*3.1,vec3(.75),vec3(1.32));
 float w=1.0-smoothstep(450.0,2200.0,length(vViewPosition));
 float grit=clamp(dot(c,vec3(.299,.587,.114))*3.2,.76,1.28);
 vec3 soilDetail=mix(v,vec3(grit)*vec3(1.04,.98,.91),surfaceWeights.r*.65);
 vec3 roadDetail=mix(vec3(.92),vec3(grit),.42);
 vec3 detailColor=mix(soilDetail,roadDetail,surfaceWeights.g);
 detailColor=mix(detailColor,vec3(.80,.85,.73)*v,surfaceWeights.a*.30);
 diffuseColor.rgb*=mix(vec3(1.0),detailColor,w*.63);
 // Fine roadside gravel and darker forest-floor patches, not fake directional shadows.
 diffuseColor.rgb*=1.0-.14*surfaceWeights.a*w*(1.0-grit*.65);
 // Photographic surface layers. All masks are continuous in world space.
 float nearPhoto=1.0-smoothstep(120.0,900.0,length(vViewPosition));
 vec2 uvPhoto=tileWorld.xz/4.0;
 float type=surfaceWeights.r*3.0;
 // Keep the authored base palette across LODs; photographic maps contribute
 // bounded relative luminance detail, rather than replacing it with their raw colors.
 vec3 luma=vec3(.2126,.7152,.0722);
 float ap=clamp(dot(texture2D(photo_asphalt,uvPhoto).rgb,luma)/max(.01,photoRefRoad.x),.55,1.65);
 float cp=clamp(dot(texture2D(photo_concrete,uvPhoto*.75).rgb,luma)/max(.01,photoRefRoad.y),.55,1.65);
 float gp=clamp(dot(texture2D(photo_gravel,uvPhoto*1.15).rgb,luma)/max(.01,photoRefRoad.z),.55,1.65);
 float dp=clamp(dot(texture(photo_ground,vec3(uvPhoto*.80,0.0)).rgb,luma)/max(.01,photoRefRoad.w),.55,1.65);
 vec3 asphalt=diffuseColor.rgb*mix(1.0,ap,.72*photoRoadReady.x);
 vec3 concrete=diffuseColor.rgb*mix(1.0,cp,.65*photoRoadReady.y);
 vec3 gravel=diffuseColor.rgb*mix(1.0,gp,.64*photoRoadReady.z);
 vec3 dirt=diffuseColor.rgb*mix(1.0,dp,.62*photoRoadReady.w);
 vec3 roadPhoto=mix(asphalt,concrete,clamp(type,0.0,1.0));
 roadPhoto=mix(roadPhoto,gravel,clamp(type-1.0,0.0,1.0));
 roadPhoto=mix(roadPhoto,dirt,clamp(type-2.0,0.0,1.0));
 float roadCore=surfaceWeights.g;
 float shoulder=max(0.0,surfaceWeights.b-roadCore);
 diffuseColor.rgb=mix(diffuseColor.rgb,mix(dirt,gravel,.35),nearPhoto*shoulder*.72);
 diffuseColor.rgb=mix(diffuseColor.rgb,roadPhoto,nearPhoto*roadCore*.92);
 float forestDetail=clamp(dot(texture(photo_ground,vec3(uvPhoto,1.0)).rgb,luma)/max(.01,photoRefForest),.60,1.55);
 diffuseColor.rgb*=mix(1.0,forestDetail,nearPhoto*surfaceWeights.a*.64*photoGroundReady.x);
 float slope=1.0-clamp(normalize(terrainNormal).y,0.0,1.0);
 float rockPatch=.5+.25*sin(tileWorld.x*.038+sin(tileWorld.z*.021))+.25*sin(tileWorld.z*.054+tileWorld.x*.017);
 float rock=smoothstep(.012,.056,slope+rockPatch*.012)*smoothstep(.30,.74,rockPatch)*(1.0-roadCore)*(1.0-surfaceWeights.a)*maskReady;
 float rockDetail=clamp(dot(texture2D(photo_rock,uvPhoto*.55).rgb,luma)/max(.01,photoRefRock),.65,1.45);
 vec3 rockColor=vec3(.15,.14,.12)*mix(1.0,rockDetail,nearPhoto*photoGroundReady.y);
 diffuseColor.rgb=mix(diffuseColor.rgb,rockColor,rock*.84);
 // Near ground zoning (world space, no tiling): photographic grass colour on vegetated ground, yellowed and
 // lush patches, worn bare earth, and wet mud by the roads. Fades out beyond a few hundred metres.
 float nearZone=(1.0-smoothstep(70.0,300.0,length(vViewPosition)))*maskReady;
 if(nearZone>.001){
  vec2 wp=tileWorld.xz;
  float n1=groundNoise(wp/41.0),n2=groundNoise(wp/11.0+17.3),n3=groundNoise(wp/3.3+5.1),n4=groundNoise(wp/1.1+31.7);
  vec3 base=diffuseColor.rgb;
  // Vegetated unless road, rock or brown (ploughed/bare) ground in the authored palette.
  float soilish=smoothstep(.010,.045,base.r-base.g);
  float veg=(1.0-roadCore)*(1.0-rock)*(1.0-soilish)*(1.0-smoothstep(.2,.6,shoulder));
  // Real grass colour variation relative to the authored palette.
  vec3 lawnRel=clamp(texture(photo_ground,vec3(wp/2.6,2.0)).rgb/vec3(.157,.1183,.0485),vec3(.45),vec3(1.9));
  vec3 lawnRel2=clamp(texture(photo_ground,vec3(mat2(.8,-.6,.6,.8)*wp/7.3,2.0)).rgb/vec3(.157,.1183,.0485),vec3(.45),vec3(1.9));
  // A real grass albedo (brightness kept near the palette's), modulated by the grass photo.
  float baseLum=dot(base,vec3(.2126,.7152,.0722));
  // First person: a drier, more olive meadow (summer in the steppe-forest belt), less lawn-like.
  vec3 grassAlbedo=mix(vec3(.074,.118,.038),vec3(.083,.098,.047),walkProfile)*clamp(baseLum/.11,.7,1.35);
  vec3 grass=mix(base,grassAlbedo,.62)*mix(vec3(1.0),mix(lawnRel,lawnRel2,.4)*vec3(.92,1.04,1.05),.55*photoNearReady.x);
  float dry=smoothstep(mix(.52,.38,walkProfile),mix(.86,.78,walkProfile),n1*.65+n2*.35);
  float lush=smoothstep(.55,.85,1.0-n1)*(1.0-dry);
  grass*=mix(vec3(1.0),mix(vec3(1.16,1.04,.70),vec3(1.30,1.10,.62),walkProfile),dry*mix(.55,.75,walkProfile));
  grass*=mix(vec3(1.0),vec3(.82,.94,.80),lush*.45);
  diffuseColor.rgb=mix(base,grass,veg*nearZone);
  // Worn bare earth: scattered patches in grass, more along the road shoulders.
  float lum=dot(base,vec3(.2126,.7152,.0722));
  vec3 earth=texture(photo_ground,vec3(wp/2.2,4.0)).rgb*(lum/.13)*vec3(1.0,.96,.92);
  float bare=smoothstep(.74,.90,n2*.55+n3*.30+n4*.15)*veg+smoothstep(.55,.80,n3*.6+n4*.4)*shoulder*.8;
  diffuseColor.rgb=mix(diffuseColor.rgb,earth,clamp(bare,0.0,1.0)*nearZone*photoNearReady.z*.85);
  // Wet mud in low spots by the road edges and in shoulder ruts.
  vec3 mud=texture(photo_ground,vec3(wp/1.8,3.0)).rgb*(lum/.11)*.85;
  groundMud=smoothstep(.62,.82,n2*.5+n3*.5)*clamp(shoulder*1.6+surfaceWeights.b*.4,0.0,1.0)*(1.0-roadCore)*nearZone*photoNearReady.y;
  diffuseColor.rgb=mix(diffuseColor.rgb,mud,groundMud*.9);
  ${SCENE_PROFILE.walk?MEADOW_DETAIL:''}
 }`) .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
 vec4 materialWeights=texture2D(surfaceMask,surfaceUV);
 roughnessFactor=mix(.93,.86,materialWeights.r);
 roughnessFactor=mix(roughnessFactor,.77,materialWeights.g);
 roughnessFactor=clamp(roughnessFactor+.10*materialWeights.b-.12*texture2D(groundDetail,tileWorld.xz/28.0).r,.66,1.0);
 roughnessFactor=mix(roughnessFactor,.42,groundMud*.85);`).replace('#include <normal_fragment_maps>',`vec3 baseNormalAA=normal;
#include <normal_fragment_maps>
float normalRoad=texture2D(surfaceMask,surfaceUV).g;
 normal=normalize(mix(baseNormalAA,normal,(1.0-smoothstep(280.0,1700.0,length(vViewPosition)))*(1.0-.76*normalRoad)));
 ${SCENE_PROFILE.walk?MEADOW_NORMAL:''}`).replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
 // Interpolated cloud shade calculated in the vertex stage.
 reflectedLight.directDiffuse*=groundCloudShade;reflectedLight.directSpecular*=groundCloudShade;`);};m.customProgramCacheKey=()=> 'stream-land-grounded-v5-material-palette';countryside.contact?.receive(m);return m;};
 const key=t=>`${t.x},${t.z}`;
 function drop(k){const e=loaded.get(k);if(!e)return;forest.drop(k);countryside.drop(k);scene.remove(e.mesh);e.mesh.geometry.dispose();e.mesh.material.dispose();e.tex?.dispose();e.maskTex?.dispose();loaded.delete(k);}
 function build(t,data){const g=new THREE.BufferGeometry();for(const [name,values,size] of [['position',data.positions,3],['normal',data.normals,3],['color',data.colors,3],['uv',data.uv,2]])g.setAttribute(name,new THREE.BufferAttribute(values,size));g.setIndex(new THREE.BufferAttribute(data.indices,1));g.computeBoundingSphere();const m=material(),mesh=new THREE.Mesh(g,m);mesh.receiveShadow=true;mesh.castShadow=t.lod<=1;mesh.position.set(t.x*world.tileSize,0,t.z*world.tileSize);return {mesh,t};}
 async function add(t){const k=key(t),data=await buildData('terrain',t);if(disposed||!data)return;let e;await commit(()=>{if(disposed||wanted.get(k)?.lod!==t.lod)return;const old=loaded.get(k);e=timed('terrainCommit',()=>build(t,data));if(old){if(old.tex){const held=old.tex;old.tex=null;applyArt(e,held);e.custom=old.custom;if(old.maskTex){const heldMask=old.maskTex;old.maskTex=null;applyMask(e,heldMask);}}drop(k);}scene.add(e.mesh);loaded.set(k,e);timed('countryside',()=>countryside.add(k,t));});if(!e)return;
  // Driveways, fences and yard props of near tiles on a following frame; street detail is built in the worker.
  const life=t.lod===0&&countryside.wantsLife(k)?await buildData('life',{...t,walk:SCENE_PROFILE.walk}):null;
  await commit(()=>{if(loaded.get(k)===e)timed('countrysideDetail',()=>countryside.decorate(k,life));});
  const url=tileURL(world,t.x,t.z,'albedo');
  if(url&&!e.custom){try{const tex=await loader.loadAsync(url);await waitCommit();if(disposed||loaded.get(k)!==e){tex.dispose();return;}await commit(()=>{if(loaded.get(k)!==e){tex.dispose();return;}applyArt(e,tex);applyMask(e,null);e.custom=true;});}catch(err){failures++;console.warn('Tile albedo unavailable',k,err);}}
  if(!e.custom&&!disposed&&loaded.get(k)===e){try{const result=await art(t);await waitCommit();if(disposed||loaded.get(k)!==e)return;const tex=new THREE.DataTexture(result.bytes,result.width,result.height,THREE.RGBAFormat);tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.flipY=false;tex.needsUpdate=true;await commit(()=>{if(loaded.get(k)!==e){tex.dispose();return;}applyArt(e,tex);});if(result.mask){const maskTex=new THREE.DataTexture(result.mask,result.maskSize,result.maskSize,THREE.RGBAFormat);maskTex.magFilter=THREE.LinearFilter;maskTex.minFilter=THREE.LinearMipmapLinearFilter;maskTex.generateMipmaps=true;maskTex.needsUpdate=true;await commit(()=>{if(loaded.get(k)!==e){maskTex.dispose();return;}applyMask(e,maskTex);});}}catch(err){failures++;console.warn('Synthetic tile art unavailable',k,err);}}
  if(disposed||loaded.get(k)!==e)return;
  let mask=null;const maskURL=tileURL(world,t.x,t.z,'vegetation');if(maskURL){try{const tex=await loader.loadAsync(maskURL);await waitCommit();try{if(disposed||loaded.get(k)!==e)return;const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(tex.image,0,0,128,128);const data=ctx.getImageData(0,0,128,128).data;mask=data;}finally{tex.dispose();}}catch(err){failures++;console.warn('Tile vegetation mask unavailable',k,err);}}
  if(disposed||loaded.get(k)!==e)return;const forestData=await buildData('forest',t,mask);await commit(()=>{if(forestData&&loaded.get(k)===e)timed('forestCommit',()=>forest.add(k,t,forestData));});
 }
 function reconcile(x,z){const center=`${Math.floor(x/world.tileSize)},${Math.floor(z/world.tileSize)}`;if(center===lastCenter)return;lastCenter=center;const list=visibleTiles(world,x,z);wanted=new Map(list.map(t=>[key(t),t]));for(const k of loaded.keys())if(!wanted.has(k))drop(k);queue=list.filter(t=>loaded.get(key(t))?.t.lod!==t.lod);}
 // At most one new tile every PUMP_MS, so geometry, props and forest work is spread over frames.
 let lastPump=-Infinity;const PUMP_MS=110;
 function pump(limit=1){const t0=performance.now();if(commitsPaused||t0-lastPump<PUMP_MS)return;for(let i=0;i<limit&&pending.size<2&&queue.length;i++){lastPump=t0;const t=queue.shift(),k=key(t);if(wanted.get(k)?.lod!==t.lod||pending.has(k)||loaded.get(k)?.t.lod===t.lod)continue;const job=add(t).catch(err=>{failures++;console.error('Tile failed',k,err);}).finally(()=>{pending.delete(k);const next=wanted.get(k);if(next&&next.lod!==t.lod&&loaded.get(k)?.t.lod!==next.lod)queue.push(next);});pending.set(k,job);}}
 return {blocksWalk:countryside.blocksWalk,async initialize(x,z){reconcile(x,z); // Load spawn's 3x3 neighborhood before enabling controls.
  const near=queue.filter(t=>t.lod===0);queue=queue.filter(t=>t.lod!==0);for(const t of near)await add(t);void traffic.start().finally(()=>{trafficReady=true;countryside.setParkedArt(traffic.parkedArt?.()||[]);});},
  isTileReady(x,z){const k=key({x:Math.floor(x/world.tileSize),z:Math.floor(z/world.tileSize)});return loaded.get(k)?.t.lod===0&&!pending.has(k);},
  setLoadingPaused:pauseCommits,setFrameCost(ms){frameCost=ms;},acceptAmbient(snapshot){traffic.accept(snapshot);},get ambientSeq(){return traffic.sequence;},
  update(camera,seconds){countryside.updateWireMaterial();if(commitsPaused)return;reconcile(camera.position.x,camera.position.z);pump();timed('forestUpdate',()=>forest.update(camera,seconds));timed('groundCover',()=>cover.update(camera));countryside.setNight(weather?.light?.day?.value??1);timed('nearWeeds',()=>countryside.updateNear(camera,seconds));timed('trafficUpdate',()=>traffic.update(camera,seconds));},stats(){return {tiles:loaded.size,pending:pending.size+queue.length,active:pending.size,required:[...wanted.values()].filter(t=>t.lod<=1).length,requiredReady:[...wanted.values()].filter(t=>t.lod<=1&&loaded.get(key(t))?.t.lod===t.lod&&!pending.has(key(t))).length,trafficReady,workerFallbacks,recent:recent.slice(),timings:Object.fromEntries(Object.entries(timings).map(([k,a])=>[k,{count:a.count,mean:a.total/a.count,max:a.max}])),failures,trees:forest.total,near:forest.nearby,hamlets:countryside.count,groundCover:cover.count,ambientVehicles:traffic.count};},dispose(){disposed=true;groundArray.dispose();pauseCommits(false);stopArt('Landscape disposed');stopBuilder('Landscape disposed');queue=[];wanted.clear();for(const k of [...loaded.keys()])drop(k);forest.dispose();countryside.dispose();cover.dispose();traffic.dispose();blankMask.dispose();for(const t of Object.values(surfaces))t.dispose();}};
}
