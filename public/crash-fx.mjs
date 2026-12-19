// Crash explosions in the shared world (simulation: crash-sim.mjs, records: server crash-events.mjs).
// Smoke, dust and fire are drawn as one continuous participating medium, not as puffs: every frame the
// simulation's particles are splatted into a 64³ density volume (flattened into a 2D atlas, one draw), a
// second pass works out how much sunlight and sky light reaches each voxel and how much fire glows near
// it, and the volume is ray-marched with tiling 3D noise eroding its edges into billows and curls. Fire is
// emission from the medium's temperature, broken up by turbulent noise. Buildings, trees and the ground end
// the rays, so the smoke sits behind and around them correctly. Debris trails are continuous ribbons;
// flames at the wreck are small procedural billboards; sparks are streaks. In LWIR all of it writes
// temperature instead of colour.
// The blast itself (the first seconds: fireball, soot rolling in, the cap forming) is drawn as sorted
// billboards with an offline-rendered, six-way-lit smoke flipbook (fx-smoke6a/b.png, scripts/fx/smoke-flipbook.py)
// whose baked temperature gives the turbulent fire; each hot puff hands over smoothly to the ray-marched volume
// as it cools, so the rising plume and everything after it is the continuous medium.
import * as THREE from '/vendor/three.module.js';
import {addDust,createExplosion,advance,KIND,LIFETIME_S,opticalWeight,CAP_KINDS,nearestWall,tickBlend,replaceBuilding} from './crash-sim.mjs';
import {makeDepthCapture,smokeGridAxis} from './crash-render-depth.mjs';

const GRID=64,TILES=8,ATLAS=GRID*TILES,K_SLICES=64,MAX_SPLAT=2600,MAX_FLAMES=1200,MAX_SPARKS=900,MAX_DEBRIS=2600,MAX_TRAIL_PTS=9000;
const MAX_VOL_EXPLOSIONS=4,MAX_OCC=12,HF=32,VISIBLE_RANGE=9000,K_EXT=.34,MAX_PARTS=3000,MAX_LIGHTS=4;
// Blast puffs are billboards until this age (s), then fade into the volume over the window.
const HANDOVER=[2.4,6.5];
// LWIR: burning gas, in units of the shaders' temperature excess (degC/100). About 4 puts flame cores at
// several hundred C, well past the detector's high-gain ceiling (THERMAL_SENSOR.saturationC).
const LWIR_FIRE='4.0';
// Visible light: emission of the burning gas (HDR, before exposure) and how strongly the fireball lights the
// soot around and above it (the orange underside of the cloud at night).
const FIRE_GLSL='#define FIRE_GAIN 2.6\n#define FIRE_ON_SMOKE 210.0\n';
// Keep a thin skin of billowing detail on close plumes while the coarser
// volume takes over. Both passes use complementary weights, also in LWIR.
// How much of a parcel is drawn as billboards (the rest goes into the explosion's volume). An explosion that
// has no volume this frame draws all of its smoke as billboards.
function blastShare(p,near,vol=true){
 if(!CAP_KINDS.has(p.k))return 0;
 if(!vol)return 1;
 const volume=smoothstep(HANDOVER[0],HANDOVER[1],p.age);
 return 1-volume+volume*near*.22*(1-smoothstep(5,13,p.age));
}
// Keep the rising plume at full grid resolution as it separates from the
// much wider, shallow apron of dust. The second grid also holds residual fires.
const PLUME=new Set([KIND.FIRE,KIND.SOOT,KIND.STEM]);

