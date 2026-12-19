import * as THREE from '/vendor/three.module.js';
import { CSM } from '/vendor/addons/csm/CSM.js';
import { solarState } from './world-light.mjs';
import { THERMAL_PARS_CLASSES, THERMAL_PARS_SKY, THERMAL_VERTEX_PARS, THERMAL_VERTEX_MAIN, thermalMaterialPars, thermalSurfaceGLSL, thermalClimate, THERMAL_CLASS_COUNT, THERMAL_INTERIOR_C } from './thermal.mjs';
import { makeThermalOutput } from './thermal-output.mjs';
// walk: first-person profile. Cascades end at 30 m, 160 m and 900 m (flight: 450 m, 1.8 km, 5.5 km) with
// small frustum padding, so near shadows (fences, window frames, people) are a couple of centimetres
// per texel instead of a dozen; softer filtering and a smaller normal bias for close-up contact.
export function makeVisualLighting(scene,camera,renderer,{walk=false}={}){
 const hemi=new THREE.HemisphereLight(0xb9d2ed,0x77644b,.3);scene.add(hemi);
 const csm=walk
  ?new CSM({camera,parent:scene,cascades:3,maxFar:900,mode:'custom',customSplitsCallback:(n,near,far,out)=>out.push(30/far,160/far,1),shadowMapSize:2048,shadowBias:-.00005,lightNear:1,lightFar:5000,lightMargin:450,lightDirection:new THREE.Vector3(1,-1,1).normalize()})
  :new CSM({camera,parent:scene,cascades:3,maxFar:5500,mode:'custom',customSplitsCallback:(n,near,far,out)=>out.push(450/far,1800/far,1),shadowMapSize:2048,shadowBias:-.000025,lightNear:1,lightFar:16000,lightMargin:5500,lightDirection:new THREE.Vector3(1,-1,1).normalize()});
 csm.fade=true;
 // r180's near cascade fade margin is quadratic and can be only a few metres.
 // Broaden the overlap and enlarge the shadow frusta together.
 const chunk=THREE.ShaderChunk.lights_fragment_begin;
 const oldMargin='margin = 0.25 * pow( closestEdge, 2.0 );';
 const widerFade=chunk.includes(oldMargin);
 if(widerFade)THREE.ShaderChunk.lights_fragment_begin=chunk.replace(oldMargin,'margin = max( 0.04, 0.25 * pow( closestEdge, 2.0 ) );');
 function updateFrustums(){
  csm.updateFrustums();
  for(const [i,l] of csm.lights.entries()){
   const c=l.shadow.camera;
   if(widerFade){const pad=walk?[4,18,90][i]??90:220;c.left-=pad;c.right+=pad;c.top+=pad;c.bottom-=pad;}
   if(walk){
    // Retain caster margin; normalize world-space bias for each shadow footprint.
    const width=c.right-c.left,height=c.top-c.bottom,texel=Math.max(width,height)/csm.shadowMapSize;
    c.far=csm.lightMargin+Math.hypot(width,height)+100;
    l.shadow.bias=-Math.max(.12,texel*1.6)/(c.far-c.near);
    l.shadow.normalBias=Math.max(.055,texel*.75);
   }
   c.updateProjectionMatrix();
  }
 }
 updateFrustums();const shadowDebug=new URLSearchParams(location.search).get('shadow')==='0';for(const l of csm.lights){if(!walk)l.shadow.normalBias=.12;l.shadow.radius=walk?2.5:1.5;if(shadowDebug)l.shadow.intensity=0;}
 const materials=new WeakSet(),direction=new THREE.Vector3(),sunColor=new THREE.Color(),haze=new THREE.Color(),night=new THREE.Color(0x101b31),dayHaze=new THREE.Color(0x92aec8),warmHaze=new THREE.Color(0xd5b69d),warmSun=new THREE.Color(0xffb46e),whiteSun=new THREE.Color(0xfff2dc);
 // LWIR view (T key). Surfaces write their apparent temperature (degC/100) instead of lit colour.
 const thermal={thermalOn:{value:0},thermalAir:{value:.12},thermalBase:{value:new Float32Array(THERMAL_CLASS_COUNT)},thermalNight:{value:new Float32Array(THERMAL_CLASS_COUNT)},thermalInterior:{value:THERMAL_INTERIOR_C/100},thermalSolar:{value:new Float32Array(THERMAL_CLASS_COUNT)},thermalHeat:{value:0},thermalSun:{value:direction},thermalDirect:{value:0},thermalSunI:{value:1},thermalSkyHorizon:{value:0},thermalSkyZenith:{value:-.45},thermalSkyCloud:{value:.05},thermalSunHot:{value:3}};
 // fireLights: the explosion lights (xyz, intensity in candela) for custom shaders that do not take scene lights.
 const shared={direction:{value:direction},day:{value:1},direct:{value:1},sunColor:{value:sunColor},haze:{value:haze},fireLights:{value:[new THREE.Vector4(),new THREE.Vector4()]},...thermal};
 let lastShadow=-Infinity,thermalActive=false,lastClimate=-Infinity,climate=null,coverageSamples=0;
 // Materials may tag themselves with userData.thermalClass (see THERMAL_CLASS); untagged ones are classified by colour.
 function thermalPatch(shader,m){
  if(!shader.fragmentShader.includes('#include <opaque_fragment>'))return;
  const terrain=shader.fragmentShader.includes('float roadCore=surfaceWeights.g;')&&shader.fragmentShader.includes('float rock=');
  // Optional model frame (setThermalFrame): vehicle, building or tree profile with its bounding box.
  const f=m.userData?.thermalFrame,framed=shader.vertexShader.includes('#include <begin_vertex>');
  Object.assign(shader.uniforms,{thermalClass:{value:m.userData?.thermalClass??-1},thermalProfile:{value:f?.profile??0},
   thermalBoxMin:{value:new THREE.Vector3(...(f?.min??[0,0,0]))},thermalBoxMax:{value:new THREE.Vector3(...(f?.max??[1,1,1]))},
   thermalFront:{value:new THREE.Vector3(...(f?.front??[0,0,1]))},thermalKind:{value:f?.kind??0},thermalMetalEps:{value:f?.metalEps??m.userData?.thermalMetalEps??.35}});
  if(framed)shader.vertexShader=THERMAL_VERTEX_PARS+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n'+THERMAL_VERTEX_MAIN);
  shader.fragmentShader=THERMAL_PARS_CLASSES+THERMAL_PARS_SKY+thermalMaterialPars(framed)+shader.fragmentShader.replace('#include <opaque_fragment>','#include <opaque_fragment>\n'+thermalSurfaceGLSL(terrain));
 }
 function register(){scene.traverse(o=>{if(o.isLine||o.isPoints){o.visible=!thermalActive;return;}if(!o.isMesh)return;for(const m of (Array.isArray(o.material)?o.material:[o.material])){if(!m||materials.has(m))continue;materials.add(m);
 // Fractional coverage for thin cutout foliage and fences in the multisampled walk target.
 if(walk&&coverageSamples>0&&m.alphaTest>0&&!m.transparent)m.alphaToCoverage=true;
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
 const airUniforms={airWalk:walk?shared.day:{value:0},airSunDirection:shared.direction,airSunColor:shared.sunColor,airSunDirect:shared.direct,airThermal:thermal.thermalOn,...thermal};
 if(m.isShaderMaterial&&m.fog)Object.assign(m.uniforms,airUniforms);
 if(m.isMeshStandardMaterial||m.isMeshLambertMaterial||m.isMeshPhongMaterial){csm.setupMaterial(m);const setup=m.onBeforeCompile;m.onBeforeCompile=function(shader,r){setup.call(this,shader,r);previous.call(this,shader,r);Object.assign(shader.uniforms,airUniforms);thermalPatch(shader,m);};m.customProgramCacheKey=()=>key+'|visual-csm-air-v2|thermal-v2';m.addEventListener('dispose',()=>csm.shaders.delete(m));}
 else if(m.fog){m.onBeforeCompile=function(shader,r){previous.call(this,shader,r);Object.assign(shader.uniforms,airUniforms);};m.customProgramCacheKey=()=>key+'|visual-air-v2';}
 m.needsUpdate=true;}});}

 function update(epochMs,seconds){const s=solarState(epochMs);direction.set(...s.direction);shared.day.value=s.day;shared.direct.value=s.direct;sunColor.copy(whiteSun).lerp(warmSun,s.warm*.9);haze.copy(night).lerp(dayHaze,s.day).lerp(warmHaze,s.twilight*.40);scene.fog.color.copy(haze);scene.background.copy(haze);hemi.intensity=s.ambient+(walk?.052*s.day:0);
 hemi.color.set(walk?0xb8cfe8:0xaac6ed);hemi.groundColor.set(walk?0x8c805f:0x76634b);scene.environmentIntensity=.45*s.day;renderer.toneMappingExposure=.95;
 if(thermalActive){
  // LWIR: surfaces emit their temperature; the lit result is only used to find sun and shadow.
  // Fog and background become the air temperature (the fog chunk drops sun scattering itself).
  if(seconds-lastClimate>=.5||!climate){lastClimate=seconds;climate=thermalClimate(epochMs);
   thermal.thermalAir.value=climate.airC/100;thermal.thermalBase.value.set(climate.base);thermal.thermalNight.value.set(climate.night);thermal.thermalSolar.value.set(climate.solar);thermal.thermalHeat.value=climate.heat;
   thermal.thermalSkyHorizon.value=climate.skyHorizonC/100;thermal.thermalSkyZenith.value=climate.skyZenithC/100;thermal.thermalSkyCloud.value=climate.skyCloudC/100;thermal.thermalSunHot.value=3*climate.sunVisible;}
  thermal.thermalDirect.value=s.direct;thermal.thermalSunI.value=s.sunIntensity*(sunColor.r+sunColor.g+sunColor.b)/3;
  const e=thermal.thermalAir.value;scene.fog.color.setRGB(e,e,e);scene.background.setRGB(e,e,e);
 }
 // Keep the shadow cameras above the horizon during twilight, and keep shadow
 // lights allocated at night so the shader light count does not change.
 for(const l of csm.lights){l.color.copy(sunColor);l.intensity=s.sunIntensity;}
 if(lastShadow===-Infinity||(s.direct>0&&seconds-lastShadow>=(walk?0:.20))){ // walk: the 30 m cascade follows the eye every frame
 camera.updateMatrixWorld(true);csm.lightDirection.copy(direction);csm.lightDirection.y=Math.max(.035,csm.lightDirection.y);csm.lightDirection.normalize().negate();csm.update();renderer.shadowMap.needsUpdate=true;lastShadow=seconds;}
 return s;}
 function setThermal(on){if(on===thermalActive)return;thermalActive=on;thermal.thermalOn.value=on?1:0;climate=null;if(!on)lastShadow=-Infinity;}
 return {shared,update,register,setThermal,setCoverageSamples(n){coverageSamples=walk?n:0;},get thermalClimate(){return climate;},resize:()=>{updateFrustums();lastShadow=-Infinity;},invalidateShadows:()=>{lastShadow=-Infinity;},shadowMaps:()=>csm.lights.filter(l=>l.shadow.map).length};
}

