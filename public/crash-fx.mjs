// Crash explosions in the shared world (simulation: crash-sim.mjs, records: server crash-events.mjs).
// Smoke, dust and fire are drawn as one continuous participating medium, not as puffs: every frame the
// simulation's particles are splatted into a 64³ density volume (flattened into a 2D atlas, one draw), a
// second pass works out how much sunlight and sky light reaches each voxel and how much fire glows near
// it, and the volume is ray-marched with tiling 3D noise eroding its edges into billows and curls. Fire is
// emission from the medium's temperature, broken up by turbulent noise. Buildings, trees and the ground end
// the rays, so the smoke sits behind and around them correctly. Debris trails are continuous ribbons;
// flames at the wreck are small procedural billboards; sparks are streaks. In LWIR all of it writes
// temperature instead of colour.
import * as THREE from '/vendor/three.module.js';
import {createExplosion,advance,KIND,LIFETIME_S} from './crash-sim.mjs';

const GRID=64,TILES=8,ATLAS=GRID*TILES,K_SLICES=30,MAX_SPLAT=2600,MAX_FLAMES=1200,MAX_SPARKS=900,MAX_DEBRIS=2600,MAX_TRAIL_PTS=9000;
const MAX_VOL_EXPLOSIONS=4,MAX_OCC=12,MAX_TREES=16,HF=32,VISIBLE_RANGE=9000,K_EXT=.34;
const VOLUME_KINDS=[new Set([KIND.FIRE,KIND.SOOT,KIND.STEM,KIND.SURGE,KIND.SPRAY,KIND.STEAM]),new Set([KIND.SMOKE])];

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
const MARCH_VERT=`varying vec3 vWorld;void main(){vec4 w=modelMatrix*vec4(position,1.0);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const MARCH_FRAG=`
uniform sampler2D dens;uniform sampler2D lightVol;uniform highp sampler3D noise3;uniform sampler2D hf;
uniform vec3 volMin;uniform vec3 volSize;uniform vec3 camPos;uniform float time;uniform vec3 seedOff;uniform float kExt;uniform float steps;
uniform vec3 sunDir;uniform vec3 sunColor;uniform float sunDirect;uniform float day;uniform vec3 haze;uniform vec3 dustColor;
uniform vec4 fire;uniform vec3 fogColor;uniform float fogDensity;uniform float thermalOn;uniform float thermalAir;uniform float frame;
uniform vec4 occA[${MAX_OCC}];uniform vec4 occB[${MAX_OCC}];uniform vec4 trees[${MAX_TREES}];
varying vec3 vWorld;
${VOL_GLSL}
vec3 fireColor(float h){return vec3(1.0,.12+.75*smoothstep(.12,.95,h),.02+.6*smoothstep(.55,1.0,h))*(.35+4.2*h*h);}
float hgPhase(float c,float g){float g2=g*g;return (1.0-g2)/pow(1.0+g2-2.0*g*c,1.5);}
void main(){
 vec3 ro=camPos,rd=normalize(vWorld-camPos);
 vec3 inv=1.0/(rd+vec3(1e-7));vec3 ta=(volMin-ro)*inv,tb=(volMin+volSize-ro)*inv;
 vec3 tn=min(ta,tb),tx=max(ta,tb);
 float t0=max(max(tn.x,tn.y),max(tn.z,0.0)),t1=min(min(tx.x,tx.y),tx.z);
 // Buildings and tree crowns end the ray.
 for(int i=0;i<${MAX_OCC};i++){
  vec4 A=occA[i],B=occB[i];if(A.z<=0.0)continue;
  vec2 o=ro.xz-A.xy;vec2 lo=vec2(B.x*o.x-B.y*o.y,B.y*o.x+B.x*o.y),ld=vec2(B.x*rd.x-B.y*rd.z,B.y*rd.x+B.x*rd.z);
  vec3 l0=vec3(lo.x,ro.y,lo.y),l1=vec3(ld.x,rd.y,ld.y),bi=1.0/(l1+vec3(1e-7));
  vec3 a3=(vec3(-A.z,B.z,-A.w)-l0)*bi,b3=(vec3(A.z,B.w,A.w)-l0)*bi;
  vec3 n3=min(a3,b3),x3=max(a3,b3);float e=max(max(n3.x,n3.y),n3.z),f=min(min(x3.x,x3.y),x3.z);
  if(e<f&&f>0.0)t1=min(t1,max(e,0.0));
 }
 for(int i=0;i<${MAX_TREES};i++){
  vec4 T=trees[i];if(T.w<=0.0)continue;vec3 oc=ro-T.xyz;float b=dot(oc,rd),c=dot(oc,oc)-T.w*T.w,h=b*b-c;
  if(h>0.0){float th=-b-sqrt(h);if(th>0.0)t1=min(t1,th);}
 }
 if(t1<=t0)discard;
 float n=clamp(ceil((t1-t0)/.35),8.0,steps),dt=(t1-t0)/n;
 float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy+frame*vec2(5.588238,3.31),vec2(.06711056,.00583715))));
 float Tr=1.0,tFirst=-1.0,thermal=0.0;vec3 col=vec3(0.0);
 float c=dot(rd,sunDir),phase=mix(1.0,hgPhase(c,.55),.45);
 vec3 skyAmb=haze*(.22+.55*day)+vec3(.004,.005,.008);
 float far=length(vWorld-camPos);
 for(int i=0;i<64;i++){
  if(float(i)>=n)break;
  float t=t0+(float(i)+jit)*dt;vec3 p=ro+rd*t;
  vec3 u=(p-volMin)/volSize;vec3 v=u*${GRID}.0;
  float g=texture2D(hf,u.xz).r*volSize.y+volMin.y;
  if(p.y<g)break;
  vec4 s=volAt(dens,v);
  if(s.r<.006)continue;
  // Detail: billows (Perlin-Worley), lobes and curls, drifting and boiling slowly.
  vec3 q=p+seedOff;
  float n1=texture(noise3,q*.021+vec3(0.0,-time*.012,0.0)).r;
  float n2=texture(noise3,q*.062+vec3(time*.01,-time*.03,0.0)).g;
  float n3=far<420.0?texture(noise3,q*.19+vec3(0.0,-time*.07,time*.02)).b:.5;
  float detail=n1*.52+n2*.3+n3*.18;
  float d=clamp((s.r-(1.0-detail)*.85)*1.45,0.0,4.0);
  d*=smoothstep(0.0,1.6,p.y-g);
  if(d<=0.0)continue;
  float heat=s.g/s.r,dust=s.b/s.r,pale=s.a/s.r;
  float sig=d*kExt,a=1.0-exp(-sig*dt);
  if(tFirst<0.0&&a>.02)tFirst=t;
  vec4 L=volAt(lightVol,v);
  float sunT=L.r*(.75+.25*exp(-d*.6))+.22*pow(L.r,.3);
  vec3 alb=mix(mix(vec3(.052,.048,.045),vec3(.46,.45,.43),pale),dustColor,dust);
  vec3 lit=sunColor*sunDirect*1.35*sunT*phase+skyAmb*(.25+.75*L.g)+haze*.05;
  float ht=heat*(.55+.9*texture(noise3,q*.11+vec3(0.0,-time*.9,0.0)).a);
  vec3 glow=vec3(1.0,.42,.12)*(L.b*3.2+fire.w*45.0/(dot(fire.xyz-p,fire.xyz-p)+40.0));
  vec3 emis=fireColor(clamp(ht,0.0,1.0))*smoothstep(.16,.55,ht)*1.6;
  col+=Tr*a*(alb*(lit+glow)+emis);
  thermal+=Tr*a*(thermalAir+heat*6.5*smoothstep(.1,.5,ht)+heat*.6+.03*(1.0-dust));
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
uniform sampler2D noiseTex;uniform float time;uniform float thermalOn;uniform float thermalAir;
varying vec2 vUv;varying vec4 vA;
vec3 fireColor(float h){return vec3(1.0,.12+.75*smoothstep(.12,.95,h),.02+.6*smoothstep(.55,1.0,h))*(.35+4.2*h*h);}
void main(){
 vec2 uv=vUv;float seed=vA.w;
 float n=texture2D(noiseTex,vec2(uv.x*.6+seed,uv.y*.5-time*1.4)).r*.6+texture2D(noiseTex,vec2(uv.x*1.3-seed,uv.y*1.1-time*2.3)).g*.4;
 float x=(uv.x-.5)*2.0+(n-.5)*.8*uv.y;
 float shape=(1.0-x*x)*(1.0-uv.y*uv.y*.9)-uv.y*.55+n*.55-.25;
 float a=smoothstep(0.0,.25,shape)*vA.z;
 if(a<.01)discard;
 float h=clamp(shape*1.6*vA.y,0.0,1.0);
 if(thermalOn>.5){gl_FragColor=vec4(vec3(thermalAir+6.0*h+1.0)*a,a);return;}
 vec3 c=fireColor(h)*1.4+vec3(.02)*(1.0-h);
 gl_FragColor=vec4(c,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*a,a*mix(.35,.85,1.0-h));
}`;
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
 float a=edge*smoothstep(.25,.75,n+.25-age*.35)*(1.0-age)*(1.0-age)*.85;
 if(a<.01)discard;
 if(thermalOn>.5){gl_FragColor=vec4(vec3(thermalAir+heat*4.0*(1.0-age)+.1)*a,a);return;}
 vec3 alb=mix(vec3(.06,.056,.052),vec3(.35,.34,.33),smoothstep(.1,.9,age));
 vec3 skyAmb=haze*(.22+.55*day);
 vec3 col=alb*(sunColor*sunDirect*1.2*(.55+.45*side*side)+skyAmb);
 col+=vec3(1.0,.35,.06)*heat*heat*smoothstep(.12,0.0,age)*6.0;
 float d=length(vWorld-camPos);float f=1.0-exp(-fogDensity*fogDensity*d*d);col=mix(col,fogColor,f);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*a,a);
}`;
// Fire light on the ground and facades around the blast; buildings between the fire and a point shadow it.
const GLOW_VERT=`varying vec3 vWorld;varying vec3 vN;void main(){vec4 w=modelMatrix*vec4(position,1.0);vWorld=w.xyz;vN=normal;gl_Position=projectionMatrix*viewMatrix*w;}`;
const GLOW_FRAG=`
uniform vec4 light;uniform vec4 occA[${MAX_OCC}];uniform vec4 occB[${MAX_OCC}];uniform float albedo;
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
 float e=light.w*90.0/(r2+60.0)*ndl*albedo;
 if(e<.002)discard;
 e*=1.0-shadowed(vWorld+vN*.2,light.xyz);
 gl_FragColor=vec4(vec3(1.0,.45,.13)*e,1.0);
 #include <colorspace_fragment>
}`;
const SCORCH_FRAG=`varying vec4 vColor;void main(){gl_FragColor=vec4(mix(vec3(1.0),vColor.rgb,vColor.a),1.0);}`;
const SCORCH_VERT=`attribute vec4 color;varying vec4 vColor;void main(){vColor=color;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.0);}`;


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
 const tex3=(data,n)=>{const t=new THREE.Data3DTexture(data,n,n,n);t.format=THREE.RGBAFormat;t.type=THREE.UnsignedByteType;t.minFilter=t.magFilter=THREE.LinearFilter;
  t.wrapS=t.wrapT=t.wrapR=THREE.RepeatWrapping;t.unpackAlignment=1;t.needsUpdate=true;return t;};
 const noise3={value:tex3(new Uint8Array([128,128,128,128]),1)};
 fetch('/assets/surfaces/fx-noise3d.bin').then(r=>r.ok?r.arrayBuffer():Promise.reject(Error('HTTP '+r.status))).then(buf=>{noise3.value=tex3(new Uint8Array(buf),64);})
  .catch(e=>console.warn('Crash smoke detail noise:',e.message));
 const thermalOn=light.thermalOn||{value:0},thermalAir=light.thermalAir||{value:.12};
 const fogColor={value:new THREE.Color()},fogDensity={value:0},camPos={value:new THREE.Vector3()},camRight={value:new THREE.Vector3()},time={value:0},frame={value:0};
 const premul={transparent:true,depthWrite:false,blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor,blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneMinusSrcAlphaFactor};
 const sunU={sunDir:light.direction,sunColor:light.sunColor,sunDirect:light.direct,day:light.day,haze:light.haze};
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
 const boxGeo=new THREE.BoxGeometry(1,1,1);
 function makeVolume(){
  const densRT=new THREE.WebGLRenderTarget(ATLAS,ATLAS,rtOpts),lightRT=new THREE.WebGLRenderTarget(ATLAS,ATLAS,rtOpts);
  const hfData=new Uint16Array(HF*HF),hfTex=new THREE.DataTexture(hfData,HF,HF,THREE.RedFormat,THREE.HalfFloatType);hfTex.minFilter=hfTex.magFilter=THREE.LinearFilter;hfTex.needsUpdate=true;
  const u={dens:{value:densRT.texture},lightVol:{value:lightRT.texture},noise3,hf:{value:hfTex},volMin:{value:new THREE.Vector3()},volSize:{value:new THREE.Vector3(1,1,1)},
   camPos,time,frame,seedOff:{value:new THREE.Vector3()},kExt:{value:K_EXT},steps:{value:56},...sunU,dustColor:{value:new THREE.Color()},fire:{value:new THREE.Vector4()},
   fogColor,fogDensity,thermalOn,thermalAir,occA:{value:Array.from({length:MAX_OCC},()=>new THREE.Vector4())},occB:{value:Array.from({length:MAX_OCC},()=>new THREE.Vector4())},
   trees:{value:Array.from({length:MAX_TREES},()=>new THREE.Vector4())}};
  const mat=new THREE.ShaderMaterial({uniforms:u,vertexShader:MARCH_VERT,fragmentShader:MARCH_FRAG,...premul});
  const mesh=new THREE.Mesh(boxGeo,mat);mesh.frustumCulled=false;mesh.renderOrder=30;mesh.name='crash-volume';mesh.visible=false;scene.add(mesh);
  return {densRT,lightRT,hfData,hfTex,u,mat,mesh,vs:null,min:new THREE.Vector3(),size:new THREE.Vector3(),owner:null,count:0};
 }
 const volumes=[];
 // Flames
 const fGeo=new THREE.InstancedBufferGeometry(),fq=new THREE.PlaneGeometry(1,1);fGeo.index=fq.index;fGeo.setAttribute('position',fq.attributes.position);fGeo.setAttribute('uv',fq.attributes.uv);
 const fPos=new THREE.InstancedBufferAttribute(new Float32Array(MAX_FLAMES*3),3),fA=new THREE.InstancedBufferAttribute(new Float32Array(MAX_FLAMES*4),4);
 fPos.setUsage(THREE.DynamicDrawUsage);fA.setUsage(THREE.DynamicDrawUsage);fGeo.setAttribute('iPos',fPos);fGeo.setAttribute('iA',fA);fGeo.instanceCount=0;
 const flameMat=new THREE.ShaderMaterial({uniforms:{noiseTex:{value:noise},time,camRight,camPos,thermalOn,thermalAir},vertexShader:FLAME_VERT,fragmentShader:FLAME_FRAG,...premul,side:THREE.DoubleSide});
 const flames=new THREE.Mesh(fGeo,flameMat);flames.frustumCulled=false;flames.renderOrder=31;flames.name='crash-flames';scene.add(flames);
 // Sparks
 const sGeo=new THREE.InstancedBufferGeometry(),sq=new THREE.PlaneGeometry(1,1).translate(0,-.5,0);
 sGeo.index=sq.index;sGeo.setAttribute('position',sq.attributes.position);sGeo.setAttribute('uv',sq.attributes.uv);
 const sPos=new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS*3),3),sV=new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS*4),4);
 sPos.setUsage(THREE.DynamicDrawUsage);sV.setUsage(THREE.DynamicDrawUsage);sGeo.setAttribute('iPos',sPos);sGeo.setAttribute('iV',sV);sGeo.instanceCount=0;
 const sparkMat=new THREE.ShaderMaterial({uniforms:{camPos,thermalOn,thermalAir},vertexShader:SPARK_VERT,fragmentShader:SPARK_FRAG,...premul,side:THREE.DoubleSide});
 const sparks=new THREE.Mesh(sGeo,sparkMat);sparks.frustumCulled=false;sparks.renderOrder=32;sparks.name='crash-sparks';scene.add(sparks);
 // Trails
 const tGeo=new THREE.BufferGeometry(),tPosA=new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_PTS*2*3),3),tTA=new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_PTS*2*4),4);
 tPosA.setUsage(THREE.DynamicDrawUsage);tTA.setUsage(THREE.DynamicDrawUsage);tGeo.setAttribute('position',tPosA);tGeo.setAttribute('aT',tTA);
 const tIdx=new Uint32Array(MAX_TRAIL_PTS*6);tGeo.setIndex(new THREE.BufferAttribute(tIdx,1));tGeo.index.setUsage(THREE.DynamicDrawUsage);tGeo.setDrawRange(0,0);
 const trailMat=new THREE.ShaderMaterial({uniforms:{noiseTex:{value:noise},...sunU,fogColor,fogDensity,camPos,thermalOn,thermalAir},vertexShader:TRAIL_VERT,fragmentShader:TRAIL_FRAG,...premul,side:THREE.DoubleSide});
 const trails=new THREE.Mesh(tGeo,trailMat);trails.frustumCulled=false;trails.renderOrder=29;trails.name='crash-trails';scene.add(trails);
 // Debris: lit like the scene (and patched for LWIR by the lighting); burning pieces glow faintly at the core.
 const crashThermal=thermalOn,crashAir=thermalAir;
 const debrisMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.92,metalness:0});
 debrisMat.onBeforeCompile=sh=>{sh.uniforms.crashThermal=crashThermal;sh.uniforms.crashAir=crashAir;
  sh.vertexShader='attribute float iHeat;varying float vCrashHeat;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vCrashHeat=iHeat;');
  sh.fragmentShader='uniform float crashThermal;uniform float crashAir;varying float vCrashHeat;\n'+sh.fragmentShader
   .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=vec3(1.0,.3,.05)*pow(vCrashHeat,3.0)*1.2;')
   .replace('#include <opaque_fragment>','#include <opaque_fragment>\n if(crashThermal>.5)gl_FragColor.rgb=max(gl_FragColor.rgb,vec3(crashAir+vCrashHeat*4.5));');};
 debrisMat.customProgramCacheKey=()=>'crash-debris-v2';
 const debrisMeshes=debrisGeometries().map((g,i)=>{const h=new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS),1);h.setUsage(THREE.DynamicDrawUsage);g.setAttribute('iHeat',h);
  const m=new THREE.InstancedMesh(g,debrisMat,MAX_DEBRIS);m.count=0;m.frustumCulled=false;m.name='crash-debris-'+i;m.castShadow=true;
  m.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS*3),3);m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(m);return {m,h};});
 const scorchMat=new THREE.ShaderMaterial({vertexShader:SCORCH_VERT,fragmentShader:SCORCH_FRAG,transparent:true,depthWrite:false,blending:THREE.CustomBlending,
  blendSrc:THREE.ZeroFactor,blendDst:THREE.SrcColorFactor,blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-6});
 const glowBase={toneMapped:false,vertexShader:GLOW_VERT,fragmentShader:GLOW_FRAG,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-8};

 const events=new Map();let wind=[0,0,0];
 const dummy=new THREE.Object3D(),col=new THREE.Color();
 function surfaceMeshes(st){
  // Scorch: blackened ground (or roof) around the impact, soot on facades within reach; fire-light receivers.
  const S=st.S,P=st.hit.surface==='wall'?{x:st.P.x+st.N[0]*3,z:st.P.z+st.N[2]*3}:st.P,R0=(st.water?0:7.5*S),R1=55*S;
  const sc=[],scC=[],gl=[],glN=[],R=st.seedR;
  const ground=(r,cell,out,cols,nrm,lift)=>{const n=Math.ceil(r*2/cell);
   for(let j=0;j<n;j++)for(let i=0;i<n;i++){const q=[[i,j],[i+1,j],[i+1,j+1],[i,j],[i+1,j+1],[i,j+1]];
    for(const [a,b] of q){const x=P.x-r+a*cell,z=P.z-r+b*cell,y=groundAt(x,z)+lift;out.push(x,y,z);
     if(cols){const d=Math.hypot(x-P.x,z-P.z)/r,ns=Math.sin(x*1.7+z*.9)*.5+Math.sin(x*.43-z*.61+st.ev.seed)*.5;
      const k=Math.max(0,Math.min(1,(1-d)*1.5+ns*.35-.1));cols.push(.16,.14,.12,k*.92);}
     if(nrm){const e=1,hx=groundAt(x+e,z)-groundAt(x-e,z),hz=groundAt(x,z+e)-groundAt(x,z-e),l=Math.hypot(hx,2,hz);nrm.push(-hx/l,2/l,-hz/l);}}}};
  if(R0>0&&st.hit.surface!=='roof')ground(R0,1.2,sc,scC,null,.06);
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
       const du=Math.abs(cu-u)/w,dy=(yy-h0)/(h1-h0),k=Math.max(0,(1-du*du)*(1-dy*.85)-dist/(14*S))*(.75+.25*Math.sin(cu*2.1+yy*.7));scC.push(.12,.11,.1,Math.min(.9,k*1.3));}}}}
   }
   if(st.hit.surface==='roof'&&st.hit.box===b){const r=6*S,cell=1.5,n=Math.ceil(2*r/cell);
    for(let j=0;j<n;j++)for(let i=0;i<n;i++)for(const [a,c] of [[i,j],[i+1,j],[i+1,j+1],[i,j],[i+1,j+1],[i,j+1]]){
     let x=P.x-r+a*cell,z=P.z-r+c*cell;const dx=x-b.cx,dz=z-b.cz,lx=Math.max(-b.hx,Math.min(b.hx,b.c*dx-b.s*dz)),lz=Math.max(-b.hz,Math.min(b.hz,b.s*dx+b.c*dz));
     x=b.cx+b.c*lx+b.s*lz;z=b.cz-b.s*lx+b.c*lz;sc.push(x,b.y1+.08,z);const d=Math.hypot(x-P.x,z-P.z)/r;scC.push(.14,.12,.1,Math.max(0,1-d)*.9);}}
  }
  void R;
  const out=[];
  if(sc.length){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(sc,3));g.setAttribute('color',new THREE.Float32BufferAttribute(scC,4));
   const m=new THREE.Mesh(g,scorchMat);m.renderOrder=5;m.frustumCulled=false;m.name='crash-scorch';scene.add(m);out.push(m);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(gl,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(glN,3));
  const occ=st.env.boxes.map(b=>({b,d:Math.hypot(b.cx-st.C.x,b.cz-st.C.z)})).sort((a,b)=>a.d-b.d).slice(0,MAX_OCC);
  const occA=Array.from({length:MAX_OCC},(_,i)=>{const o=occ[i]?.b;return o?new THREE.Vector4(o.cx,o.cz,o.hx,o.hz):new THREE.Vector4(0,0,0,0);});
  // occB.xy rotate into the box frame as in crash-sim: local = (c·dx − s·dz, s·dx + c·dz).
  const occB=Array.from({length:MAX_OCC},(_,i)=>{const o=occ[i]?.b;return o?new THREE.Vector4(o.c,o.s,o.y0,o.y1):new THREE.Vector4();});
  const glowMat=new THREE.ShaderMaterial({...glowBase,uniforms:{light:{value:new THREE.Vector4()},occA:{value:occA},occB:{value:occB},albedo:{value:.3}}});
  const glow=new THREE.Mesh(g,glowMat);glow.renderOrder=6;glow.frustumCulled=false;glow.name='crash-glow';scene.add(glow);out.push(glow);
  return {meshes:out,glow};
 }

 function dispose(ev){for(const m of ev.surf?.meshes||[]){scene.remove(m);m.geometry.dispose();if(m.material!==scorchMat)m.material.dispose();}for(const v of volumes)if(v.owner===ev)v.owner=null;}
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
 function setWind(w){if(w&&Number.isFinite(w.eastMs)&&Number.isFinite(w.northMs))wind=[w.eastMs,0,-w.northMs];}
 const fwd=new THREE.Vector3(),tmp=new THREE.Vector3();let shakeAmp=0;
 const lum=c=>c[0]*.3+c[1]*.55+c[2]*.15;
 // Splat one group of particles into a volume and light it.
 function fillVolume(vol,st,parts,dustColor){
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity,n=0;
  for(const p of parts){const r=p.size*.62;x0=Math.min(x0,p.x-r);y0=Math.min(y0,p.y-r);z0=Math.min(z0,p.z-r);x1=Math.max(x1,p.x+r);y1=Math.max(y1,p.y+r);z1=Math.max(z1,p.z+r);}
  // Voxel size in 25 cm steps and an aligned origin: the grid does not swim as the cloud grows.
  const vs=[x1-x0,y1-y0,z1-z0].map(e=>Math.max(.25,Math.ceil(Math.max(e,6)/GRID/.25)*.25));
  const min=[Math.floor(x0/vs[0])*vs[0],Math.floor(y0/vs[1])*vs[1],Math.floor(z0/vs[2])*vs[2]];
  vol.min.set(...min);vol.size.set(vs[0]*GRID,vs[1]*GRID,vs[2]*GRID);
  if(vol.size.x<x1-min[0])vol.size.x+=vs[0]*2;if(vol.size.y<y1-min[1])vol.size.y+=vs[1]*2;if(vol.size.z<z1-min[2])vol.size.z+=vs[2]*2;
  for(const p of parts){
   if(n>=MAX_SPLAT)break;
   const fade=(1-smoothstep(p.life*.55,p.life,p.age))*Math.min(1,p.age/.12+.2);
   let dens=p.dens*fade;if(p.k===KIND.FIRE||p.k===KIND.SOOT)dens*=1-.6*smoothstep(25,150,p.age);
   if(dens<.01)continue;
   const dust=p.k===KIND.STEM||p.k===KIND.SURGE||p.k===KIND.SPRAY||p.k===KIND.STEAM?1:0;
   const pale=dust?0:Math.max(0,Math.min(1,(lum(p.cur||p.alb)-.05)/.4));
   pA.setXYZW(n,p.x,p.y,p.z,p.size);pB.setXYZW(n,dens,p.heat,dust,pale);n++;
  }
  vol.count=n;
  for(const a of [pA,pB]){a.clearUpdateRanges();a.addUpdateRange(0,n*4);a.needsUpdate=true;}
  splatGeo.instanceCount=n*K_SLICES;splatU.volMin.value.copy(vol.min);splatU.volSize.value.copy(vol.size);
  const prevTarget=renderer.getRenderTarget(),prevClear=renderer.getClearColor(new THREE.Color()),prevAlpha=renderer.getClearAlpha(),prevAuto=renderer.autoClear;
  renderer.autoClear=false;renderer.setClearColor(0x000000,0);
  renderer.setRenderTarget(vol.densRT);renderer.clear(true,false,false);if(n)renderer.render(splatScene,ortho);
  lightU.dens.value=vol.densRT.texture;lightU.volSize.value.copy(vol.size);
  renderer.setRenderTarget(vol.lightRT);renderer.render(lightScene,ortho);
  renderer.setRenderTarget(prevTarget);renderer.setClearColor(prevClear,prevAlpha);renderer.autoClear=prevAuto;
  // Ground under the volume (relative height), the buildings and crowns that end the rays.
  for(let j=0;j<HF;j++)for(let i=0;i<HF;i++){const x=vol.min.x+(i+.5)/HF*vol.size.x,z=vol.min.z+(j+.5)/HF*vol.size.z;
   vol.hfData[j*HF+i]=THREE.DataUtils.toHalfFloat(Math.max(-1,Math.min(2,(st.groundAt(x,z)-vol.min.y)/vol.size.y)));}
  vol.hfTex.needsUpdate=true;
  const u=vol.u;u.volMin.value.copy(vol.min);u.volSize.value.copy(vol.size);u.dustColor.value.setRGB(...dustColor);
  u.fire.value.set(st.light.x,st.light.y,st.light.z,st.light.i);u.seedOff.value.set((st.ev.seed%997)*1.37,(st.ev.seed%389)*.71,(st.ev.seed%613)*1.13);
  const c={x:vol.min.x+vol.size.x/2,z:vol.min.z+vol.size.z/2};
  const occ=st.env.boxes.map(b=>({b,d:Math.hypot(b.cx-c.x,b.cz-c.z)})).sort((a,b)=>a.d-b.d);
  for(let i=0;i<MAX_OCC;i++){const o=occ[i]?.b;if(o){u.occA.value[i].set(o.cx,o.cz,o.hx,o.hz);u.occB.value[i].set(o.c,o.s,o.y0,o.y1);}else u.occA.value[i].set(0,0,0,0);}
  const tr=st.env.trees.map(t=>({t,d:Math.hypot(t.x-c.x,t.z-c.z)})).sort((a,b)=>a.d-b.d);
  for(let i=0;i<MAX_TREES;i++){const t=tr[i]?.t;if(t)u.trees.value[i].set(t.x,t.cy,t.z,t.r*.8);else u.trees.value[i].set(0,0,0,0);}
  vol.mesh.position.set(vol.min.x+vol.size.x/2,vol.min.y+vol.size.y/2,vol.min.z+vol.size.z/2);vol.mesh.scale.copy(vol.size);vol.mesh.updateMatrixWorld();
 }
 function update(camera,nowMs=performance.now()){
  camera.updateMatrixWorld();const e=camera.matrixWorld.elements;
  fwd.set(-e[8],-e[9],-e[10]).normalize();camRight.value.set(e[0],e[1],e[2]).normalize();camPos.value.copy(camera.position);
  time.value=nowMs/1000;frame.value=(frame.value+1)%64;
  const fog=scene.fog;if(fog){fogColor.value.copy(fog.color);fogDensity.value=fog.density??0;}
  const thermal=thermalOn.value>.5;
  let nf=0,ns=0,budget=160;shakeAmp=0;const cam=camera.position,live=[];
  for(const [id,ev] of events){
   const age=(nowMs-ev.start)/1000,st=ev.st;
   if(age>LIFETIME_S+20||st.done){dispose(ev);events.delete(id);continue;}
   // Catch up within a step budget per frame; show it only once caught up (a late joiner sees it as it is now).
   const t0=st.t;advance(st,Math.min(age,st.t+(ev.ready?age:budget*(st.t<4?1/30:st.t<20?.08:st.t<90?.25:.6))));budget-=Math.max(1,(st.t-t0)*12);
   if(!ev.ready&&st.t>=age-.25){ev.ready=true;ev.surf=surfaceMeshes(st);}
   if(!ev.ready)continue;
   const dist=Math.hypot(st.C.x-cam.x,st.C.z-cam.z);
   ev.surf.glow.visible=!thermal&&dist<2500;ev.surf.glow.material.uniforms.light.value.set(st.light.x,st.light.y,st.light.z,st.light.i);
   for(const m of ev.surf.meshes)if(m!==ev.surf.glow)m.visible=!thermal;
   const arrive=age-dist/340;if(arrive>0&&arrive<2.5)shakeAmp=Math.max(shakeAmp,Math.exp(-arrive/.35)*Math.min(1,60/(dist+20)));
   if(dist>VISIBLE_RANGE)continue;
   live.push({ev,dist});
   for(const p of st.parts)if(p.k===KIND.FLAME&&nf<MAX_FLAMES&&p.age<p.life){const i=nf++;fPos.setXYZ(i,p.x,p.y-p.size*.3,p.z);
    fA.setXYZW(i,p.size,p.heat,Math.min(1,p.age/.1)*(1-smoothstep(p.life*.6,p.life,p.age)),(p.var*.137)%1);}
   for(const s of st.sparks)if(s.age>0&&s.heat>0&&ns<MAX_SPARKS){const i=ns++;sPos.setXYZ(i,s.x,s.y,s.z);sV.setXYZW(i,s.vx,s.vy,s.vz,s.heat);}
  }
  // Volumes for the nearest explosions (blast cloud, and the smoke of its fires).
  live.sort((a,b)=>a.dist-b.dist);
  const want=[];for(const {ev} of live.slice(0,MAX_VOL_EXPLOSIONS))for(let g=0;g<2;g++)want.push({ev,g});
  while(volumes.length<want.length)volumes.push(makeVolume());
  volumes.forEach(v=>{v.mesh.visible=false;});
  want.forEach(({ev,g},i)=>{
   const vol=volumes[i],st=ev.st,kinds=VOLUME_KINDS[g];
   const parts=st.parts.filter(p=>kinds.has(p.k)&&!(p.born>st.t)&&p.age<p.life);
   if(parts.length<1)return;
   fillVolume(vol,st,parts,st.dustC);
   if(!vol.count)return;
   // Inside the box the front faces are behind the eye: draw the back faces and test nothing (rays still stop at buildings and ground).
   const m=.6,inside=cam.x>vol.min.x-m&&cam.x<vol.min.x+vol.size.x+m&&cam.y>vol.min.y-m&&cam.y<vol.min.y+vol.size.y+m&&cam.z>vol.min.z-m&&cam.z<vol.min.z+vol.size.z+m;
   const side=inside?THREE.BackSide:THREE.FrontSide;if(vol.mat.side!==side){vol.mat.side=side;vol.mat.depthTest=!inside;vol.mat.needsUpdate=true;}
   const d=Math.hypot(vol.mesh.position.x-cam.x,vol.mesh.position.y-cam.y,vol.mesh.position.z-cam.z);
   vol.u.steps.value=d>2500?24:d>900?40:56;vol.mesh.visible=true;
  });
  fGeo.instanceCount=nf;for(const a of [fPos,fA]){a.clearUpdateRanges();a.addUpdateRange(0,nf*a.itemSize);a.needsUpdate=true;}
  sGeo.instanceCount=ns;for(const a of [sPos,sV]){a.clearUpdateRanges();a.addUpdateRange(0,ns*a.itemSize);a.needsUpdate=true;}
  // Trails
  let tv=0,ti=0;const P=tPosA.array,T=tTA.array;
  for(const {ev} of live){const st=ev.st;
   for(const d of st.debris){const h=d.hist;if(!h||h.length<2)continue;
    const life=d.burn?5:3.5;if(tv/2+h.length>=MAX_TRAIL_PTS)break;
    const first=tv/2;let along=0;
    for(let k=0;k<h.length;k++){const p=h[k],q=h[Math.min(h.length-1,k+1)],o=h[Math.max(0,k-1)];
     const dx=q.x-o.x,dy=q.y-o.y,dz=q.z-o.z,age=Math.min(1,(st.t-p.t)/life);
     tmp.set(cam.x-p.x,cam.y-p.y,cam.z-p.z);let sx=dy*tmp.z-dz*tmp.y,sy=dz*tmp.x-dx*tmp.z,sz=dx*tmp.y-dy*tmp.x;const l=Math.hypot(sx,sy,sz)||1;
     const w=(.12+d.size*.6+age*(1.4+d.size*2))*(k===h.length-1?.4:1);sx*=w/l;sy*=w/l;sz*=w/l;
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
  for(const {ev} of live)for(const d of ev.st.debris){if(d.age<=0)continue;const k=d.shape%3,dm=debrisMeshes[k];const i=counts[k];if(i>=MAX_DEBRIS)continue;counts[k]++;
   dummy.position.set(d.x,d.y,d.z);dummy.rotation.set(d.rx,d.ry,d.rz);dummy.scale.setScalar(d.size);dummy.updateMatrix();
   dm.m.setMatrixAt(i,dummy.matrix);col.setRGB(d.col[0],d.col[1],d.col[2]);dm.m.setColorAt(i,col);dm.h.array[i]=d.burn?d.heat:d.heat*.4;}
  debrisMeshes.forEach(({m,h},k)=>{m.count=counts[k];m.visible=counts[k]>0;m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;h.needsUpdate=true;});
  flames.visible=nf>0;sparks.visible=ns>0;trails.visible=ti>0;
 }
 return {sync,setWind,update,get shake(){return shakeAmp;},get count(){return events.size;},
  debugList:()=>[...events.values()].map(e=>({t:e.st.t,parts:e.st.parts.length,surface:e.st.hit.surface,ready:e.ready}))};
}
const smoothstep=(a,b,v)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};