// Flattened 3D sampling: voxel coordinates v in [0,64]^3 (voxel i centred at i+.5), trilinear between slices.
const VOL_GLSL=`
vec4 volAt(sampler2D t,vec3 v){
 float z=clamp(v.z-.5,0.0,${GRID-1}.0),z0=floor(z),f=z-z0,z1=min(z0+1.0,${GRID-1}.0);
 vec2 xy=clamp(v.xy,.5,${GRID}.0-.5);
 vec2 a=(vec2(mod(z0,${TILES}.0),floor(z0/${TILES}.0))*${GRID}.0+xy)/${ATLAS}.0;
 vec2 b=(vec2(mod(z1,${TILES}.0),floor(z1/${TILES}.0))*${GRID}.0+xy)/${ATLAS}.0;
 return mix(texture2D(t,a),texture2D(t,b),f);
}`;
const SPLAT_VERT=`
attribute vec4 pA;attribute vec4 pB;
uniform vec3 volMin;uniform vec3 volSize;
varying vec4 vB;varying vec3 vVox;varying vec3 vC;varying vec3 vScale;varying float vR;
void main(){
 int k=gl_InstanceID-(gl_InstanceID/${K_SLICES})*${K_SLICES};
 vec3 c=(pA.xyz-volMin)/volSize*${GRID}.0;
 float r=pA.w*.62;vec3 rv=r/volSize*${GRID}.0;
 float slice=max(floor(c.z-rv.z),0.0)+float(k);
 vec2 lo=clamp(c.xy-rv.xy,0.0,${GRID}.0),hi=clamp(c.xy+rv.xy,0.0,${GRID}.0);
 if(pA.w<=0.0||slice>c.z+rv.z||slice>${GRID-1}.0||hi.x<=lo.x||hi.y<=lo.y){gl_Position=vec4(2.0,2.0,2.0,1.0);return;}
 vec2 q=mix(lo,hi,position.xy+.5);
 vec2 tile=vec2(mod(slice,${TILES}.0),floor(slice/${TILES}.0));
 gl_Position=vec4((tile*${GRID}.0+q)/${ATLAS}.0*2.0-1.0,0.0,1.0);
 vVox=vec3(q,slice+.5);vC=c;vB=pB;vScale=volSize/${GRID}.0;vR=r;
}`;
const SPLAT_FRAG=`
varying vec4 vB;varying vec3 vVox;varying vec3 vC;varying vec3 vScale;varying float vR;
void main(){
 vec3 d=(vVox-vC)*vScale;float r2=dot(d,d)/(vR*vR);
 if(r2>=1.0)discard;
 float m=vB.x*exp(-r2*4.2)*(1.0-r2*r2*.3);
 gl_FragColor=vec4(m,m*vB.y,m*vB.z,m*vB.w);
}`;
const LIGHT_FRAG=`
uniform sampler2D dens;uniform vec3 volSize;uniform vec3 sunDir;uniform float kExt;
${VOL_GLSL}
void main(){
 vec2 px=gl_FragCoord.xy;vec2 tile=floor(px/${GRID}.0);
 vec3 v=vec3(mod(px,${GRID}.0),tile.y*${TILES}.0+tile.x+.5);
 vec3 vs=volSize/${GRID}.0;
 float len=max(vs.x,max(vs.y,vs.z))*1.4;vec3 dv=sunDir*len/vs;
 float tau=0.0;vec3 p=v;
 for(int i=0;i<18;i++){p+=dv;if(any(lessThan(p,vec3(0.0)))||any(greaterThan(p,vec3(${GRID}.0))))break;tau+=volAt(dens,p).r*len;}
 float sun=exp(-tau*kExt*.8);
 tau=0.0;p=v;float up=vs.y*2.0;
 for(int i=0;i<10;i++){p.y+=2.0;if(p.y>${GRID}.0)break;tau+=volAt(dens,p).r*up;}
 float sky=exp(-tau*kExt*.55);
 float glow=volAt(dens,v).g*.5;
 glow+=volAt(dens,v+vec3(3.0,0.0,0.0)).g+volAt(dens,v-vec3(3.0,0.0,0.0)).g+volAt(dens,v+vec3(0.0,0.0,3.0)).g+volAt(dens,v-vec3(0.0,0.0,3.0)).g;
 glow+=(volAt(dens,v-vec3(0.0,3.0,0.0)).g+volAt(dens,v-vec3(0.0,6.0,0.0)).g)*1.3;
 gl_FragColor=vec4(sun,sky,glow*.18,1.0);
}`;
const SMOKE_VERT=`
attribute vec3 iPos;attribute vec4 iA;attribute vec4 iB;attribute vec4 iC;attribute vec4 iWall;attribute vec2 iExtent;attribute vec4 iCloud;
uniform vec3 camRight;uniform vec3 camUp;uniform vec3 camPos;
varying vec2 vUv;varying vec3 vWorld;varying vec4 vA;varying vec4 vB;varying vec4 vC;varying vec4 vWall;varying vec2 vExtent;varying vec3 vSX;varying vec3 vSY;varying float vNear;varying float vMirror;varying vec3 vCloud;
void main(){
 float cr=cos(iA.y),sr=sin(iA.y),size=abs(iA.x);
 vSX=camRight*cr+camUp*sr;vSY=-camRight*sr+camUp*cr;
 vec3 w=iPos+(vSX*position.x+vSY*position.y)*size;
 // Local coordinates keep the detail attached to the drifting cloud.
 vCloud=(w-iCloud.xyz)*iCloud.w;
 vWorld=w;vUv=uv;vA=vec4(size,iA.yzw);vB=iB;vC=iC;vWall=iWall;vExtent=iExtent;vMirror=iA.x<0.0?1.0:0.0;
 float d=length(iPos-camPos);vNear=mix(.3,1.0,smoothstep(size*.12,size*.7,d));
 gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
const SMOKE_FRAG=`
${FIRE_GLSL}
uniform sampler2D tA;uniform sampler2D tB;uniform highp sampler3D noise3;
uniform vec3 sunDir;uniform vec3 sunColor;uniform float sunDirect;uniform float day;uniform vec3 haze;
uniform vec3 camRight;uniform vec3 camUp;uniform vec3 camPos;
uniform vec4 fxLights[${MAX_LIGHTS}];
uniform vec3 fogColor;uniform float fogDensity;
uniform float thermalOn;uniform float thermalAir;
varying vec2 vUv;varying vec3 vWorld;varying vec4 vA;varying vec4 vB;varying vec4 vC;varying vec4 vWall;varying vec2 vExtent;varying vec3 vSX;varying vec3 vSY;varying float vNear;varying float vMirror;varying vec3 vCloud;
vec3 fireColor(float h){
 // Let only the hot folds reach white. The cooler fringe still transmits soot.
 return vec3(1.,.065+.68*smoothstep(.29,1.,h),.009+.4*smoothstep(.71,1.,h))*(.19+3.65*h*h);
}
vec2 tileUV(float f,vec2 uv){return (vec2(mod(f,8.0),7.0-floor(f/8.0))+uv)/8.0;}
// Six-way lighting: light arriving from direction d (world), in the sprite's frame.
float six(vec3 d,vec3 toCam,vec4 a,vec4 b){
 float x=dot(d,vSX),y=dot(d,vSY),z=dot(d,toCam);
 float r=vMirror>.5?a.g:a.r,l=vMirror>.5?a.r:a.g;
 return r*max(x,0.0)*max(x,0.0)+l*max(-x,0.0)*max(-x,0.0)+a.b*max(y,0.0)*max(y,0.0)+a.a*max(-y,0.0)*max(-y,0.0)+b.r*max(z,0.0)*max(z,0.0)+b.g*max(-z,0.0)*max(-z,0.0)*1.8;
}
void main(){
 float f0=floor(vB.w),fr=vB.w-f0,f1=mod(f0+1.0,64.0);
 // Two filtered octaves shared across intersecting puffs. Warp the UVs
 // before fetching both atlas frames so all six light channels line up.
 vec4 billow=texture(noise3,vCloud*.048);
 vec4 curl=texture(noise3,(vCloud+2.5*(billow.agr-vec3(.5,.46,.53)))*.162);
 float fold=(billow.r-.53)*.78+(curl.g-.46)*.36;
 vec2 edge=min(vUv,1.-vUv);
 float rim=smoothstep(.0,.105,min(edge.x,edge.y));
 vec2 uv=vUv+rim*((billow.ga-vec2(.46,.5))*.17+(curl.br-vec2(.46,.53))*.065);
 uv=clamp(uv,.006,.994);if(vMirror>.5)uv.x=1.0-uv.x;
 vec4 a=mix(texture2D(tA,tileUV(f0,uv)),texture2D(tA,tileUV(f1,uv)),fr);
 vec4 b=mix(texture2D(tB,tileUV(f0,uv)),texture2D(tB,tileUV(f1,uv)),fr);
 float al=b.b*vA.z*vNear*rim*clamp(.82+fold*1.45,.27,1.);
 // Soft against the ground and the nearest wall.
 al*=smoothstep(0.0,vA.x*.2+.3,vWorld.y-vC.x);
 if(vWall.w>0.){
  // A facade ends at its corners and eaves. Release the soft intersection
  // there so rising smoke can roll over the roof without a vertical slice.
  float side=abs(dot(vWorld.xz,vec2(-vWall.y,vWall.x))-vExtent.x)-vWall.w;
  float outside=max(side,vWorld.y-vExtent.y);
  float face=dot(vWorld.xz,vWall.xy)-vWall.z;
  al*=smoothstep(0.,min(1.6,vA.x*.14)+.15,max(face,outside));
 }
 if(al<.004)discard;
 // One envelope under the rolling outer layer, rather than a hot
 // circular centre on every sprite. Use the same folds for both sensors.
 float core=1.-smoothstep(4.,16.,length(vCloud));
 float heat=vA.w,h=clamp(heat*(.18+core*.51+b.a*.74+fold*1.34),0.,1.);
 float hot=smoothstep(.19,.54,h);
 if(thermalOn>.5){
  // Burning gas runs to several hundred C (far past the detector's ceiling, so it saturates flat white);
  // fresh smoke is tens of K above the air and cools over a minute. Soot passes LWIR far better than light.
  // Any part of the puff that is visibly burning is far above the ceiling: a broad threshold, so the fireball
  // reads as one saturated body with fine structure, not as grey shaded cotton.
  float hotT=smoothstep(.1,.36,h)*clamp(heat*1.6,0.0,1.0);
  float T=thermalAir+vC.z*.9+hotT*(.35+.65*h)*${LWIR_FIRE}*1.2; /* same scale as the volume's LWIR excess */
  float at=al*clamp(.36+.64*max(hotT,clamp(vC.z*3.0,0.0,1.0)),0.0,1.0);
  gl_FragColor=vec4(vec3(T)*at,at);return;
 }
 vec3 toCam=normalize(camPos-vWorld);
 float sunL=six(sunDir,toCam,a,b)*mix(.15,1.0,vC.y);
 vec3 skyAmb=haze*(.22+.55*day)+vec3(.004,.005,.008);
 vec3 lit=sunColor*sunDirect*1.6*sunL+skyAmb*(a.b*.6+(a.r+a.g+b.r)*.14)*mix(.5,1.0,vC.w)+haze*.1*a.a*day;
 for(int i=0;i<${MAX_LIGHTS};i++){
  vec4 L=fxLights[i];if(L.w<=0.0)continue;
  vec3 d=L.xyz-vWorld;float r2=dot(d,d);
  lit+=vec3(1.0,.45,.13)*L.w*FIRE_ON_SMOKE/(r2+60.0)*(.18+six(d*inversesqrt(max(r2,.001)),toCam,a,b));
 }
 vec3 col=vB.rgb*lit*clamp(.88+1.6*fold,.52,1.38);
 // Burning gas outshines anything lit around it, sunlit ground included (tone mapping takes the cores to
 // yellow-white); the thin, cooler fringe stays a deep orange through the soot.
 col=col*(1.0-hot*.95)+fireColor(h)*hot*1.15*FIRE_GAIN;
 float depth=length(vWorld-camPos);float f=1.0-exp(-fogDensity*fogDensity*depth*depth);
 col=mix(col,fogColor,f);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*al,al);
}`;
const MARCH_VERT=`varying vec3 vWorld;void main(){vec4 w=modelMatrix*vec4(position,1.0);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const MARCH_FRAG=`
${FIRE_GLSL}
uniform sampler2D dens;uniform sampler2D lightVol;uniform highp sampler3D noise3;uniform sampler2D hf;
uniform vec3 volMin;uniform vec3 volSize;uniform vec3 seedOff;uniform float kExt;uniform float steps;uniform float stepLen;uniform float jitterPhase;
uniform vec3 sunDir;uniform vec3 sunColor;uniform float sunDirect;uniform float day;uniform vec3 haze;uniform vec3 dustColor;
uniform vec4 fire;uniform vec3 fogColor;uniform float fogDensity;uniform float thermalOn;uniform float thermalAir;uniform float plumeAge;uniform vec3 drift;uniform float fold;
uniform vec4 occA[${MAX_OCC}];uniform vec4 occB[${MAX_OCC}];uniform sampler2D sceneZ;
uniform float depthValid;uniform vec4 depthViewport;uniform mat4 depthInverseProjection;
uniform vec4 facade; // outward normal xz, half width and roof level
uniform vec3 wallCentre; // xz, half depth
varying vec3 vWorld;
${VOL_GLSL}
float hgPhase(float c,float g){float g2=g*g;return (1.0-g2)/pow(1.0+g2-2.0*g*c,1.5);}
void main(){
 vec3 ro=cameraPosition,rd=normalize(vWorld-cameraPosition);
 vec3 inv=1.0/(rd+vec3(1e-7));vec3 ta=(volMin-ro)*inv,tb=(volMin+volSize-ro)*inv;
 vec3 tn=min(ta,tb),tx=max(ta,tb);
 float t0=max(max(tn.x,tn.y),max(tn.z,0.0)),t1=min(min(tx.x,tx.y),tx.z);
 // Stop at the actual visible leaf, windowsill or roof, including when
 // the camera is inside the volume. Direct-to-canvas has no readable depth.
 ivec2 pixel=ivec2(gl_FragCoord.xy);
  bool hasDepth=false;
  if(depthValid>.5){
   ivec2 extent=textureSize(sceneZ,0);
   hasDepth=all(greaterThanEqual(pixel,ivec2(0)))&&all(lessThan(pixel,extent));
   if(hasDepth){
    // Invert the actual projection, including the oblique reflection near plane
    // and the walking camera's subpixel jitter.
    vec2 ndc=(gl_FragCoord.xy-depthViewport.xy)/depthViewport.zw*2.-1.;
    vec3 viewRay=mat3(viewMatrix)*rd;
    vec4 nearP=depthInverseProjection*vec4(ndc,-1.,1.);
    if(abs(nearP.w)>1e-7)t0=max(t0,dot(nearP.xyz/nearP.w,viewRay));
    float z=texelFetch(sceneZ,pixel,0).r;
    if(z<1.){
     vec4 hit=depthInverseProjection*vec4(ndc,z*2.-1.,1.);
     if(abs(hit.w)>1e-7)t1=min(t1,max(0.,dot(hit.xyz/hit.w,viewRay)));
    }
   }
  }
  if(!hasDepth)for(int i=0;i<${MAX_OCC};i++){
  vec4 A=occA[i],B=occB[i];if(A.z<=0.0)continue;
  vec2 o=ro.xz-A.xy;vec2 lo=vec2(B.x*o.x-B.y*o.y,B.y*o.x+B.x*o.y),ld=vec2(B.x*rd.x-B.y*rd.z,B.y*rd.x+B.x*rd.z);
  vec3 l0=vec3(lo.x,ro.y,lo.y),l1=vec3(ld.x,rd.y,ld.y),bi=1.0/(l1+vec3(1e-7));
  vec3 a3=(vec3(-A.z,B.z,-A.w)-l0)*bi,b3=(vec3(A.z,B.w,A.w)-l0)*bi;
  vec3 n3=min(a3,b3),x3=max(a3,b3);float e=max(max(n3.x,n3.y),n3.z),f=min(min(x3.x,x3.y),x3.z);
  if(e<f&&f>0.0)t1=min(t1,max(e,0.0));
 }
 if(t1<=t0)discard;
 // Samples sit at fixed distances from the eye (multiples of a per-volume step that only changes in
 // rare quantised jumps): a box that grows or moves every frame must not shift them, or the medium shimmers.
 float dt=stepLen,k0=floor(t0/dt);
 float lodBase=log2(max(1e-3,stepLen*32./fold));
 float lodW=max(0.,lodBase+log2(.018)),lodF=max(0.,lodBase+log2(.048)),lodN=max(0.,lodBase+log2(.126));
 // Interleaved gradient noise; in first person it also advances each frame so TAA averages the steps out.
 float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+jitterPhase);
 float Tr=1.0,tFirst=-1.0,thermal=0.0;vec3 col=vec3(0.0);
 float c=dot(rd,sunDir),phase=mix(1.0,hgPhase(c,.55),.45);
 vec3 skyAmb=haze*(.22+.55*day)+vec3(.004,.005,.008);
 float nearDetail=1.-smoothstep(200.,740.,t0);

 float evolving=log(1.+plumeAge)*.071;
 // Scale local distances only. Scaling the (potentially kilometre-sized)
 // random seed with a growing plume scrolls the noise through it every frame.
 for(int i=0;i<96;i++){
  float t=(k0+float(i)+jit)*dt;if(t>t1)break;if(t<t0)continue;vec3 p=ro+rd*t;
  vec3 u=(p-volMin)/volSize;vec3 v=u*${GRID}.0;
  float g=texture2D(hf,u.xz).r*volSize.y+volMin.y;
  if(p.y<g)break;
  // Kernels and noise can extend past their parcel centres. Keep the
  // occupied footprint clear even when viewing past a corner or the roof.
  if(facade.z>0.&&p.y<facade.w){
   vec2 delta=p.xz-wallCentre.xy;
   if(abs(dot(delta,facade.xy))<wallCentre.z &&
      abs(dot(delta,vec2(-facade.y,facade.x)))<facade.z)continue;
  }
  // Fold the coordinates of the medium itself. A shared moving noise
  // field joins the lobes, including at their edges and inside the cloud.
  vec3 q=(p-drift)/fold+seedOff;
  // Detail finer than the step is filtered away (mip level from step length), or it sparkles as the
  // medium moves through the fixed samples.
  vec4 w=textureLod(noise3,q*.018+vec3(evolving,-evolving,.0),lodW);
  vec3 warp=(w.rag-vec3(.5,.5,.56))*vec3(5.8,5.1,4.2);
  vec4 f=textureLod(noise3,(q+warp)*.048+vec3(.0,-evolving*1.8,evolving),lodF);
  warp+=(f.agr-vec3(.5,.56,.5))*1.85;
  vec3 uvw=u+warp*fold/volSize;
  if(any(lessThan(uvw,vec3(.0)))||any(greaterThan(uvw,vec3(1.))))continue;
  v=uvw*${GRID}.0;
  vec4 s=volAt(dens,v);
  if(s.r<.00015)continue;
  vec4 fine=textureLod(noise3,(q+warp)*.126-vec3(.0,evolving*3.,.0),lodN);
  float detail=.42*w.r+.35*f.g+.23*mix(.54,fine.b,nearDetail);
  // Recover relief lost as the march widens its filter. Use the
  // already band-limited samples, never unfiltered high frequencies.
  float relief=nearDetail*(1.-smoothstep(10.,40.,plumeAge));
  float breakup=smoothstep(.3,.7,detail+relief*((f.a-.5)*.36+(fine.r-.53)*.48));
  float heat=s.g/s.r,dust=s.b/s.r,pale=clamp(s.a/s.r,0.,1.);
  float opacity=mix(.042,1.92,breakup)*smoothstep(.16,.84,s.r*7.+detail*mix(.69,1.78,pale));
  // Fade residual density at the padded physical and warped grid boundaries.
   vec3 margin=min(min(u,1.-u),min(uvw,1.-uvw))*${GRID}.0;
   float edge=smoothstep(0.,1.5,min(margin.x,min(margin.y,margin.z)));
   float d=min(s.r,3.)*opacity*smoothstep(.0,.65,p.y-g)*edge;
  // Thin soot strands transmit sky between them. There is no constant
  // density cut-off which could make an entire fading cloud disappear.
  float sig=d*kExt,a=1.-exp(-sig*dt);
  if(tFirst<0.&&a>.008)tFirst=t;
  float flicker=.47*f.a+.33*fine.a+.2*w.a;
  float ht=heat*clamp(.93+1.62*(flicker-.5),.24,1.32);
  if(thermalOn>.5){
   // Apparent contrast through suspended dust. Let the sensor's own AGC
   // and palette operate on this signal, including distant, sub-pixel wisps.
   // Fresh soot is tens of K above the air (it rose out of the fire) and stays a few K warm for minutes;
   // lofted dust and debris are heated too. The flame gas itself saturates the detector.
   float warm=(.03+.42*exp(-plumeAge*.16))*(1.-.6*dust)*(1.-.7*pale);
   float hot=smoothstep(.04,.7,ht)*(.75+.5*flicker)*${LWIR_FIRE};
   float excess=hot+warm*(.55+breakup)+dust*(.02+.1*exp(-plumeAge*.25));
   float coverage=a*mix(.4,1.,smoothstep(.0,.3,heat));
   thermal+=Tr*coverage*(thermalAir+excess);
   Tr*=1.-coverage;
   if(Tr<.01)break;
   continue;
  }
  vec4 L=volAt(lightVol,v);
  float sunT=L.r*(.75+.25*exp(-d*.6))+.22*pow(L.r,.3);
  vec3 alb=mix(mix(vec3(.14,.135,.13),vec3(.62,.62,.62),pale),dustColor,dust);
  vec3 lit=sunColor*sunDirect*1.22*sunT*phase+skyAmb*(.44+.56*L.g)+haze*.07;
  lit+=pale*day*vec3(.28,.28,.28);
  // Scalloped sun-facing folds and diffuse skylight in the recesses.
  float crease=(breakup-.5)*(.59+relief*.56);
  lit*=1.025+crease+relief*.34*(w.g-.46);
  vec3 glow=vec3(1.,.3,.07)*(min(L.b,1.3)*1.2*FIRE_GAIN+fire.w*FIRE_ON_SMOKE*.2/(dot(fire.xyz-p,fire.xyz-p)+40.));
  vec3 emis=vec3(1.,.03+.49*smoothstep(.52,1.19,ht),.007+.34*smoothstep(.9,1.32,ht))
    *(smoothstep(.11,.65,ht)*(.63+1.18*ht*ht)+2.2*exp(-plumeAge*6.)*heat*heat);
  col+=Tr*a*(alb*(lit+glow)+emis*FIRE_GAIN);
  Tr*=1.0-a;
  if(Tr<.01)break;
 }
 float alpha=1.0-Tr;if(alpha<.003)discard;
 if(thermalOn>.5){gl_FragColor=vec4(vec3(thermal),alpha);return;}
 float fd=tFirst>0.0?tFirst:t0;float f=1.0-exp(-fogDensity*fogDensity*fd*fd);
 col=col*(1.0-f)+fogColor*alpha*f;
 gl_FragColor=vec4(col/max(alpha,1e-4),1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*alpha,alpha);
}`;
// Flames at the wreck: rising tongues of procedural noise, hot core, sooty tips.
const FLAME_VERT=`
attribute vec3 iPos;attribute vec4 iA;
uniform vec3 camRight;uniform vec3 camPos;
varying vec2 vUv;varying vec4 vA;
void main(){
 vec3 up=vec3(0.0,1.0,0.0),right=normalize(cross(up,camPos-iPos));
 vec3 w=iPos+right*position.x*iA.x*.7+up*(position.y+.4)*iA.x*1.3;
 vUv=uv;vA=iA;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
const FLAME_FRAG=`
uniform sampler2D flameTex;uniform float thermalOn;uniform float thermalAir;
varying vec2 vUv;varying vec4 vA;
void main(){
 float f0=floor(vA.w),fr=vA.w-f0,f1=mod(f0+1.0,32.0);
 vec2 uv=clamp(vUv,vec2(.01,.005),vec2(.99,.995));
 vec2 t0=(vec2(mod(f0,8.0),3.0-floor(f0/8.0))+uv)/vec2(8.0,4.0),t1=(vec2(mod(f1,8.0),3.0-floor(f1/8.0))+uv)/vec2(8.0,4.0);
 vec4 s=mix(texture2D(flameTex,t0),texture2D(flameTex,t1),fr);
 float a=s.g*vA.z;if(a<.01)discard;
 float tm=s.b*vA.y;
 if(thermalOn>.5){gl_FragColor=vec4(vec3(thermalAir+(.7*tm+.25)*${LWIR_FIRE})*a,a);return;}
 vec3 c=vec3(1.0,.18+.72*tm,.03+.55*tm*tm)*s.r*(.8+2.2*tm)/max(s.g,.05);
 c=mix(vec3(.03,.025,.02),c,smoothstep(.05,.35,tm));
 gl_FragColor=vec4(c,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*a,a);
}`;
// Debris smoke trails: continuous ribbons that widen, pale and thin out; hot near a burning piece.
const SPARK_VERT=`
attribute vec3 iPos;attribute vec4 iV;
uniform vec3 camPos;varying float vHeat;varying vec2 vUv;
void main(){
 vec3 v=iV.xyz;float sp=length(v)+1e-3;vec3 dir=v/sp;
 vec3 toCam=normalize(camPos-iPos);vec3 side=normalize(cross(dir,toCam));
 float len=.25+sp*.03,wid=.05+.03*iV.w;
 vec3 w=iPos+dir*position.y*len+side*position.x*wid;
 vHeat=iV.w;vUv=uv;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
const SPARK_FRAG=`
uniform float thermalOn;uniform float thermalAir;varying float vHeat;varying vec2 vUv;
void main(){
 float a=(1.0-abs(vUv.x*2.0-1.0))*smoothstep(0.0,.35,vUv.y)*vHeat;
 if(a<.01)discard;
 if(thermalOn>.5){gl_FragColor=vec4(vec3(thermalAir+7.0*vHeat)*a*.8,a*.8);return;}
 vec3 c=vec3(1.0,.5+.4*vHeat,.15+.45*vHeat*vHeat)*(1.5+4.0*vHeat);
 gl_FragColor=vec4(c,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*a,a*.5);
}`;
// Debris smoke trails: continuous ribbons that widen, pale and thin out; hot near a burning piece.
const TRAIL_VERT=`
attribute vec4 aT;varying vec4 vT;varying vec3 vWorld;
void main(){vT=aT;vec4 w=modelMatrix*vec4(position,1.0);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const TRAIL_FRAG=`
uniform sampler2D noiseTex;uniform vec3 sunDir;uniform vec3 sunColor;uniform float sunDirect;uniform float day;uniform vec3 haze;
uniform vec3 fogColor;uniform float fogDensity;uniform vec3 camPos;uniform float thermalOn;uniform float thermalAir;
varying vec4 vT;varying vec3 vWorld;
void main(){
 float age=vT.x,side=vT.y,along=vT.z,heat=vT.w;
 float n=texture2D(noiseTex,vec2(along*.35,side*.25+age*.3)).r*.65+texture2D(noiseTex,vec2(along*1.1+.3,side*.6)).g*.35;
 float edge=1.0-smoothstep(.15+.35*n,1.0,abs(side));
 float a=edge*smoothstep(.33,.83,n+.15-age*.35)*(1.0-age)*(1.0-age)*.37;
 if(a<.01)discard;
 if(thermalOn>.5){gl_FragColor=vec4(vec3(thermalAir+heat*.28*(1.0-age)+.016)*a,a);return;}
 vec3 alb=mix(vec3(.06,.056,.052),vec3(.35,.34,.33),smoothstep(.1,.9,age));
 vec3 skyAmb=haze*(.22+.55*day);
 vec3 col=alb*(sunColor*sunDirect*1.2*(.55+.45*side*side)+skyAmb);
 col+=vec3(1.0,.35,.06)*heat*heat*(1.-smoothstep(.0,.055,age))*.53;
 float d=length(vWorld-camPos);float f=1.0-exp(-fogDensity*fogDensity*d*d);col=mix(col,fogColor,f);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*a,a);
}`;
// Glare round the fireball: the bright air and lens scatter that make a real blast read as a light source
// (a tight hot core, a wide warm veil). Faded softly against the scene depth so it never cuts into the ground
// and hides behind buildings in front of it.
const GLARE_VERT=`
attribute vec4 iCentre;attribute vec4 iGlare;
uniform vec3 camRight;uniform vec3 camUp;uniform vec3 camPos;
varying vec2 vUv;varying vec4 vGlare;varying vec3 vView;varying float vSize;
void main(){
 vec3 c=iCentre.xyz,toCam=camPos-c;float dist=length(toCam);
 c+=toCam/max(dist,1e-3)*min(iCentre.w*.35,dist*.5);
 vec3 w=c+(camRight*position.x+camUp*position.y)*iCentre.w;
 vUv=position.xy*2.0;vGlare=iGlare;vSize=iCentre.w;
 vec4 mv=viewMatrix*vec4(w,1.0);vView=mv.xyz;gl_Position=projectionMatrix*mv;
}`;
const GLARE_FRAG=`
uniform sampler2D sceneZ;uniform float depthValid;uniform vec4 depthViewport;uniform mat4 depthInverseProjection;
uniform vec3 fogColor;uniform float fogDensity;
varying vec2 vUv;varying vec4 vGlare;varying vec3 vView;varying float vSize;
void main(){
 float r2=dot(vUv,vUv);if(r2>1.0)discard;
 float a=vGlare.x*(exp(-r2*22.0)*.8+exp(-r2*5.0)*.3+.07*(1.0-r2)*(1.0-r2));
 if(depthValid>.5){
  ivec2 pixel=ivec2(gl_FragCoord.xy);
  if(all(greaterThanEqual(pixel,ivec2(0)))&&all(lessThan(pixel,textureSize(sceneZ,0)))){
   float z=texelFetch(sceneZ,pixel,0).r;
   if(z<1.){vec2 ndc=(gl_FragCoord.xy-depthViewport.xy)/depthViewport.zw*2.-1.;
    vec4 hit=depthInverseProjection*vec4(ndc,z*2.-1.,1.);
    if(abs(hit.w)>1e-7)a*=smoothstep(-vSize*.15,vSize*.45,vView.z-hit.z/hit.w);}
  }
 }
 if(a<.002)discard;
 float d=length(vView);float f=exp(-fogDensity*fogDensity*d*d);
 vec3 col=mix(vec3(1.0,.36,.09),vec3(1.0,.8,.58),vGlare.y)*a*mix(.35,1.0,f);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
// Fire light on the ground and facades around the blast; buildings between the fire and a point shadow it.
const GLOW_VERT=`varying vec3 vWorld;varying vec3 vN;void main(){vec4 w=modelMatrix*vec4(position,1.0);vWorld=w.xyz;vN=normal;gl_Position=projectionMatrix*viewMatrix*w;}`;
const GLOW_FRAG=`
uniform vec4 light;uniform vec4 occA[${MAX_OCC}];uniform vec4 occB[${MAX_OCC}];uniform float albedo;
uniform float thermalOn;uniform vec4 heat; // LWIR: ground and walls warmed by the fireball (xz centre, radius, degC/100)
uniform sampler2D sceneZ;uniform float depthValid;
uniform vec4 depthViewport;uniform mat4 depthInverseProjection;
varying vec3 vWorld;varying vec3 vN;
float shadowed(vec3 p,vec3 l){
 for(int i=0;i<${MAX_OCC};i++){
  vec4 A=occA[i],B=occB[i];if(A.z<=0.0)continue;
  vec2 o=p.xz-A.xy,d=l.xz-p.xz;
  vec2 lo=vec2(B.x*o.x-B.y*o.y,B.y*o.x+B.x*o.y),ld=vec2(B.x*d.x-B.y*d.y,B.y*d.x+B.x*d.y);
  vec2 inv=1.0/(ld+vec2(1e-6));vec2 t0=(-A.zw-lo)*inv,t1=(A.zw-lo)*inv;
  vec2 mn=min(t0,t1),mx=max(t0,t1);float a=max(mn.x,mn.y),b=min(mx.x,mx.y);
  if(a<b&&b>.02&&a<.98){float y=mix(p.y,l.y,clamp(a,0.0,1.0));if(y>B.z&&y<B.w)return 1.0;}
 }
 return 0.0;
}
void main(){
 vec3 d=light.xyz-vWorld;float r2=dot(d,d);float ndl=max(0.0,dot(normalize(vN),d*inversesqrt(r2)));
 float e=light.w*63.0/(r2+60.0)*ndl*albedo;
 if(thermalOn>.5){vec2 q=(vWorld.xz-heat.xy)/heat.z;e=heat.w*exp(-2.0*dot(q,q))*mix(.55,1.0,ndl);}
 if(e<.002)discard;
 // The coarse light receivers can extend beyond the actual roof mesh.
 // Reject sky and feather the light onto nearby opaque surfaces only.
 if(depthValid>.5){
  ivec2 pixel=ivec2(gl_FragCoord.xy);
  if(any(lessThan(pixel,ivec2(0)))||any(greaterThanEqual(pixel,textureSize(sceneZ,0))))discard;
  float z=texelFetch(sceneZ,pixel,0).r;
  if(z>=1.)discard;
  vec2 ndc=(gl_FragCoord.xy-depthViewport.xy)/depthViewport.zw*2.-1.;
  vec4 hit=depthInverseProjection*vec4(ndc,z*2.-1.,1.);
  if(abs(hit.w)<1e-7)discard;
  float gap=length(hit.xyz/hit.w-(viewMatrix*vec4(vWorld,1.)).xyz);
  e*=1.-smoothstep(.2,.6,gap);
 }
 if(thermalOn>.5){gl_FragColor=vec4(vec3(e),1.0);return;}
 e*=1.0-shadowed(vWorld+vN*.2,light.xyz);
 gl_FragColor=vec4(vec3(1.0,.45,.13)*e,1.0);
 #include <colorspace_fragment>
}`;
// Scorch and soot darken only surfaces that are really there (the scene's depth agrees with the decal):
// where a wall has since broken away there is nothing to blacken, so nothing hangs in the air. Without a
// depth snapshot the soot on walls is left out (the ground scorch lies on the ground anyway).
const SCORCH_FRAG=`uniform sampler2D sceneZ;uniform float depthValid;uniform vec4 depthViewport;uniform mat4 depthInverseProjection;
varying vec4 vColor;varying vec3 vWorld;varying float vWall;
void main(){
 if(depthValid>.5){
  ivec2 pixel=ivec2(gl_FragCoord.xy);
  if(any(lessThan(pixel,ivec2(0)))||any(greaterThanEqual(pixel,textureSize(sceneZ,0))))discard;
  float z=texelFetch(sceneZ,pixel,0).r;if(z>=1.)discard;
  vec2 ndc=(gl_FragCoord.xy-depthViewport.xy)/depthViewport.zw*2.-1.;
  vec4 hit=depthInverseProjection*vec4(ndc,z*2.-1.,1.);if(abs(hit.w)<1e-7)discard;
  float gap=length(hit.xyz/hit.w-(viewMatrix*vec4(vWorld,1.)).xyz);
  if(gap>mix(.6,.3,vWall))discard;
 }else if(vWall>.5)discard;
 gl_FragColor=vec4(mix(vec3(1.0),vColor.rgb,vColor.a),1.0);
}`;
const SCORCH_VERT=`attribute vec4 color;attribute float wall;varying vec4 vColor;varying vec3 vWorld;varying float vWall;
void main(){vColor=color;vWall=wall;vec4 w=modelMatrix*vec4(position,1.0);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;


function debrisGeometries(){
 // Three kinds of fragment: a broken chunk, a flat shard, a splinter. Dented so no two faces line up.
 const dent=(g,sx,sy,sz)=>{g=g.index?g.toNonIndexed():g;const p=g.attributes.position;
  for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=.7+.6*Math.abs(Math.sin(x*12.9+y*78.2+z*37.7));p.setXYZ(i,x*k*sx,y*k*sy,z*k*sz);}
  g.computeVertexNormals();return g;};
 return [dent(new THREE.IcosahedronGeometry(.5,1),1.1,.75,.95),dent(new THREE.IcosahedronGeometry(.5,0),1.3,.22,1),dent(new THREE.CylinderGeometry(.12,.08,1,5,1),1,1,1)];
}

export function makeCrashFx(scene,{renderer,light,groundAt,quality=1,walk=false}){
 const loader=new THREE.TextureLoader();
 const noise=loader.load('/assets/surfaces/fx-noise.png');noise.colorSpace=THREE.NoColorSpace;noise.wrapS=noise.wrapT=THREE.RepeatWrapping;
 const tex3=(data,n)=>{const t=new THREE.Data3DTexture(data,n,n,n);t.format=THREE.RGBAFormat;t.type=THREE.UnsignedByteType;t.magFilter=THREE.LinearFilter;
  t.minFilter=n>1?THREE.LinearMipmapLinearFilter:THREE.LinearFilter;t.generateMipmaps=n>1;
  t.wrapS=t.wrapT=t.wrapR=THREE.RepeatWrapping;t.unpackAlignment=1;t.needsUpdate=true;return t;};
 const noise3={value:tex3(new Uint8Array([128,128,128,128]),1)};
 fetch('/assets/surfaces/fx-noise3d.bin').then(r=>r.ok?r.arrayBuffer():Promise.reject(Error('HTTP '+r.status))).then(buf=>{noise3.value=tex3(new Uint8Array(buf),64);})
  .catch(e=>console.warn('Crash smoke detail noise:',e.message));
 const thermalOn=light.thermalOn||{value:0},thermalAir=light.thermalAir||{value:.12};
 const loadData=url=>{const t=loader.load(url);t.colorSpace=THREE.NoColorSpace;t.anisotropy=4;return t;};
 const smokeA=loadData('/assets/surfaces/fx-smoke6a.png'),smokeB=loadData('/assets/surfaces/fx-smoke6b.png'),flameTex=loadData('/assets/surfaces/fx-flames.png');
 const fogColor={value:new THREE.Color()},fogDensity={value:0},camPos={value:new THREE.Vector3()},camRight={value:new THREE.Vector3()},time={value:0},jitterPhase={value:0};let frameNo=0;
 const premul={transparent:true,depthWrite:false,blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor,blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneMinusSrcAlphaFactor};
 const sunU={sunDir:light.direction,sunColor:light.sunColor,sunDirect:light.direct,day:light.day,haze:light.haze};
 // Blast billboards
 const lights=Array.from({length:MAX_LIGHTS},()=>new THREE.Vector4()),camUp={value:new THREE.Vector3()};
 const smokeU={camRight,camUp,camPos,thermalOn,thermalAir,tA:{value:smokeA},tB:{value:smokeB},noise3,...sunU,fxLights:{value:lights},fogColor,fogDensity};
 const smokeMat=new THREE.ShaderMaterial({uniforms:smokeU,vertexShader:SMOKE_VERT,fragmentShader:SMOKE_FRAG,...premul});
 const bq=new THREE.PlaneGeometry(1,1),geo=new THREE.InstancedBufferGeometry();
 geo.index=bq.index;geo.setAttribute('position',bq.attributes.position);geo.setAttribute('uv',bq.attributes.uv);
 const attr=(name,size,n)=>{const a=new THREE.InstancedBufferAttribute(new Float32Array(n*size),size);a.setUsage(THREE.DynamicDrawUsage);geo.setAttribute(name,a);return a;};
 const aPos=attr('iPos',3,MAX_PARTS),aA=attr('iA',4,MAX_PARTS),aB=attr('iB',4,MAX_PARTS),aC=attr('iC',4,MAX_PARTS),aW=attr('iWall',4,MAX_PARTS);
 const aExtent=attr('iExtent',2,MAX_PARTS),aCloud=attr('iCloud',4,MAX_PARTS);
 geo.instanceCount=0;
 const blast=new THREE.Mesh(geo,smokeMat);blast.frustumCulled=false;blast.renderOrder=31;blast.name='crash-blast';blast.visible=false;scene.add(blast);
 // Offscreen passes: splat and light, each a single draw into a 512² half-float atlas.
 const rtOpts={type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:false,stencilBuffer:false,generateMipmaps:false};
 const ortho=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
 const splatGeo=new THREE.InstancedBufferGeometry(),pq=new THREE.PlaneGeometry(1,1);
 splatGeo.index=pq.index;splatGeo.setAttribute('position',pq.attributes.position);
 const pA=new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLAT*4),4,false,K_SLICES),pB=new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLAT*4),4,false,K_SLICES);
 pA.setUsage(THREE.DynamicDrawUsage);pB.setUsage(THREE.DynamicDrawUsage);splatGeo.setAttribute('pA',pA);splatGeo.setAttribute('pB',pB);splatGeo.instanceCount=0;
 const splatU={volMin:{value:new THREE.Vector3()},volSize:{value:new THREE.Vector3(1,1,1)}};
 const splatMat=new THREE.ShaderMaterial({uniforms:splatU,vertexShader:SPLAT_VERT,fragmentShader:SPLAT_FRAG,blending:THREE.CustomBlending,blendEquation:THREE.AddEquation,
  blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneFactor,depthTest:false,depthWrite:false,transparent:true});
 const splatMesh=new THREE.Mesh(splatGeo,splatMat);splatMesh.frustumCulled=false;const splatScene=new THREE.Scene();splatScene.add(splatMesh);
 const lightU={dens:{value:null},volSize:{value:new THREE.Vector3()},sunDir:light.direction,kExt:{value:K_EXT}};
 const lightMat=new THREE.ShaderMaterial({uniforms:lightU,vertexShader:'void main(){gl_Position=vec4(position.xy*2.0,0.0,1.0);}',fragmentShader:LIGHT_FRAG,depthTest:false,depthWrite:false});
 const lightScene=new THREE.Scene(),lightQuad=new THREE.Mesh(new THREE.PlaneGeometry(1,1),lightMat);lightQuad.frustumCulled=false;lightScene.add(lightQuad);
 // Copy the depth of the actual pass. Keep separate scratch targets for
 // the main, reflection and thermal buffers to avoid resize churn.
 const depthCapture=makeDepthCapture((w,h,type)=>{
  const z=new THREE.DepthTexture(w,h,type??THREE.UnsignedIntType);
  z.minFilter=z.magFilter=THREE.NearestFilter;
  return new THREE.WebGLRenderTarget(w,h,{format:THREE.RedFormat,depthBuffer:true,stencilBuffer:false,depthTexture:z});
 },{restoreViewport:(r,v)=>r.state.viewport(new THREE.Vector4(...v))});
 const passCameraPos=new THREE.Vector3();
 const depthUniforms=()=>({sceneZ:{value:null},depthValid:{value:0},depthViewport:{value:new THREE.Vector4()},depthInverseProjection:{value:new THREE.Matrix4()}});
 function bindSceneDepth(r,_scene,camera,_geo,mat){
  const snapshot=depthCapture.capture(r,camera),u=mat.uniforms;
  u.sceneZ.value=snapshot.texture;u.depthValid.value=snapshot.valid?1:0;
  u.depthViewport.value.fromArray(snapshot.viewport);
  u.depthInverseProjection.value.copy(camera.projectionMatrix).invert();
  mat.uniformsNeedUpdate=true;
  return snapshot;
 }
 function prepareVolumeDraw(r,scene,camera,geo,mat){
  const snapshot=bindSceneDepth(r,scene,camera,geo,mat),u=mat.uniforms;
  // Exit faces with shader depth clipping work both inside and outside.
  // Retain hardware depth fallback when a snapshot cannot be copied.
  const c=passCameraPos.setFromMatrixPosition(camera.matrixWorld),lo=u.volMin.value,s=u.volSize.value;
  const inside=c.x>=lo.x&&c.x<=lo.x+s.x&&c.y>=lo.y&&c.y<=lo.y+s.y&&c.z>=lo.z&&c.z<=lo.z+s.z;
  const back=snapshot.valid||inside,side=back?THREE.BackSide:THREE.FrontSide;
  if(mat.side!==side){mat.side=side;mat.needsUpdate=true;}
  mat.depthTest=!back;
 }
 const boxGeo=new THREE.BoxGeometry(1,1,1);
 function makeVolume(){
  const densRT=new THREE.WebGLRenderTarget(ATLAS,ATLAS,rtOpts),lightRT=new THREE.WebGLRenderTarget(ATLAS,ATLAS,rtOpts);
  const hfData=new Uint16Array(HF*HF),hfTex=new THREE.DataTexture(hfData,HF,HF,THREE.RedFormat,THREE.HalfFloatType);hfTex.minFilter=hfTex.magFilter=THREE.LinearFilter;hfTex.needsUpdate=true;
  const u={dens:{value:densRT.texture},lightVol:{value:lightRT.texture},noise3,hf:{value:hfTex},volMin:{value:new THREE.Vector3()},volSize:{value:new THREE.Vector3(1,1,1)},
   plumeAge:{value:0},drift:{value:new THREE.Vector3()},fold:{value:1},seedOff:{value:new THREE.Vector3()},kExt:{value:K_EXT},steps:{value:56},stepLen:{value:1},jitterPhase,...sunU,dustColor:{value:new THREE.Color()},fire:{value:new THREE.Vector4()},
   fogColor,fogDensity,thermalOn,thermalAir,occA:{value:Array.from({length:MAX_OCC},()=>new THREE.Vector4())},occB:{value:Array.from({length:MAX_OCC},()=>new THREE.Vector4())},
   ...depthUniforms(),facade:{value:new THREE.Vector4()},wallCentre:{value:new THREE.Vector3()}};
  const mat=new THREE.ShaderMaterial({uniforms:u,vertexShader:MARCH_VERT,fragmentShader:MARCH_FRAG,...premul,side:THREE.BackSide,depthTest:false});
  const mesh=new THREE.Mesh(boxGeo,mat);mesh.frustumCulled=false;mesh.renderOrder=30;mesh.name='crash-volume';mesh.onBeforeRender=prepareVolumeDraw;mesh.visible=false;scene.add(mesh);
  return {densRT,lightRT,hfData,hfTex,u,mat,mesh,vs:null,min:new THREE.Vector3(),size:new THREE.Vector3(),owner:null,count:0};
 }
 const volumes=[];
 // Flames
 const fGeo=new THREE.InstancedBufferGeometry(),fq=new THREE.PlaneGeometry(1,1);fGeo.index=fq.index;fGeo.setAttribute('position',fq.attributes.position);fGeo.setAttribute('uv',fq.attributes.uv);
 const fPos=new THREE.InstancedBufferAttribute(new Float32Array(MAX_FLAMES*3),3),fA=new THREE.InstancedBufferAttribute(new Float32Array(MAX_FLAMES*4),4);
 fPos.setUsage(THREE.DynamicDrawUsage);fA.setUsage(THREE.DynamicDrawUsage);fGeo.setAttribute('iPos',fPos);fGeo.setAttribute('iA',fA);fGeo.instanceCount=0;
 const flameMat=new THREE.ShaderMaterial({uniforms:{flameTex:{value:flameTex},camRight,camPos,thermalOn,thermalAir},vertexShader:FLAME_VERT,fragmentShader:FLAME_FRAG,...premul,side:THREE.DoubleSide});
 const flames=new THREE.Mesh(fGeo,flameMat);flames.frustumCulled=false;flames.renderOrder=28;flames.name='crash-flames';scene.add(flames);
 // Sparks
 const sGeo=new THREE.InstancedBufferGeometry(),sq=new THREE.PlaneGeometry(1,1).translate(0,-.5,0);
 sGeo.index=sq.index;sGeo.setAttribute('position',sq.attributes.position);sGeo.setAttribute('uv',sq.attributes.uv);
 const sPos=new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS*3),3),sV=new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS*4),4);
 sPos.setUsage(THREE.DynamicDrawUsage);sV.setUsage(THREE.DynamicDrawUsage);sGeo.setAttribute('iPos',sPos);sGeo.setAttribute('iV',sV);sGeo.instanceCount=0;
 const sparkMat=new THREE.ShaderMaterial({uniforms:{camPos,thermalOn,thermalAir},vertexShader:SPARK_VERT,fragmentShader:SPARK_FRAG,...premul,side:THREE.DoubleSide});
 const sparks=new THREE.Mesh(sGeo,sparkMat);sparks.frustumCulled=false;sparks.renderOrder=32;sparks.name='crash-sparks';scene.add(sparks);
 // Blast light in the scene: a short white-hot flash, then the flickering orange fireball. A fixed pool of point
 // lights stays in the scene from the start (intensity 0 when idle, never hidden), so no material recompiles when
 // an explosion begins. Units: candela on the scene's scale (noon sun ~4.5 lux); a fuel fireball of ~10 m
 // radius is ~3600 at its height, the flash about twice that. The same lights go to custom shaders (tree
 // impostors) through light.fireLights.
 const FIRE_POOL=2,fireLights=Array.from({length:FIRE_POOL},(_,i)=>{const l=new THREE.PointLight(0xff8a3c,0,450,2);l.name='crash-fire-light-'+i;l.castShadow=false;scene.add(l);return l;});
 const fireShared=light.fireLights?.value||null;
 const MAX_GLARE=4,gGeo=new THREE.InstancedBufferGeometry(),gq=new THREE.PlaneGeometry(1,1);
 gGeo.index=gq.index;gGeo.setAttribute('position',gq.attributes.position);
 const gCentre=new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLARE*4),4),gGlare=new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLARE*4),4);
 gCentre.setUsage(THREE.DynamicDrawUsage);gGlare.setUsage(THREE.DynamicDrawUsage);gGeo.setAttribute('iCentre',gCentre);gGeo.setAttribute('iGlare',gGlare);gGeo.instanceCount=0;
 const glareMat=new THREE.ShaderMaterial({uniforms:{camRight,camUp,camPos,fogColor,fogDensity,...depthUniforms()},vertexShader:GLARE_VERT,fragmentShader:GLARE_FRAG,
  transparent:true,depthWrite:false,depthTest:false,blending:THREE.AdditiveBlending});
 const glare=new THREE.Mesh(gGeo,glareMat);glare.frustumCulled=false;glare.renderOrder=34;glare.name='crash-glare';glare.onBeforeRender=bindSceneDepth;scene.add(glare);
 const fireFlicker=(t,seed)=>.84+.1*Math.sin(t*23.1+seed)*Math.sin(t*13.7+1.3)+.06*Math.sin(t*41.3+seed*.7);
 function updateFireLights(live,cam,thermal){
  const list=[];
  if(!thermal)for(const {ev} of live){const st=ev.st,t=st.t,S=st.S||1,flash=Math.exp(-t/.15);
   const lum=st.light.i*fireFlicker(t,(st.ev?.seed??0)%97)+6*flash;if(lum<.01)continue;
   const lift=Math.min(1,t/.8)*5*S,x=st.light.x,y=st.light.y+1.5+lift,z=st.light.z,d=Math.hypot(x-cam.x,y-cam.y,z-cam.z);
   list.push({st,I:900*S*S*lum,lum,flash,x,y,z,d,score:900*S*S*lum/(1+(d/150)**2)});}
  list.sort((a,b)=>b.score-a.score);
  fireLights.forEach((L,i)=>{const l=list[i];
   if(!l){L.intensity=0;if(fireShared?.[i])fireShared[i].set(0,0,0,0);return;}
   L.position.set(l.x,l.y,l.z);L.intensity=l.I;L.color.setRGB(1,.5+.3*l.flash,.2+.42*l.flash);
   if(fireShared?.[i])fireShared[i].set(l.x,l.y,l.z,l.I);});
  // Glare: brightest first; the angular size never drops below a lens's glare, so a distant blast still flares.
  let n=0;
  for(const l of list){if(n>=MAX_GLARE)break;
   const S=l.st.S||1,size=Math.max(48*S,l.d*.07)*(1+.3*l.flash);
   gCentre.setXYZW(n,l.x,l.y+2*S,l.z,size);gGlare.setXYZW(n,Math.min(3,l.lum*.42)*Math.min(1,48*S/size+.35),l.flash,0,0);n++;}
  gGeo.instanceCount=n;glare.visible=n>0;
  for(const a of [gCentre,gGlare]){a.clearUpdateRanges();a.addUpdateRange(0,n*4);a.needsUpdate=true;}
 }
 // Trails
 const tGeo=new THREE.BufferGeometry(),tPosA=new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_PTS*2*3),3),tTA=new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_PTS*2*4),4);
 tPosA.setUsage(THREE.DynamicDrawUsage);tTA.setUsage(THREE.DynamicDrawUsage);tGeo.setAttribute('position',tPosA);tGeo.setAttribute('aT',tTA);
 const tIdx=new Uint32Array(MAX_TRAIL_PTS*6);tGeo.setIndex(new THREE.BufferAttribute(tIdx,1));tGeo.index.setUsage(THREE.DynamicDrawUsage);tGeo.setDrawRange(0,0);
 const trailMat=new THREE.ShaderMaterial({uniforms:{noiseTex:{value:noise},...sunU,fogColor,fogDensity,camPos,thermalOn,thermalAir},vertexShader:TRAIL_VERT,fragmentShader:TRAIL_FRAG,...premul,side:THREE.DoubleSide});
 const trails=new THREE.Mesh(tGeo,trailMat);trails.frustumCulled=false;trails.renderOrder=29;trails.name='crash-trails';scene.add(trails);
 // Debris: lit like the scene (and patched for LWIR by the lighting); burning pieces glow faintly at the core.
 const crashThermal=thermalOn,crashAir=thermalAir;
 const debrisMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.92,metalness:0});
 debrisMat.onBeforeCompile=sh=>{sh.uniforms.crashThermal=crashThermal;sh.uniforms.crashAir=crashAir;sh.uniforms.fragmentNoise=noise3;
  sh.vertexShader='attribute float iHeat;varying float vCrashHeat;varying vec3 vChip;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vCrashHeat=iHeat;vChip=position+fract(float(gl_InstanceID)*vec3(.137,.351,.673));');
  sh.fragmentShader='uniform float crashThermal;uniform float crashAir;varying float vCrashHeat;varying vec3 vChip;uniform highp sampler3D fragmentNoise;\n'+sh.fragmentShader
   .replace('#include <color_fragment>',`#include <color_fragment>
    // Mipped, object-space grain stays on the tumbling surface, including
    // across the UV seam. Reuse the plume texture in the existing draw.
    vec4 grain=texture(fragmentNoise,vChip*.93);
    vec4 grit=texture(fragmentNoise,vChip*3.4);
    float chipDetail=1.-smoothstep(8.,28.,length(vViewPosition));
    float flecks=(grain.r-.53)*1.25+(grain.a-.5)*.85+(grit.b-.46)*1.65;
    diffuseColor.rgb*=mix(1.,clamp(.76+flecks,.22,1.5),chipDetail);`)
   .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
    vec3 slope=cross(dFdx(vViewPosition),normal)*dFdy(flecks)
              -cross(dFdy(vViewPosition),normal)*dFdx(flecks);
    normal=normalize(normal+chipDetail*.31*slope/max(length(slope),.007));`)
   .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=vec3(1.0,.3,.05)*pow(vCrashHeat,3.0)*1.2;')
   .replace('#include <opaque_fragment>','#include <opaque_fragment>\n if(crashThermal>.5)gl_FragColor.rgb=max(gl_FragColor.rgb,vec3(crashAir+vCrashHeat*4.5));');};
 debrisMat.customProgramCacheKey=()=>'crash-debris-v3';
 const debrisMeshes=debrisGeometries().map((g,i)=>{const h=new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS),1);h.setUsage(THREE.DynamicDrawUsage);g.setAttribute('iHeat',h);
  const m=new THREE.InstancedMesh(g,debrisMat,MAX_DEBRIS);m.count=0;m.frustumCulled=false;m.name='crash-debris-'+i;m.castShadow=true;
  m.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS*3),3);m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(m);return {m,h};});
 const scorchMat=new THREE.ShaderMaterial({uniforms:depthUniforms(),vertexShader:SCORCH_VERT,fragmentShader:SCORCH_FRAG,side:THREE.DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false,blending:THREE.CustomBlending,
  blendSrc:THREE.ZeroFactor,blendDst:THREE.SrcColorFactor,blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-6});
 const glowBase={toneMapped:false,side:THREE.DoubleSide,forceSinglePass:true,vertexShader:GLOW_VERT,fragmentShader:GLOW_FRAG,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-8};

 const events=new Map();let wind=[0,0,0];
 const dummy=new THREE.Object3D(),col=new THREE.Color();
 function surfaceMeshes(st){
  // Scorch: blackened ground (or roof) around the impact, soot on facades within reach; fire-light receivers.
  const S=st.S,P=st.hit.surface==='wall'?{x:st.P.x+st.N[0]*3,z:st.P.z+st.N[2]*3}:st.P,R0=(st.water?0:7.5*S),R1=55*S;
  const sc=[],scC=[],scW=[],gl=[],glN=[],R=st.seedR;
  const ground=(r,cell,out,cols,nrm,lift)=>{const n=Math.ceil(r*2/cell);
   for(let j=0;j<n;j++)for(let i=0;i<n;i++){const q=[[i,j],[i+1,j],[i+1,j+1],[i,j],[i+1,j+1],[i,j+1]];
    for(const [a,b] of q){const x=P.x-r+a*cell,z=P.z-r+b*cell,y=groundAt(x,z)+lift;out.push(x,y,z);
     if(cols){const d=Math.hypot(x-P.x,z-P.z)/r,ns=Math.sin(x*1.7+z*.9)*.5+Math.sin(x*.43-z*.61+st.ev.seed)*.5;
      const k=Math.max(0,Math.min(1,(1-d)*1.5+ns*.35-.1));cols.push(.16,.14,.12,k*.92);}
     if(nrm){const e=1,hx=groundAt(x+e,z)-groundAt(x-e,z),hz=groundAt(x,z+e)-groundAt(x,z-e),l=Math.hypot(hx,2,hz);nrm.push(-hx/l,2/l,-hz/l);}}}};
  const mark=f=>{while(scW.length<sc.length/3)scW.push(f);};// per scorch vertex: on a wall (1) or not
  if(R0>0&&st.hit.surface!=='roof')ground(R0,1.2,sc,scC,null,.06);mark(0);
  ground(R1,3.5,gl,null,glN,.12);
  // Walls (and the struck roof) within reach.
  for(const b of st.env.boxes){
   const faces=[[1,0,b.hx,b.hz],[-1,0,b.hx,b.hz],[0,1,b.hz,b.hx],[0,-1,b.hz,b.hx]];
   for(const [fx,fz,off,half] of faces){
    const nx=b.c*fx+b.s*fz,nz=-b.s*fx+b.c*fz,cx=b.cx+nx*off,cz=b.cz+nz*off,tx=-nz,tz=nx;
    const dist=(st.C.x-cx)*nx+(st.C.z-cz)*nz;if(dist<-1||dist>R1)continue;
    const along=(st.C.x-cx)*tx+(st.C.z-cz)*tz;if(Math.abs(along)>half+R1)continue;
    const quad=(u0,u1,y0,y1,o)=>[[u0,y0],[u1,y0],[u1,y1],[u0,y0],[u1,y1],[u0,y1]].map(([u,y])=>[cx+tx*u+nx*o,y,cz+tz*u+nz*o]);
    for(const p of quad(-half,half,b.y0,b.y1,.06)){gl.push(...p);glN.push(nx,0,nz);}
    // Soot on the wall: strongest at the point closest to the blast, rising in a plume.
    if(dist<12*S){const u=Math.max(-half,Math.min(half,along)),w=(9-dist*.5)*S,h0=Math.max(b.y0,st.C.y-4),h1=Math.min(b.y1,st.C.y+16*S);
     if(w>1&&h1>h0){const n=6;for(let j=0;j<n;j++)for(let i=0;i<n;i++){const ua=u-w+2*w*i/n,ub=u-w+2*w*(i+1)/n,ya=h0+(h1-h0)*j/n,yb=h0+(h1-h0)*(j+1)/n;
      for(const [uu,yy] of [[ua,ya],[ub,ya],[ub,yb],[ua,ya],[ub,yb],[ua,yb]]){const cu=Math.max(-half,Math.min(half,uu));sc.push(cx+tx*cu+nx*.07,yy,cz+tz*cu+nz*.07);
       const du=Math.abs(cu-u)/w,dy=(yy-h0)/(h1-h0),k=Math.max(0,(1-du*du)*(1-dy*.85)-dist/(14*S))*(.75+.25*Math.sin(cu*2.1+yy*.7));scC.push(.12,.11,.1,Math.min(.9,k*1.3));mark(1);}}}}
   }
   if(st.hit.surface==='roof'&&st.hit.box===b){const r=6*S,cell=1.5,n=Math.ceil(2*r/cell);
    for(let j=0;j<n;j++)for(let i=0;i<n;i++)for(const [a,c] of [[i,j],[i+1,j],[i+1,j+1],[i,j],[i+1,j+1],[i,j+1]]){
     let x=P.x-r+a*cell,z=P.z-r+c*cell;const dx=x-b.cx,dz=z-b.cz,lx=Math.max(-b.hx,Math.min(b.hx,b.c*dx-b.s*dz)),lz=Math.max(-b.hz,Math.min(b.hz,b.s*dx+b.c*dz));
     x=b.cx+b.c*lx+b.s*lz;z=b.cz-b.s*lx+b.c*lz;sc.push(x,b.y1+.08,z);const d=Math.hypot(x-P.x,z-P.z)/r;scC.push(.14,.12,.1,Math.max(0,1-d)*.9);mark(0);}}
  }
  void R;
  const out=[];
  if(sc.length){mark(0);
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(sc,3));g.setAttribute('color',new THREE.Float32BufferAttribute(scC,4));g.setAttribute('wall',new THREE.Float32BufferAttribute(scW,1));
   const m=new THREE.Mesh(g,scorchMat);m.onBeforeRender=bindSceneDepth;m.renderOrder=5;m.frustumCulled=false;m.name='crash-scorch';scene.add(m);out.push(m);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(gl,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(glN,3));
  const occ=st.env.boxes.map(b=>({b,d:Math.hypot(b.cx-st.C.x,b.cz-st.C.z)})).sort((a,b)=>a.d-b.d).slice(0,MAX_OCC);
  const occA=Array.from({length:MAX_OCC},(_,i)=>{const o=occ[i]?.b;return o?new THREE.Vector4(o.cx,o.cz,o.hx,o.hz):new THREE.Vector4(0,0,0,0);});
  // occB.xy rotate into the box frame as in crash-sim: local = (c·dx − s·dz, s·dx + c·dz).
  const occB=Array.from({length:MAX_OCC},(_,i)=>{const o=occ[i]?.b;return o?new THREE.Vector4(o.c,o.s,o.y0,o.y1):new THREE.Vector4();});
  const glowMat=new THREE.ShaderMaterial({...glowBase,uniforms:{...depthUniforms(),light:{value:new THREE.Vector4()},occA:{value:occA},occB:{value:occB},albedo:{value:.3},thermalOn,heat:{value:new THREE.Vector4()}}});
  const glow=new THREE.Mesh(g,glowMat);glow.onBeforeRender=bindSceneDepth;glow.renderOrder=6;glow.frustumCulled=false;glow.name='crash-glow';scene.add(glow);out.push(glow);
  return {meshes:out,glow};
 }

 function disposeSurface(ev){for(const m of ev.surf?.meshes||[]){scene.remove(m);m.geometry.dispose();if(m.material!==scorchMat)m.material.dispose();}ev.surf=null;}
 function dispose(ev){disposeSurface(ev);for(const v of volumes)if(v.owner===ev)v.owner=null;}
 function sync(list){
  if(!Array.isArray(list))return;
  const now=performance.now();
  for(const ev of list){
   if(!ev||events.has(ev.id)||!Number.isFinite(ev.age)||ev.age/1000>LIFETIME_S)continue;
   let st;try{st=createExplosion(ev,{groundAt,quality,windAt:()=>wind});}catch(e){console.warn('Crash explosion:',e.message);continue;}
   events.set(ev.id,{st,start:now-ev.age,surf:null,ready:false});
  }
  while(events.size>8){const [id,old]=events.entries().next().value;dispose(old);events.delete(id);}
 }
 // A building changed (destruction.mjs): the explosions round it take its new shape; their scorch and
 // light receivers are made again (after a short pause, so a collapsing block is not rebuilt every frame).
 function building(bid,boxes){
  for(const ev of events.values()){if(!replaceBuilding(ev.st,bid,boxes))continue;ev.stale=true;}
 }
 function setWind(w){if(w&&Number.isFinite(w.eastMs)&&Number.isFinite(w.northMs))wind=[w.eastMs,0,-w.northMs];}
 const fwd=new THREE.Vector3(),tmp=new THREE.Vector3();let shakeAmp=0;
 const lum=c=>c[0]*.3+c[1]*.55+c[2]*.15;
 // Splat one group of particles into a volume and light it.
 const frustum=new THREE.Frustum(),projection=new THREE.Matrix4(),bounds=new THREE.Box3();
 function fillVolume(vol,ev,parts,plume){
  const st=ev.st,fold=plume?Math.min(8,.75+.48*(Math.sqrt(st.t-st._dtAge+1)-1)):.82;
  bounds.makeEmpty();
  const lo=bounds.min,hi=bounds.max;
  for(const p of parts){
   const r=es(p,st)*.62+fold*4.2,x=ex(p,st),y=ey(p,st),z=ez(p,st);
   lo.x=Math.min(lo.x,x-r);lo.y=Math.min(lo.y,y-r);lo.z=Math.min(lo.z,z-r);
   hi.x=Math.max(hi.x,x+r);hi.y=Math.max(hi.y,y+r);hi.z=Math.max(hi.z,z+r);
  }
  if(!frustum.intersectsBox(bounds))return false;
  const u=vol.u;
  const wall=st.wall;
  if(wall){
   u.facade.value.set(wall.nx,wall.nz,wall.half,wall.top);
   u.wallCentre.value.set(wall.cx,wall.cz,wall.depth*.5);
  }else u.facade.value.set(0,0,0,0);
  u.fold.value=fold;u.plumeAge.value=st.t-st._dtAge;
  if(plume)u.drift.value.copy(st.renderCap);
  else u.drift.value.set(st.C.x+st.lowDrift.x,st.C.y,st.C.z+st.lowDrift.z);
  // Move the volume continuously with its contents. Stepwise changes in
  // box size re-phase every integration sample along every view ray.
  // The grid itself stays put between frames: voxel size quantised to quarter octaves with hysteresis,
  // origin snapped to whole voxels. Re-sampling the splats on a sliding grid every frame shimmers.
  vol.vox??={owner:null,x:0,y:0,z:0};if(vol.vox.owner!==ev||vol.vox.plume!==plume){vol.vox={owner:ev,plume,x:0,y:0,z:0};}
  for(const axis of ['x','y','z']){
   const grid=smokeGridAxis(lo[axis],hi[axis],vol.vox[axis],GRID);
    vol.vox[axis]=grid.voxel;vol.min[axis]=grid.min;vol.size[axis]=grid.size;
  }
  let n=0;
  for(const p of parts){
   if(n>=MAX_SPLAT)break;
   const q=atAge(p,st),dens=opticalWeight(q)*(1-blastShare(q,st.nearDetail));if(dens<.0001)continue;
   const dust=p.k===KIND.STEM||p.k===KIND.SURGE||p.k===KIND.SPRAY||p.k===KIND.STEAM?1:0;
   const pale=dust?0:Math.max(0,Math.min(1,(lum(p.cur||p.alb)-.05)/.4));
   pA.setXYZW(n,ex(p,st),ey(p,st),ez(p,st),q.size);pB.setXYZW(n,dens,p.heat,dust,pale);n++;
  }
  vol.count=n;
  if(!n)return false;
  for(const a of [pA,pB]){a.clearUpdateRanges();a.addUpdateRange(0,n*4);a.needsUpdate=true;}
  splatGeo.instanceCount=n*K_SLICES;splatU.volMin.value.copy(vol.min);splatU.volSize.value.copy(vol.size);
  const prevTarget=renderer.getRenderTarget(),prevClear=renderer.getClearColor(new THREE.Color()),prevAlpha=renderer.getClearAlpha(),prevAuto=renderer.autoClear;
  try{
   renderer.autoClear=false;renderer.setClearColor(0x000000,0);
   renderer.setRenderTarget(vol.densRT);renderer.clear(true,false,false);renderer.render(splatScene,ortho);
   lightU.dens.value=vol.densRT.texture;lightU.volSize.value.copy(vol.size);
   if(!thermalOn.value){renderer.setRenderTarget(vol.lightRT);renderer.render(lightScene,ortho);}
  }finally{
   renderer.setRenderTarget(prevTarget);renderer.setClearColor(prevClear,prevAlpha);renderer.autoClear=prevAuto;
  }
  // Height samples are invariant until the grid moves.
  if(vol.owner!==ev||!u.volMin.value.equals(vol.min)||!u.volSize.value.equals(vol.size)){
   for(let j=0;j<HF;j++)for(let i=0;i<HF;i++){
    const x=vol.min.x+(i+.5)/HF*vol.size.x,z=vol.min.z+(j+.5)/HF*vol.size.z;
    const ground=st.water?Math.max(0,st.groundAt(x,z)):st.groundAt(x,z);
    vol.hfData[j*HF+i]=THREE.DataUtils.toHalfFloat(Math.max(-1,Math.min(2,(ground-vol.min.y)/vol.size.y)));
   }
   vol.hfTex.needsUpdate=true;
  }
  vol.owner=ev;vol.plume=plume;vol.tick=st.t;vol.thermal=thermalOn.value;
  u.volMin.value.copy(vol.min);u.volSize.value.copy(vol.size);
  u.dustColor.value.setRGB(...(st.water?[.76,.8,.82]:st.dustC));
  u.fire.value.set(st.light.x,st.light.y,st.light.z,st.light.i);u.seedOff.value.set((st.ev.seed%997)*1.37,(st.ev.seed%389)*.71,(st.ev.seed%613)*1.13);
  const c={x:vol.min.x+vol.size.x/2,z:vol.min.z+vol.size.z/2};
  const occ=st.env.boxes.map(b=>({b,d:Math.hypot(b.cx-c.x,b.cz-c.z)})).sort((a,b)=>a.d-b.d);
  for(let i=0;i<MAX_OCC;i++){const o=occ[i]?.b;if(o){u.occA.value[i].set(o.cx,o.cz,o.hx,o.hz);u.occB.value[i].set(o.c,o.s,o.y0,o.y1);}else u.occA.value[i].set(0,0,0,0);}
  vol.mesh.position.set(vol.min.x+vol.size.x/2,vol.min.y+vol.size.y/2,vol.min.z+vol.size.z/2);vol.mesh.scale.copy(vol.size);vol.mesh.updateMatrixWorld();
  return true;
 }
 // Coarse density grid per explosion: how much smoke lies between a puff and the sun, and around it.
 function shading(parts,sun){
  if(parts.length<8){for(const p of parts){p._sh=1;p._ao=1;}return;}
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
  for(const p of parts){if(p.k===KIND.FLAME||p.k===KIND.TRAIL||p.born>p._t)continue;x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);z0=Math.min(z0,p.z);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);z1=Math.max(z1,p.z);}
  // World-anchored cells (power-of-two size, snapped origin), so a puff does not jump between cells as the
  // cloud's bounds change from frame to frame.
  const n=16,cs=2**Math.ceil(Math.log2(Math.max(4,(x1-x0)/(n-1),(y1-y0)/(n-1),(z1-z0)/(n-1)))),grid=new Float32Array(n*n*n);
  x0=Math.floor(x0/cs)*cs;y0=Math.floor(y0/cs)*cs;z0=Math.floor(z0/cs)*cs;
  const idx=(x,y,z)=>{const i=Math.floor((x-x0)/cs),j=Math.floor((y-y0)/cs),k=Math.floor((z-z0)/cs);return i<0||j<0||k<0||i>=n||j>=n||k>=n?-1:(i*n+j)*n+k;};
  for(const p of parts){if(p.k===KIND.FLAME||p.born>p._t)continue;const c=idx(p.x,p.y,p.z);if(c>=0)grid[c]+=p.dens*Math.min(2,(p.size/cs)**2)*.35;}
  for(const p of parts){
   let tau=0;for(let s=1;s<=n;s++){const c=idx(p.x+sun.x*cs*s,p.y+sun.y*cs*s,p.z+sun.z*cs*s);if(c<0)break;tau+=grid[c];}
   const c=idx(p.x,p.y,p.z),sh=Math.exp(-tau*.9),ao=c>=0?Math.exp(-grid[c]*.25):1;
   // and eased over a few frames
   p._sh=p._sh===undefined?sh:p._sh+(sh-p._sh)*.2;p._ao=p._ao===undefined?ao:p._ao+(ao-p._ao)*.2;
  }
 }
 const order=[],puffCentre=new THREE.Vector3();
 function updateBlast(live,cam){
  order.length=0;const lightList=[],sun=light.direction.value,quota=Math.max(300,Math.floor(MAX_PARTS/Math.max(1,live.length)));
  for(const {ev,dist} of live){const st=ev.st;lightList.push({d:dist,v:st.light});
   const parts=st.parts.filter(p=>p.k!==KIND.FLAME&&!(p.born>st.t)&&p.age<p.life);
   for(const p of parts)p._t=st.t;
   const share=parts.filter(p=>blastShare(p,st.nearDetail,st.vol)>.002);if(!share.length)continue;
   shading(parts,sun);
   // every explosion gets its share of the billboards (a near one cannot use them all up)
   const step=Math.max(1,Math.ceil(share.length/quota));
   for(let i=0;i<share.length;i+=step){if(order.length>=MAX_PARTS)break;const p=share[i];p._st=st;order.push(p);}
  }
  lightList.sort((a,b)=>b.v.i/(1+b.d*.01)-a.v.i/(1+a.d*.01));
  for(let i=0;i<MAX_LIGHTS;i++){const l=lightList[i]?.v;if(l)lights[i].set(l.x,l.y,l.z,l.i);else lights[i].set(0,0,0,0);}
  for(const p of order){p._rx=ex(p,p._st);p._ry=ey(p,p._st);p._rz=ez(p,p._st);p._depth=(p._rx-cam.x)*fwd.x+(p._ry-cam.y)*fwd.y+(p._rz-cam.z)*fwd.z;}
  order.sort((a,b)=>b._depth-a._depth);
  let n=0;
  for(const p of order){
   if(p._depth<-p.size)continue;
   const st=p._st,q=atAge(p,st),fade=(1-smoothstep(q.life*.55,q.life,q.age))*Math.min(1,q.age/.15+.15);
   const dens=q.dens*fade*blastShare(q,st.nearDetail,st.vol!==false);if(dens<.01)continue;
   const c=p.cur||p.alb;
   // Flipbook frame: boils quickly while young and hot, then slowly; a random start and mirror per puff.
   const centre=st.renderCap;
   aCloud.setXYZW(n,centre.x,centre.y,centre.z,1/st.S);
   const rot=lerpTick(p,'rot','prevRot',st);
   const frame=(64+p.var*4+rot*10+2*q.age+60*(1-Math.exp(-q.age/6)))%64,mirror=p.var&1?-1:1;
   const heat=lerpTick(p,'heat','prevHeat',st),warm=.35*Math.exp(-q.age/18)+.6*heat;
   aPos.setXYZ(n,p._rx,p._ry,p._rz);
   aA.setXYZW(n,q.size*mirror,rot,Math.min(1,dens),heat);
   aB.setXYZW(n,c[0],c[1],c[2],frame);
   aC.setXYZW(n,p._st.groundAt(p.x,p.z),p._sh??1,warm,p._ao??1);
   const wall=st.env.boxes.length?nearestWall(st.env,puffCentre.set(p._rx,p._ry,p._rz),q.size*.8):null;
   if(wall){
    aW.setXYZW(n,wall[0],wall[1],wall[2],wall[3]);
    aExtent.setXY(n,wall[4],wall[5]);
   }else aW.setXYZW(n,0,0,0,0);
   n++;
  }
  geo.instanceCount=n;for(const a of [aPos,aA,aB,aC,aW,aExtent,aCloud]){a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true;}
  blast.visible=n>0;
 }
 const ready=ev=>ev.ready;
 // Draw one tick behind, blending the last two simulation states: continuous motion at any frame rate.
 const lerpTick=(o,k,pk,st)=>o[pk]===undefined?o[k]:o[pk]+(o[k]-o[pk])*st._a;
 const ex=(o,st)=>lerpTick(o,'x','px',st),ey=(o,st)=>lerpTick(o,'y','py',st),ez=(o,st)=>lerpTick(o,'z','pz',st),es=(o,st)=>lerpTick(o,'size','ps',st);
 const atAge=(p,st)=>{const age=Math.max(0,p.age-st._dtAge);return age===p.age?p:{...p,age,size:es(p,st)};};
 function update(camera,nowMs=performance.now()){
  camera.updateMatrixWorld();const e=camera.matrixWorld.elements;
  fwd.set(-e[8],-e[9],-e[10]).normalize();camRight.value.set(e[0],e[1],e[2]).normalize();camUp.value.set(e[4],e[5],e[6]).normalize();camPos.value.copy(camera.position);
  depthCapture.reset();
  if(!events.size)depthCapture.dispose();
  time.value=nowMs/1000;if(walk)jitterPhase.value=(++frameNo*.6180339887)%1;
  const fog=scene.fog;if(fog){fogColor.value.copy(fog.color);fogDensity.value=fog.density??0;}
  const thermal=thermalOn.value>.5;
  frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  let nf=0,ns=0,budget=18;shakeAmp=0;const cam=camera.position,live=[];
  // The newest explosions catch up first: a late joiner must not wait while old, thin smoke is replayed.
  for(const [id,ev] of [...events].sort((a,b)=>b[1].start-a[1].start)){
   const age=(nowMs-ev.start)/1000,st=ev.st;
   if(age>LIFETIME_S+20||st.done){dispose(ev);events.delete(id);continue;}
   // Catch up within a step budget per frame; show it only once caught up (a late joiner sees it as it is now).
   const dist=Math.hypot(st.C.x-cam.x,st.C.z-cam.z);
   if(dist>VISIBLE_RANGE){for(const m of ev.surf?.meshes||[])m.visible=false;continue;}
   const catchingUp=age-st.t>.4;
   advance(st,age,catchingUp?Math.max(0,budget):32);
   if(catchingUp)budget-=st.lastSteps;
   // The simulation runs on fixed ticks (60 down to 4 per second as the cloud slows); draw everything at the
   // actual time by carrying each parcel along its velocity for the remainder, or the cloud moves in jumps.
   st._a=tickBlend(st,age);st._dtAge=(1-st._a)*(st.lastDt||0);
   if(!ev.ready&&st.t>=age-.25){ev.ready=true;ev.surf=surfaceMeshes(st);}
   if(ev.ready&&ev.stale&&nowMs-(ev.rebuilt||0)>400){ev.stale=false;ev.rebuilt=nowMs;disposeSurface(ev);ev.surf=surfaceMeshes(st);}
   if(!ev.ready)continue;
   // Visible light comes from the pooled scene lights (updateFireLights). In LWIR the receivers carry the
   // heat the fireball left in the ground and the nearest walls: a warm patch that fades over minutes.
   const S=st.S||1,warmth=Math.min(1,st.t/.4)*(.3*Math.exp(-st.t/25)+.08*Math.exp(-st.t/240));
   ev.surf.glow.visible=thermal&&dist<4000&&warmth>.003;ev.surf.glow.material.uniforms.light.value.set(st.light.x,st.light.y,st.light.z,st.light.i);
   ev.surf.glow.material.uniforms.heat.value.set(st.P.x,st.P.z,25*S,warmth);
   for(const m of ev.surf.meshes)if(m!==ev.surf.glow)m.visible=!thermal;
   const arrive=age-dist/340;if(arrive>0&&arrive<2.5)shakeAmp=Math.max(shakeAmp,Math.exp(-arrive/.35)*Math.min(1,60/(dist+20)));
   // Use the same interpolated moving origin for the puffs and the volume.
   st.renderCap??=new THREE.Vector3();
   st.renderCap.lerpVectors(st.capPrev??st.cap,st.cap,st._a);
   st.nearDetail=1-smoothstep(140,480,Math.hypot(st.cap.x-cam.x,st.cap.y-cam.y,st.cap.z-cam.z));
   live.push({ev,dist});
   for(const p of st.parts)if(p.k===KIND.FLAME&&nf<MAX_FLAMES&&p.age<p.life){const i=nf++;fPos.setXYZ(i,ex(p,st),ey(p,st)-p.size*.3,ez(p,st));
    fA.setXYZW(i,p.size*1.15,p.heat,Math.min(1,p.age/.1)*(1-smoothstep(p.life*.6,p.life,p.age)),((p.var*2+p.rot*5)+p.age*26)%32);}
   for(const s of st.sparks)if(s.age>0&&s.heat>0&&ns<MAX_SPARKS){const i=ns++;sPos.setXYZ(i,ex(s,st),ey(s,st),ez(s,st));sV.setXYZW(i,s.vx,s.vy,s.vz,s.heat);}
  }
  // Volumes for the nearest explosions (blast cloud, and the smoke of its fires).
  live.sort((a,b)=>a.dist-b.dist);
  // The ray-marched volumes (costly) go to the explosions that matter most: young, dense and near, not just the
  // nearest (old thin smoke near the camera would take them all). The others draw their smoke as billboards.
  const score=l=>Math.exp(-l.ev.st.t/90)/(1+l.dist/500);
  const chosen=new Set(live.filter(l=>l.dist<3000&&l.ev.st.parts.length).sort((a,b)=>score(b)-score(a)).slice(0,MAX_VOL_EXPLOSIONS).map(l=>l.ev));
  for(const l of live)l.ev.st.vol=chosen.has(l.ev);
  updateBlast(live,cam);
  updateFireLights(live,cam,thermal);
  const want=[];for(const {ev} of live)if(chosen.has(ev))for(let g=0;g<2;g++)want.push({ev,g});
  while(volumes.length<want.length)volumes.push(makeVolume());
  volumes.forEach(v=>{v.mesh.visible=false;});
  want.forEach(({ev,g},i)=>{
   const vol=volumes[i],st=ev.st;
   const parts=st.parts.filter(p=>p.k!==KIND.FLAME&&PLUME.has(p.k)===(g===0)&&!(p.born>st.t)&&p.age<p.life);
   if(parts.length<1)return;
   if(!fillVolume(vol,ev,parts,g===0))return;
   // World-space sort by the moving box centres can swap two overlapping
   // layers on alternate frames. Keep the ground haze in front from below.
   const above=cam.y>st.cap.y;
   vol.mesh.renderOrder=30+((g===0)===above ? .25 : 0);
   // Face and depth policy are chosen at draw time for the actual camera.
   const d=Math.hypot(vol.mesh.position.x-cam.x,vol.mesh.position.y-cam.y,vol.mesh.position.z-cam.z);
   // Step: about diagonal/steps, quantised to quarter octaves with hysteresis (changes rarely).
   const want=Math.max(.35,Math.hypot(vol.size.x,vol.size.y,vol.size.z)/(d>2500?28:d>900?48:84)*1.05);
   const q=2**(Math.ceil(Math.log2(want)*4)/4);
   if(!vol.stepLen||want>vol.stepLen||want<vol.stepLen*.62)vol.stepLen=q;
   vol.u.stepLen.value=vol.stepLen;vol.u.steps.value=64;vol.mesh.visible=true;
  });
  fGeo.instanceCount=nf;for(const a of [fPos,fA]){a.clearUpdateRanges();a.addUpdateRange(0,nf*a.itemSize);a.needsUpdate=true;}
  sGeo.instanceCount=ns;for(const a of [sPos,sV]){a.clearUpdateRanges();a.addUpdateRange(0,ns*a.itemSize);a.needsUpdate=true;}
  // Trails
  let tv=0,ti=0;const P=tPosA.array,T=tTA.array;
  for(const {ev} of live){const st=ev.st;
   for(const d of st.debris){const h=d.hist;if(!h||h.length<2)continue;
    const life=d.burn?2.5:1.6;if(tv/2+h.length>=MAX_TRAIL_PTS)break;
    const first=tv/2;let along=0;
    for(let k=0;k<h.length;k++){const p=h[k],q=h[Math.min(h.length-1,k+1)],o=h[Math.max(0,k-1)];
     const dx=q.x-o.x,dy=q.y-o.y,dz=q.z-o.z,age=Math.min(1,(st.t-p.t)/life);
     tmp.set(cam.x-p.x,cam.y-p.y,cam.z-p.z);let sx=dy*tmp.z-dz*tmp.y,sy=dz*tmp.x-dx*tmp.z,sz=dx*tmp.y-dy*tmp.x;const l=Math.hypot(sx,sy,sz)||1;
     const w=(.035+d.size*.19+age*(.6+d.size))*(k===h.length-1?.4:1);sx*=w/l;sy*=w/l;sz*=w/l;
     if(k>0)along+=Math.hypot(p.x-h[k-1].x,p.y-h[k-1].y,p.z-h[k-1].z);
     for(const sgn of [-1,1]){P[tv*3]=p.x+sx*sgn;P[tv*3+1]=p.y+sy*sgn;P[tv*3+2]=p.z+sz*sgn;T[tv*4]=age;T[tv*4+1]=sgn;T[tv*4+2]=along*.25+d.rx;T[tv*4+3]=p.h*(d.burn?1:.4);tv++;}
     if(k>0){const a=(first+k-1)*2,b=a+2;tIdx[ti++]=a;tIdx[ti++]=a+1;tIdx[ti++]=b;tIdx[ti++]=a+1;tIdx[ti++]=b+1;tIdx[ti++]=b;}
    }
   }
  }
  tGeo.setDrawRange(0,ti);tPosA.clearUpdateRanges();tPosA.addUpdateRange(0,tv*3);tPosA.needsUpdate=true;tTA.clearUpdateRanges();tTA.addUpdateRange(0,tv*4);tTA.needsUpdate=true;
  tGeo.index.clearUpdateRanges();tGeo.index.addUpdateRange(0,ti);tGeo.index.needsUpdate=true;
  // Debris
  const counts=[0,0,0];
  for(const {ev} of live)for(const d of ev.st.debris){if(d.age<=0||ev.st.water&&d.y<0)continue;const k=d.shape%3,dm=debrisMeshes[k];const i=counts[k];if(i>=MAX_DEBRIS)continue;counts[k]++;
   dummy.position.set(ex(d,ev.st),ey(d,ev.st),ez(d,ev.st));dummy.rotation.set(d.rx,d.ry,d.rz);dummy.scale.setScalar(d.size);dummy.updateMatrix();
   dm.m.setMatrixAt(i,dummy.matrix);col.setRGB(d.col[0],d.col[1],d.col[2]);dm.m.setColorAt(i,col);dm.h.array[i]=d.burn?d.heat:d.heat*.4;}
  debrisMeshes.forEach(({m,h},k)=>{m.count=counts[k];m.visible=counts[k]>0;m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;h.needsUpdate=true;});
  flames.visible=nf>0;sparks.visible=ns>0;trails.visible=ti>0;
 }
 // Dust from damaged buildings (destruction.mjs) joins the cloud of the explosion that caused it.
 function dust(id,points){const st=events.get(id)?.st;if(!st)return false;for(const q of points)addDust(st,q.x,q.y,q.z,q);return true;}
 return {sync,setWind,update,dust,get shake(){return shakeAmp;},get count(){return events.size;},
  building,debugList:()=>[...events.values()].map(e=>({t:e.st.t,parts:e.st.parts.length,surface:e.st.hit.surface,ready:e.ready,vol:e.st.vol}))};
}
const smoothstep=(a,b,v)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};
