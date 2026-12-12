// Long-wave infrared (8-14 um) view for the fictional landscape.
// A thermal camera sees emitted radiance, not reflected light. Every surface class therefore gets an
// apparent temperature that follows the shared world clock with a class-specific thermal lag; the camera
// chain (sensor resolution, AGC, noise, detail boost, palette) is applied afterwards in the final pass.
// Temperatures travel through the scene render target as degC/100.
import { solarState } from './world-light.mjs';

export const THERMAL_CLASS = Object.freeze({SOIL:0,GRASS:1,CANOPY:2,ASPHALT:3,CONCRETE:4,ROOF:5,WALL:6,WATER:7,ROCK:8,AIRCRAFT:9,ELECTRONICS:10,VEHICLE:11});
export const THERMAL_CLASS_COUNT = 12; // GLSL uniform array length (>= number of classes)
export const THERMAL_PALETTES = Object.freeze(['whitehot','blackhot','ironbow','rainbow']);
export const THERMAL_PALETTE_LABELS = Object.freeze({whitehot:'WHITE HOT',blackhot:'BLACK HOT',ironbow:'IRONBOW',rainbow:'RAINBOW'});
// Sensor and camera chain. 640x360 is the 16:9 crop of a 640x512 uncooled microbolometer.
// noiseK: temporal noise scale (K); detail: unsharp gain; minSpanK: narrowest AGC window.
export const THERMAL_SENSOR = Object.freeze({width:640,height:360,supersample:1.5,noiseK:.25,detail:.6,vignette:.18,minSpanK:6,statsGrid:[32,18]});

// g: solar excess (degC at full sun, scaled by absorptance), r: clear-night radiative cooling (degC),
// tau: thermal time constant (hours), bias: constant offset (degC).
// Plausible magnitudes for a temperate summer, not measurements. Tune freely.
export const CLASS_PARAMS = Object.freeze([
 {g:10,r:3.0,tau:2.2,bias:0},   // SOIL
 {g:4,r:4.5,tau:.7,bias:0},     // GRASS: transpiration by day, coldest surface on a clear night
 {g:3,r:2.0,tau:1.0,bias:0},    // CANOPY
 {g:24,r:.5,tau:3.5,bias:0},    // ASPHALT: stores heat, stays warm after dark
 {g:15,r:1.0,tau:3.0,bias:0},   // CONCRETE
 {g:16,r:5.0,tau:.9,bias:0},    // ROOF: thin and sees the cold sky
 {g:9,r:.5,tau:3.5,bias:.6},    // WALL: some interior heat
 {g:2,r:0,tau:20,bias:0},       // WATER: large heat capacity, nearly constant
 {g:12,r:1.5,tau:3.0,bias:0},   // ROCK
 {g:3,r:0,tau:.4,bias:3},       // AIRCRAFT skin
 {g:2,r:0,tau:.3,bias:22},      // ELECTRONICS: motor, battery, ESC
 {g:6,r:0,tau:.5,bias:14}       // VEHICLE: running engine, tyres and exhaust averaged over the body
]);
const AIR = {base:6,swing:26,tau:3.2};
const STEP_H = .5, WINDOW_H = 48, SAMPLES = Math.round(WINDOW_H/STEP_H)+1, HOUR_MS = 3600000;
const smooth=(a,b,v)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};

// Insolation (I) and darkness (D) over the past 48 h, shared by every class.
function history(epochMs){
 const I=new Float64Array(SAMPLES),D=new Float64Array(SAMPLES);
 for(let k=0;k<SAMPLES;k++){const s=solarState(epochMs-k*STEP_H*HOUR_MS);I[k]=Math.max(0,Math.sin(s.elevation*Math.PI/180));D[k]=1-smooth(-4,12,s.elevation);}
 return {I,D};
}
// First-order thermal lag = exponentially weighted history.
function lag(series,tauH){let sum=0,wsum=0;for(let k=0;k<series.length;k++){const w=Math.exp(-k*STEP_H/tauH);sum+=series[k]*w;wsum+=w;}return sum/wsum;}