// Linear HDR scene output, with contact occlusion from the actual scene depth.
// One full-resolution scene pass (no separate geometry/normal pre-pass).
// The final pass applies tone mapping and display conversion exactly once.
// Two-scale ambient occlusion at half resolution (depth only, normals from depth): a short range for
// contact (objects meeting the ground, fence feet, wall bases, grass roots) and a medium range (eaves,
// corners, under trees). 16 samples, per-pixel rotation; blurred edge-aware when composited.
export const AO_FRAGMENT = `
 uniform sampler2D sceneDepth;
 uniform vec2 resolution;
 uniform mat4 inverseProjection;
 uniform mat4 projection;
 varying vec2 screenUV;
 vec3 viewPosition(vec2 uv,float d){
   #ifdef WALK_DEPTH_PIXELS
   vec2 depthSize=vec2(textureSize(sceneDepth,0));
   uv=(clamp(floor(uv*depthSize),vec2(0.),depthSize-1.)+.5)/depthSize;
   #endif
   vec4 v=inverseProjection*vec4(uv*2.0-1.0,d*2.0-1.0,1.0);return v.xyz/v.w;}
 void main(){
   float depth=texture2D(sceneDepth,screenUV).r;
   if(depth>=.999999){gl_FragColor=vec4(1.0);return;}
   vec3 P=viewPosition(screenUV,depth);float range=length(P);
   if(range>650.0){gl_FragColor=vec4(1.0);return;}
   vec2 texel=1.0/resolution;
   // Normal from the smaller of the two one-sided depth differences (stable at silhouettes).
   vec3 pr=viewPosition(screenUV+vec2(texel.x,0.),texture2D(sceneDepth,screenUV+vec2(texel.x,0.)).r)-P,pl=P-viewPosition(screenUV-vec2(texel.x,0.),texture2D(sceneDepth,screenUV-vec2(texel.x,0.)).r);
   vec3 pu=viewPosition(screenUV+vec2(0.,texel.y),texture2D(sceneDepth,screenUV+vec2(0.,texel.y)).r)-P,pd=P-viewPosition(screenUV-vec2(0.,texel.y),texture2D(sceneDepth,screenUV-vec2(0.,texel.y)).r);
   vec3 N=normalize(cross(length(pr)<length(pl)?pr:pl,length(pu)<length(pd)?pu:pd));if(dot(N,-P)<0.0)N=-N;
   float z=max(.5,-P.z),scale=resolution.y*projection[1][1]*.5/z;
   float noise=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
   float occ=0.0,weight=0.0;
   for(int i=0;i<16;i++){
     float fi=float(i);bool nearSet=i<8;
     float radius=nearSet?.7:3.2;
     float ring=sqrt((mod(fi,8.0)+.5)/8.0);
     float angle=(fi*2.39996323)+noise*6.2831853;
     float px=clamp(radius*ring*scale,1.5,90.0);
     vec2 q=screenUV+vec2(cos(angle),sin(angle))*px*texel;
     if(q.x<=0.0||q.y<=0.0||q.x>=1.0||q.y>=1.0)continue;
     float d=texture2D(sceneDepth,q).r;if(d>=.999999){weight+=1.0;continue;}
     vec3 delta=viewPosition(q,d)-P;float dist=length(delta);
     float h=max(0.0,dot(N,delta)/max(dist,1e-4)-.06);
     float fall=1.0-smoothstep(radius*.6,radius*1.5,dist);
     occ+=h*fall*(nearSet?1.25:1.0);weight+=1.0;
   }
   float ao=1.0-clamp(occ/max(weight,1.0)*1.9,0.0,.82);
   ao=mix(1.0,ao,1.0-smoothstep(380.0,650.0,range));
   gl_FragColor=vec4(ao,ao,ao,1.0);
 }`;