// Thermal state of the world at one instant. Temperatures in degC, shader values in degC/100.
export function thermalClimate(epochMs){
 const h=history(epochMs),s=solarState(epochMs);
 const air=AIR.base+AIR.swing*lag(h.I,AIR.tau);
 const base=new Float32Array(THERMAL_CLASS_COUNT),solar=new Float32Array(THERMAL_CLASS_COUNT),temps=[];
 CLASS_PARAMS.forEach((p,i)=>{
  const Li=lag(h.I,p.tau),Ld=lag(h.D,p.tau);
  const b=AIR.base+AIR.swing*Li-p.r*Ld+p.bias;   // without the albedo-dependent solar term
  base[i]=b/100;solar[i]=p.g*Li/100;temps.push(b+p.g*Li*.8);
 });
 return {
  hour:s.hour,airC:air,
  heat:lag(h.I,1.2),                              // 0-1, recent sunshine (drives daytime contrast)
  base,solar,temps,                               // temps: typical apparent temperature per class
  skyHorizonC:air-11,skyZenithC:-44+.4*(air-14),skyCloudC:air-15,
  sunVisible:smooth(-.02,.03,s.direction[1])
 };
}

// ---- GLSL snippets --------------------------------------------------------------------------
export const THERMAL_PARS_CLASSES = `
 uniform float thermalOn;
 uniform float thermalAir;
 uniform float thermalBase[${THERMAL_CLASS_COUNT}];
 uniform float thermalSolar[${THERMAL_CLASS_COUNT}];
 uniform float thermalHeat;
 uniform vec3 thermalSun;
 float thermalHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float thermalNoise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(thermalHash(i),thermalHash(i+vec2(1.0,0.0)),f.x),mix(thermalHash(i+vec2(0.0,1.0)),thermalHash(i+vec2(1.0,1.0)),f.x),f.y);}
 float thermalClassE(int c,float absorb){return thermalBase[c]+thermalSolar[c]*absorb;}
 // Darker surfaces absorb more sunlight.
 float thermalAbsorb(vec3 albedo){float l=dot(albedo,vec3(.2126,.7152,.0722));return clamp((1.0-l*1.25)/.74,.45,1.6);}
 // Large, world-fixed patches (soil moisture, crop type, shading history). Never camera dependent.
 float thermalVariation(vec3 wp,float amount){
  float a=thermalNoise2(wp.xz*.0042)-.5,b=thermalNoise2(wp.xz*.021+7.3)-.5,c=thermalNoise2(wp.xz*.11+3.1)-.5;
  return (a*2.2+b*1.3+c*.55)*.01*amount*(.6+.8*thermalHeat);
 }
 float thermalVarAmount(int c){return c==7?.12:(c==3||c==4)?.5:(c==5||c==6)?.6:(c>=9)?0.0:1.0;}
`;
export const THERMAL_PARS_SKY = `
 uniform float thermalSkyHorizon;
 uniform float thermalSkyZenith;
 float thermalSkyE(vec3 ray){float up=clamp(ray.y,0.0,1.0);return mix(thermalSkyHorizon,thermalSkyZenith,smoothstep(.0,.62,sqrt(up)));}
`;
// Replaces the lit colour of a MeshStandard/Lambert/Phong fragment with its apparent temperature.
// terrain=true reads the surface-mask variables of the streamed land shader.
export function thermalSurfaceGLSL(terrain){
 const klass=terrain?`
  float thGreen=smoothstep(.004,.05,diffuseColor.g-max(diffuseColor.r,diffuseColor.b));
  float eGround=mix(thermalClassE(0,thAbs),thermalClassE(1,thAbs),thGreen);
  eGround=mix(eGround,thermalClassE(2,thAbs),surfaceWeights.a*.6);
  eGround=mix(eGround,thermalClassE(8,thAbs),rock*.8);
  float eRoad=mix(mix(thermalClassE(3,thAbs),thermalClassE(4,thAbs),clamp(type,0.0,1.0)),thermalClassE(0,thAbs),clamp(type-1.0,0.0,1.0));
  thE=mix(eGround,eRoad,roadCore*.95);
  thAmount=mix(1.0,.5,roadCore);`:`
  if(thermalClass<-.5){
   float thL=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
   float thSat=max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b)-min(min(diffuseColor.r,diffuseColor.g),diffuseColor.b);
   float thGreen=clamp((diffuseColor.g-max(diffuseColor.r,diffuseColor.b))*10.0,0.0,1.0);
   float thMineral=(1.0-smoothstep(.05,.14,thSat))*step(.3,thL);
   thE=mix(mix(thermalClassE(0,thAbs),thermalClassE(4,thAbs),thMineral),thermalClassE(1,thAbs),thGreen);
  }else{
   int thC=int(thermalClass+.5);thE=thermalClassE(thC,thAbs);thAmount=thermalVarAmount(thC);
  }`;
 return `
 if(thermalOn>.5){
  vec3 thWorld=cameraPosition+transpose(mat3(viewMatrix))*(-vViewPosition);
  vec3 thN=inverseTransformDirection(normal,viewMatrix);
  float thAbs=thermalAbsorb(diffuseColor.rgb);
  float thE=0.0;float thAmount=1.0;
  ${klass}
  thE+=thermalVariation(thWorld,thAmount);
  // Sun-facing slopes and walls run warmer after a sunny day, lee sides cooler.
  thE+=thermalHeat*.045*(max(dot(thN,thermalSun),0.0)-.45)*thAbs*step(.01,thAmount);
  gl_FragColor=vec4(vec3(thE),diffuseColor.a);
 }`;
}
// Alpha-tested billboard canopy (needs thAlbedo saved before lighting).
export const THERMAL_TREE_GLSL = `
 if(thermalOn>.5){
  float thE=thermalClassE(2,thermalAbsorb(thAlbedo))+(.45-treeUv.y)*.008+(treeTint-1.0)*.25;
  gl_FragColor=vec4(vec3(thE),1.0);
 }`;
// Sky dome: cold sky, warmer horizon, clouds from the shared coverage field, hot sun disc.
export const THERMAL_SKY_PARS_EXTRA = `uniform float thermalSkyCloud;uniform float thermalSunHot;`;
export const THERMAL_SKY_GLSL = `
 if(thermalOn>.5){
  vec3 thRay=normalize(vWorldPosition-cameraPosition);
  float thE=thermalSkyE(thRay);
  #ifdef THERMAL_CLOUDS
  if(thRay.y>.01){float thT=(2300.0-cameraPosition.y)/thRay.y;if(thT>0.0){vec2 thHit=cameraPosition.xz+thRay.xz*thT;float thCover=cloudOpacity(skyCloudFbm(cloudCoord(thHit,volumeTime)))*smoothstep(.01,.12,thRay.y);thE=mix(thE,thermalSkyCloud,thCover*.92);}}
  #endif
  float thMu=dot(thRay,normalize(vSunDirection));
  thE+=thermalSunHot*smoothstep(.9998,.99995,thMu);
  gl_FragColor=vec4(vec3(thE),1.0);
 }`;
// Water: emissive surface plus reflected cold sky, strongest at grazing angles.
export const THERMAL_WATER_GLSL = `
 if(thermalOn>.5){
  vec3 thRef=reflect(-eyeDirection,surfaceNormal);thRef.y=abs(thRef.y);
  outgoingLight=vec3(mix(thermalClassE(7,.7),thermalSkyE(thRef),clamp(.08+reflectance*.9,0.0,1.0)));
 }`;