export const CONTACT_FRAGMENT = `
 uniform sampler2D sceneColor;
 uniform sampler2D sceneDepth;
 uniform sampler2D aoTexture;uniform float contactEnabled;
 uniform vec2 resolution;
 uniform mat4 inverseProjection;
 uniform float occlusionEnabled;
 uniform float bounceEnabled;
 uniform float gradeEnabled;
 uniform float gradeExposure;
 uniform float gradeContrast;
 uniform float gradeSaturation;
 uniform float gradeWarmth;
 uniform float gradeVignette;
 uniform float gradeGrain;
 uniform float gradeSharpness;
 uniform float gradeSoftness;
 uniform float gradeColorShift;
 uniform float gradeTime;
 varying vec2 screenUV;
 vec3 viewPosition(vec2 uv, float d) {
   #ifdef WALK_DEPTH_PIXELS
   vec2 depthSize=vec2(textureSize(sceneDepth,0));
   uv=(clamp(floor(uv*depthSize),vec2(0.),depthSize-1.)+.5)/depthSize;
   #endif
   vec4 v=inverseProjection*vec4(uv*2.0-1.0,d*2.0-1.0,1.0);
   return v.xyz/v.w;
 }
 void main(){
   vec3 color=texture2D(sceneColor,screenUV).rgb;
   float depth=texture2D(sceneDepth,screenUV).r;
   vec3 P=viewPosition(screenUV,min(depth,.9999999));
   // The depth derivatives define the visible surface normal. Reject sky,
   // distant terrain and discontinuities (e.g. an isolated tree silhouette).
   vec3 dx=dFdx(P),dy=dFdy(P);
   vec3 crossN=cross(dx,dy);
   float nLen=length(crossN);
   float z=max(1.0,-P.z);
   float range=length(P);
   if((occlusionEnabled>0.5 || bounceEnabled>0.5) && depth<.999999 && range<1100.0 && nLen>1e-7){
     vec3 N=crossN/nLen;
     if(dot(N,-P)<0.0)N=-N;
     float radius=mix(2.8,10.0,smoothstep(35.0,380.0,range));
     float px=clamp(radius*resolution.y/(2.0*z*inverseProjection[1][1]),2.0,34.0);
     float occ=0.0;vec3 bounce=vec3(0.0);float bounceWeight=0.0;
     float discontinuity=1.0-smoothstep(radius*.45,radius*1.6,max(length(dx),length(dy)));
     for(int i=0;i<12;i++){
       float fi=float(i);
       float angle=fi*2.39996323;
       float ring=sqrt((fi+.5)/12.0);
       vec2 q=screenUV+vec2(cos(angle),sin(angle))*px*ring/resolution;
       if(q.x<=0.0||q.y<=0.0||q.x>=1.0||q.y>=1.0)continue;
       float d=texture2D(sceneDepth,q).r;
       if(d>=.999999)continue;
       vec3 delta=viewPosition(q,d)-P;
       float dist=length(delta);
       if(dist<.025||dist>radius*1.6)continue;
       float horizon=max(0.0,dot(N,delta)/dist-.10);
       float falloff=1.0-smoothstep(radius*.18,radius*1.6,dist);
       occ+=horizon*falloff;
       // Screen-space diffuse radiance transfer: only nearby visible surfaces
       // above the receiver tangent plane contribute. This is a bounded
       // approximation, not off-screen or multi-bounce global illumination.
       if(bounceEnabled>.5&&horizon>.015){float weight=horizon*falloff;vec3 incoming=texture2D(sceneColor,q).rgb;bounce+=min(incoming,vec3(2.0))*weight;bounceWeight+=weight;}
     }
     float fade=1.0-smoothstep(420.0,1100.0,range);
     if(bounceEnabled>.5){vec3 incident=bounce/max(.10,bounceWeight);vec3 receiver=clamp(color*2.0,vec3(.03),vec3(.85));color+=incident*receiver*min(.22,bounceWeight/12.0*.65)*fade*discontinuity;}
   }
   if(occlusionEnabled>.5&&depth<.999999){
     // Edge-aware 3x3 blur of the half-resolution AO (weights fall off with view-depth difference).
     vec2 st=2.0/resolution;float zc=length(P),sum=0.0,sumC=0.0,wsum=0.0;
     for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 o=vec2(float(i),float(j))*st;float dz=abs(length(viewPosition(screenUV+o,texture2D(sceneDepth,screenUV+o).r))-zc);
       float w=exp(-dz*dz/(.0016*zc*zc+.01))*(i==0&&j==0?2.0:1.0);vec4 a=texture2D(aoTexture,screenUV+o);sum+=a.r*w;sumC+=a.g*w;wsum+=w;}
     color*=sum/max(wsum,1e-4);
     // First person: contact shadows toward the sun (green channel), on top of the occlusion.
     if(contactEnabled>.5)color*=sumC/max(wsum,1e-4);
   }
   if(gradeEnabled>.5){
     if(gradeSharpness>0.001 || gradeSoftness>0.001){
       vec2 px=1.0/resolution;
       vec3 center=texture2D(sceneColor,screenUV).rgb;
       vec3 neighbors=(texture2D(sceneColor,screenUV+vec2(px.x,0.0)).rgb+texture2D(sceneColor,screenUV-vec2(px.x,0.0)).rgb+texture2D(sceneColor,screenUV+vec2(0.0,px.y)).rgb+texture2D(sceneColor,screenUV-vec2(0.0,px.y)).rgb)*.25;
       color+=clamp(center-neighbors,vec3(-.10),vec3(.10))*gradeSharpness;
       color=mix(color,color+neighbors-center,gradeSoftness);
     }
     if(gradeColorShift>.001){
       vec2 offset=(screenUV-.5)*gradeColorShift*3.0/resolution;
       vec3 base=texture2D(sceneColor,screenUV).rgb;
       color.r+=texture2D(sceneColor,clamp(screenUV+offset,0.0,1.0)).r-base.r;
       color.b+=texture2D(sceneColor,clamp(screenUV-offset,0.0,1.0)).b-base.b;
     }
     color*=exp2(gradeExposure)*vec3(1.0+gradeWarmth*.10,1.0,1.0-gradeWarmth*.10);
   }
   gl_FragColor=vec4(max(color,vec3(0.0)),1.0);
   #include <tonemapping_fragment>
   if(gradeEnabled>.5){
     vec3 rgb=clamp(gl_FragColor.rgb,0.0,1.0);
     float luma=dot(rgb,vec3(.2126,.7152,.0722));
     rgb=mix(vec3(luma),rgb,gradeSaturation);
     rgb=(rgb-.18)*gradeContrast+.18;
     vec2 xy=screenUV*2.0-1.0;
     rgb*=1.0-gradeVignette*smoothstep(.38,1.7,dot(xy,xy));
     if(gradeGrain>.001){float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+gradeTime)*43758.5453)-.5;rgb+=grain*gradeGrain*.025;}
     gl_FragColor.rgb=clamp(rgb,0.0,1.0);
   }
   #include <colorspace_fragment>
 }`;