// ---- Final pass: sensor chain ---------------------------------------------------------------
export const THERMAL_VERTEX='varying vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,0.0,1.0);}';
export const THERMAL_FRAGMENT = `
 uniform sampler2D sceneColor;
 uniform vec2 sensor;
 uniform float thermalLo;
 uniform float thermalHi;
 uniform float thermalPalette;
 uniform float thermalTime;
 uniform float thermalNoise;
 uniform float thermalDetail;
 uniform float thermalVignette;
 varying vec2 screenUV;
 float thSample(vec2 uv){return texture2D(sceneColor,uv).g;}
 float thHash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
 vec3 thRamp(float v,vec3 a,vec3 b,vec3 c,vec3 d,vec3 e,vec3 f){
  v=clamp(v,0.0,1.0)*5.0;
  if(v<1.0)return mix(a,b,v);if(v<2.0)return mix(b,c,v-1.0);if(v<3.0)return mix(c,d,v-2.0);if(v<4.0)return mix(d,e,v-3.0);return mix(e,f,v-4.0);
 }
 vec3 thPalette(float v,float id){
  if(id<.5)return vec3(v);
  if(id<1.5)return vec3(1.0-v);
  if(id<2.5)return thRamp(v,vec3(0.0),vec3(.10,.0,.36),vec3(.62,.05,.40),vec3(.95,.34,.08),vec3(1.0,.80,.15),vec3(1.0));
  return thRamp(v,vec3(.0,.0,.45),vec3(.0,.55,.95),vec3(.1,.85,.35),vec3(.95,.92,.1),vec3(.95,.35,.05),vec3(.85,.0,.0));
 }
 void main(){
  vec2 px=1.0/sensor;
  // Optics + detector MTF: slight blur at sensor pitch.
  float c=thSample(screenUV);
  float near=thSample(screenUV+vec2(px.x,0.0))+thSample(screenUV-vec2(px.x,0.0))+thSample(screenUV+vec2(0.0,px.y))+thSample(screenUV-vec2(0.0,px.y));
  float e=c*.36+near*.16;
  // Digital detail enhancement: unsharp mask with a clamped halo, as most handheld/drone cores do.
  float wide=thSample(screenUV+vec2(2.0*px.x,0.0))+thSample(screenUV-vec2(2.0*px.x,0.0))+thSample(screenUV+vec2(0.0,2.0*px.y))+thSample(screenUV-vec2(0.0,2.0*px.y));
  e+=thermalDetail*clamp(e-wide*.25,-.02,.02);
  // Detector noise at sensor pitch: temporal + slowly fixed column/row pattern.
  vec2 cell=floor(screenUV*sensor);
  float tn=thHash(cell+thermalTime*17.13)+thHash(cell*1.37+thermalTime*9.71)-1.0;
  float fpn=(thHash(vec2(cell.x,3.7))-.5)*.5+(thHash(vec2(1.9,cell.y))-.5)*.25;
  e+=(tn+fpn)*thermalNoise;
  float v=clamp((e-thermalLo)/max(thermalHi-thermalLo,.0001),0.0,1.0);
  v=floor(v*255.0+.5)/255.0;   // 8-bit video output after AGC
  vec2 xy=screenUV*2.0-1.0;
  vec3 rgb=thPalette(v,thermalPalette)*(1.0-thermalVignette*smoothstep(.3,1.6,dot(xy,xy)));
  gl_FragColor=vec4(rgb,1.0);
 }`;
// Coarse temperature grid for the AGC. Two 8-bit channels carry a 16-bit value so any WebGL2 device can read it back.
export const THERMAL_STATS_FRAGMENT = `
 uniform sampler2D sceneColor;
 uniform vec2 grid;
 varying vec2 screenUV;
 void main(){
  vec2 size=vec2(textureSize(sceneColor,0));
  vec2 cell=size/grid;vec2 origin=floor(gl_FragCoord.xy)*cell;float sum=0.0;
  for(int j=0;j<4;j++)for(int i=0;i<4;i++){vec2 p=origin+(vec2(float(i),float(j))+.5)*.25*cell;sum+=texelFetch(sceneColor,ivec2(p),0).g;}
  float e=clamp((sum/16.0+.6)/2.0,0.0,1.0);
  gl_FragColor=vec4(floor(e*255.0)/255.0,fract(e*255.0),0.0,1.0);
 }`;
export const encodeStat=e=>{const v=Math.max(0,Math.min(1,(e+.6)/2));return [Math.floor(v*255),Math.round((v*255-Math.floor(v*255))*255)];};
export const decodeStat=(hi,lo)=>((hi+lo/255)/255)*2-.6; // bytes -> degC/100

// ---- AGC --------------------------------------------------------------------------------------
export function percentile(sorted,p){const i=Math.min(sorted.length-1,Math.max(0,Math.round(p*(sorted.length-1))));return sorted[i];}
// samples in degC/100. Fast to take in a new extreme, slow to give range back, like a real AGC loop.
export function agcStep(state,samples,dt,minSpan=THERMAL_SENSOR.minSpanK/100){
 const sorted=Float64Array.from(samples).sort();
 const p1=percentile(sorted,.01),p99=percentile(sorted,.99);
 const span=Math.max(p99-p1,minSpan),mid=(p99+p1)/2;
 const tLo=Math.min(p1-.04*span,mid-span/2),tHi=Math.max(p99+.04*span,mid+span/2);
 const k=(target,current,widening)=>current+(target-current)*(1-Math.exp(-dt/(widening?.15:.9)));
 return {lo:k(tLo,state.lo,tLo<state.lo),hi:k(tHi,state.hi,tHi>state.hi)};
}