export function makeSceneOutput(renderer,timed=(name,fn)=>fn(),{flightCoverage=false}={}){
 const opts=new URLSearchParams(location.search);
 const fallback={mode:'DIRECT',gradeSupported:false,thermalSupported:false,setGrade(){},setThermal(){return false;},setThermalAir(){},thermalInfo:()=>null,cycleThermalPalette:()=>null,render:(scene,camera)=>timed('scenePass',()=>renderer.render(scene,camera))};
 if(opts.get('hdr')==='0'||!renderer.extensions.has('EXT_color_buffer_float'))return fallback;
 const size=new THREE.Vector2();renderer.getDrawingBufferSize(size);
 const gl=renderer.getContext(),prior=renderer.getRenderTarget();
 // The visible scene stays at the drawing-buffer resolution. Only sample edge
 // coverage more than once, and only when both HDR colour and depth can resolve.
 let coverage=[];
 if(flightCoverage){
  try{
   const samples=format=>Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,format,gl.SAMPLES)||[]);
   const color=samples(gl.RGBA16F),depth=samples(gl.DEPTH_COMPONENT24);
   coverage=[2,4].filter(n=>n<=renderer.capabilities.maxSamples&&color.includes(n)&&depth.includes(n));
  }catch{} // The non-multisampled HDR path still works without the query.
 }
 let target=null,lastError;
 for(const samples of [...coverage,0]){
  const candidate=new THREE.WebGLRenderTarget(Math.max(1,size.x),Math.max(1,size.y),{
   type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,
   magFilter:THREE.LinearFilter,depthBuffer:true,stencilBuffer:false,samples,resolveDepthBuffer:true});
  candidate.texture.colorSpace=THREE.LinearSRGBColorSpace;
  candidate.depthTexture=new THREE.DepthTexture(candidate.width,candidate.height,THREE.UnsignedIntType);
  candidate.depthTexture.minFilter=candidate.depthTexture.magFilter=THREE.NearestFilter;
  try{
   renderer.setRenderTarget(candidate);
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('HDR framebuffer incomplete');
   target=candidate;
  }catch(e){lastError=e;}
  finally{renderer.setRenderTarget(prior);}
  if(target)break;
  candidate.dispose();
 }
 if(!target){console.warn('Linear HDR unavailable; using direct rendering',lastError);return fallback;}
 const passScene=new THREE.Scene(),passCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
 // Ambient occlusion: ?ao=0 or a saved preference turns it off (sceneOutput.setOcclusion persists it).
 let aoPref=null;try{aoPref=localStorage.getItem('skyarcade.ao');}catch{}
 const aoOn=opts.get('ao')==='0'?0:opts.get('ao')==='1'?1:aoPref==='0'?0:1;
 const aoTarget=new THREE.WebGLRenderTarget(Math.max(1,size.x>>1),Math.max(1,size.y>>1),{type:THREE.UnsignedByteType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:false});
 const aoUniforms={sceneDepth:{value:target.depthTexture},resolution:{value:new THREE.Vector2(Math.max(1,size.x>>1),Math.max(1,size.y>>1))},inverseProjection:{value:new THREE.Matrix4()},projection:{value:new THREE.Matrix4()}};
 const aoScene=new THREE.Scene(),aoQuad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({uniforms:aoUniforms,depthTest:false,depthWrite:false,vertexShader:'varying vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:AO_FRAGMENT}));aoQuad.frustumCulled=false;aoScene.add(aoQuad);
 const uniforms={sceneColor:{value:target.texture},sceneDepth:{value:target.depthTexture},aoTexture:{value:aoTarget.texture},contactEnabled:{value:0},resolution:{value:size.clone()},inverseProjection:{value:new THREE.Matrix4()},occlusionEnabled:{value:aoOn},bounceEnabled:{value:opts.get('gi')==='0'?0:1}};
 Object.assign(uniforms,{gradeEnabled:{value:0},gradeExposure:{value:0},gradeContrast:{value:1},gradeSaturation:{value:1},gradeWarmth:{value:0},gradeVignette:{value:0},gradeGrain:{value:0},gradeSharpness:{value:0},gradeSoftness:{value:0},gradeColorShift:{value:0},gradeTime:{value:0}});
 const material=new THREE.ShaderMaterial({uniforms,depthTest:false,depthWrite:false,toneMapped:true,
  vertexShader:'varying vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:CONTACT_FRAGMENT});
 const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);quad.frustumCulled=false;passScene.add(quad);
 const stats={triangles:0,calls:0};
 let thermalOut=null,thermalOn=false;
 return {thermalSupported:true,setThermal(on,air=15){
   if(!on){thermalOn=false;return true;}
   try{thermalOut??=makeThermalOutput(renderer,timed);}catch(e){console.warn('Thermal output unavailable',e);thermalOut=null;return false;}
   thermalOut.reset(air);thermalOn=true;return true;
  },setThermalAir(air){thermalOut?.setAir(air);},thermalInfo:()=>thermalOut&&thermalOn?thermalOut.info():null,cycleThermalPalette:()=>thermalOut?.cycle()??null,get occlusion(){return !!uniforms.occlusionEnabled.value;},setOcclusion(on){uniforms.occlusionEnabled.value=on?1:0;try{localStorage.setItem('skyarcade.ao',on?'1':'0');}catch{}},mode:'HDR'+(target.samples?' + MSAA '+target.samples+'x':'')+(uniforms.occlusionEnabled.value?' + AO':'')+(uniforms.bounceEnabled.value?' + SS BOUNCE':''),stats,gradeSupported:true,setGrade(s,now){
   uniforms.gradeEnabled.value=s.enabled?1:0;
   uniforms.gradeExposure.value=s.exposure;uniforms.gradeContrast.value=s.contrast;
   uniforms.gradeSaturation.value=s.saturation;uniforms.gradeWarmth.value=s.warmth;
   uniforms.gradeVignette.value=s.vignette;uniforms.gradeGrain.value=s.grain;
   uniforms.gradeSharpness.value=s.sharpness;uniforms.gradeSoftness.value=s.softness;uniforms.gradeColorShift.value=s.colorShift;uniforms.gradeTime.value=(now%60000)*.01;
 },render(scene,camera,now=performance.now()){
   if(thermalOn&&thermalOut){thermalOut.render(scene,camera,now,stats);return;}
   renderer.getDrawingBufferSize(size);if(target.width!==size.x||target.height!==size.y)target.setSize(size.x,size.y);uniforms.resolution.value.copy(size);
   uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
   renderer.setRenderTarget(target);try{timed('scenePass',()=>renderer.render(scene,camera));Object.assign(stats,renderer.info.render);}finally{renderer.setRenderTarget(null);}
   if(uniforms.occlusionEnabled.value){const w=Math.max(1,size.x>>1),h=Math.max(1,size.y>>1);if(aoTarget.width!==w||aoTarget.height!==h)aoTarget.setSize(w,h);aoUniforms.resolution.value.set(w,h);
    aoUniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);aoUniforms.projection.value.copy(camera.projectionMatrix);
    renderer.setRenderTarget(aoTarget);try{timed('aoPass',()=>renderer.render(aoScene,passCamera));}finally{renderer.setRenderTarget(null);}}
   timed('hdrPass',()=>renderer.render(passScene,passCamera));
 }};
}
