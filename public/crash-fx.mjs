// Crash explosions in the shared world (simulation: crash-sim.mjs, records: server crash-events.mjs).
// Smoke, dust and fireball are sorted billboards textured with a flipbook rendered offline from a real 3D
// smoke volume (scripts/fx/smoke-flipbook.py): cauliflower lobes on lobes, six-way lit, slowly turning over,
// so each puff shades like a volume (sun, sky, fire from below, light through thin edges) instead of a ball.
// Hot puffs burn with the turbulent temperature baked in the same flipbook. Puffs shade each other through a
// coarse density grid and fade softly into the ground and walls. Flames at the wreck use their own flame
// flipbook; debris pieces leave continuous smoke ribbons; sparks are streaks; fire light falls on ground and
// facades (shadowed by buildings); scorch darkens ground and walls. In LWIR everything writes temperature.
import * as THREE from '/vendor/three.module.js';
import {createExplosion,advance,KIND,LIFETIME_S,nearestWall} from './crash-sim.mjs';

const MAX_PARTS=6500,MAX_SPARKS=900,MAX_DEBRIS=2600,MAX_LIGHTS=4,MAX_OCC=8,MAX_FLAMES=1200,MAX_TRAIL_PTS=9000;
const VISIBLE_RANGE=9000;

const SMOKE_VERT=`
attribute vec3 iPos;attribute vec4 iA;attribute vec4 iB;attribute vec4 iC;attribute vec4 iWall;
uniform vec3 camRight;uniform vec3 camUp;uniform vec3 camPos;
varying vec2 vUv;varying vec3 vWorld;varying vec4 vA;varying vec4 vB;varying vec4 vC;varying vec4 vWall;varying vec3 vSX;varying vec3 vSY;varying float vNear;varying float vMirror;
void main(){
 float cr=cos(iA.y),sr=sin(iA.y),size=abs(iA.x);
 vSX=camRight*cr+camUp*sr;vSY=-camRight*sr+camUp*cr;
 vec3 w=iPos+(vSX*position.x+vSY*position.y)*size;
 vWorld=w;vUv=uv;vA=vec4(size,iA.yzw);vB=iB;vC=iC;vWall=iWall;vMirror=iA.x<0.0?1.0:0.0;
 float d=length(iPos-camPos);vNear=mix(.3,1.0,smoothstep(size*.12,size*.7,d));
 gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
const SMOKE_FRAG=`
uniform sampler2D tA;uniform sampler2D tB;uniform float time;
uniform vec3 sunDir;uniform vec3 sunColor;uniform float sunDirect;uniform float day;uniform vec3 haze;
uniform vec3 camRight;uniform vec3 camUp;uniform vec3 camPos;
uniform vec4 fxLights[${MAX_LIGHTS}];
uniform vec3 fogColor;uniform float fogDensity;
uniform float thermalOn;uniform float thermalAir;
varying vec2 vUv;varying vec3 vWorld;varying vec4 vA;varying vec4 vB;varying vec4 vC;varying vec4 vWall;varying vec3 vSX;varying vec3 vSY;varying float vNear;varying float vMirror;
vec3 fireColor(float h){return vec3(1.0,.12+.75*smoothstep(.12,.95,h),.02+.6*smoothstep(.55,1.0,h))*(.35+4.2*h*h);}
vec2 tileUV(float f,vec2 uv){return (vec2(mod(f,8.0),7.0-floor(f/8.0))+uv)/8.0;}
// Six-way lighting: light arriving from direction d (world), in the sprite's frame.
float six(vec3 d,vec3 toCam,vec4 a,vec4 b){
 float x=dot(d,vSX),y=dot(d,vSY),z=dot(d,toCam);
 float r=vMirror>.5?a.g:a.r,l=vMirror>.5?a.r:a.g;
 return r*max(x,0.0)*max(x,0.0)+l*max(-x,0.0)*max(-x,0.0)+a.b*max(y,0.0)*max(y,0.0)+a.a*max(-y,0.0)*max(-y,0.0)+b.r*max(z,0.0)*max(z,0.0)+b.g*max(-z,0.0)*max(-z,0.0)*1.8;
}
void main(){
 float f0=floor(vB.w),fr=vB.w-f0,f1=mod(f0+1.0,64.0);
 vec2 uv=clamp(vUv,.006,.994);if(vMirror>.5)uv.x=1.0-uv.x;
 vec4 a=mix(texture2D(tA,tileUV(f0,uv)),texture2D(tA,tileUV(f1,uv)),fr);
 vec4 b=mix(texture2D(tB,tileUV(f0,uv)),texture2D(tB,tileUV(f1,uv)),fr);
 float al=b.b*vA.z*vNear;
 // Soft against the ground and the nearest wall.
 al*=smoothstep(0.0,vA.x*.2+.3,vWorld.y-vC.x);
 if(vWall.w>.5)al*=smoothstep(0.0,vA.x*.25+.3,dot(vWorld.xz,vWall.xy)-vWall.z);
 if(al<.004)discard;
 float heat=vA.w,h=clamp(heat*(b.a*1.6-.1),0.0,1.0),hot=heat>0.0?smoothstep(.12,.45,h):0.0;
 if(thermalOn>.5){
  float T=thermalAir+vC.z+hot*heat*6.5;
  float at=al*clamp(.42+.58*max(hot,clamp(vC.z*3.0,0.0,1.0)),0.0,1.0);
  gl_FragColor=vec4(vec3(T)*at,at);return;
 }
 vec3 toCam=normalize(camPos-vWorld);
 float sunL=six(sunDir,toCam,a,b)*mix(.15,1.0,vC.y);
 vec3 skyAmb=haze*(.22+.55*day)+vec3(.004,.005,.008);
 vec3 lit=sunColor*sunDirect*1.6*sunL+skyAmb*(a.b*.6+(a.r+a.g+b.r)*.14)*mix(.5,1.0,vC.w)+haze*.1*a.a*day;
 for(int i=0;i<${MAX_LIGHTS};i++){
  vec4 L=fxLights[i];if(L.w<=0.0)continue;
  vec3 d=L.xyz-vWorld;float r2=dot(d,d);
  lit+=vec3(1.0,.45,.13)*L.w*110.0/(r2+60.0)*(.25+six(d*inversesqrt(r2),toCam,a,b));
 }
 vec3 col=vB.rgb*lit;
 col=col*(1.0-hot*.95)+fireColor(h)*hot*1.15;
 float depth=length(vWorld-camPos);float f=1.0-exp(-fogDensity*fogDensity*depth*depth);
 col=mix(col,fogColor,f);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*al,al);
}`;
const SPARK_VERT=`
attribute vec3 iPos;attribute vec4 iV;
uniform vec3 camPos;varying float vHeat;varying vec2 vUv;
void main(){
 vec3 v=iV.xyz;float sp=length(v)+1e-3;vec3 dir=v/sp;
 vec3 toCam=normalize(camPos-iPos);vec3 side=normalize(cross(dir,toCam));
 float len=.3+sp*.035,wid=.09+.05*iV.w;
 vec3 w=iPos+dir*position.y*len+side*position.x*wid;
 vHeat=iV.w;vUv=uv;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
const SPARK_FRAG=`
uniform float thermalOn;uniform float thermalAir;varying float vHeat;varying vec2 vUv;
void main(){
 float a=(1.0-abs(vUv.x*2.0-1.0))*smoothstep(0.0,.35,vUv.y)*vHeat;
 if(a<.01)discard;
 if(thermalOn>.5){gl_FragColor=vec4(vec3(thermalAir+7.0*vHeat)*a*.8,a*.8);return;}
 vec3 c=vec3(1.0,.55+.4*vHeat,.18+.5*vHeat*vHeat)*(2.0+5.0*vHeat);
 gl_FragColor=vec4(c,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*a,a*.55);
}`;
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
 if(thermalOn>.5){gl_FragColor=vec4(vec3(thermalAir+6.5*tm+.5)*a,a);return;}
 vec3 c=vec3(1.0,.18+.72*tm,.03+.55*tm*tm)*s.r*(1.2+3.2*tm)/max(s.g,.05);
 c=mix(vec3(.03,.025,.02),c,smoothstep(.05,.35,tm));
 gl_FragColor=vec4(c,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*a,a);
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

export function makeCrashFx(scene,{renderer=null,light,groundAt,quality=1,walk=false}){
 const loader=new THREE.TextureLoader();
 const load=(url)=>{const t=loader.load(url);t.colorSpace=THREE.NoColorSpace;t.generateMipmaps=true;t.anisotropy=4;return t;};
 const smokeA=load('/assets/surfaces/fx-smoke6a.png'),smokeB=load('/assets/surfaces/fx-smoke6b.png'),flameTex=load('/assets/surfaces/fx-flames.png'),noise=load('/assets/surfaces/fx-noise.png');noise.wrapS=noise.wrapT=THREE.RepeatWrapping;
 const lights=Array.from({length:MAX_LIGHTS},()=>new THREE.Vector4());
 const common={camRight:{value:new THREE.Vector3()},camUp:{value:new THREE.Vector3()},camPos:{value:new THREE.Vector3()},
  thermalOn:light.thermalOn||{value:0},thermalAir:light.thermalAir||{value:.12}};
 const smokeU={...common,tA:{value:smokeA},tB:{value:smokeB},time:{value:0},sunDir:light.direction,sunColor:light.sunColor,sunDirect:light.direct,day:light.day,haze:light.haze,
  fxLights:{value:lights},fogColor:{value:new THREE.Color()},fogDensity:{value:0}};
 const premul={transparent:true,depthWrite:false,blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor,blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneMinusSrcAlphaFactor};
 const smokeMat=new THREE.ShaderMaterial({uniforms:smokeU,vertexShader:SMOKE_VERT,fragmentShader:SMOKE_FRAG,...premul});
 const quad=new THREE.PlaneGeometry(1,1),geo=new THREE.InstancedBufferGeometry();
 geo.index=quad.index;geo.setAttribute('position',quad.attributes.position);geo.setAttribute('uv',quad.attributes.uv);
 const attr=(name,size,n)=>{const a=new THREE.InstancedBufferAttribute(new Float32Array(n*size),size);a.setUsage(THREE.DynamicDrawUsage);geo.setAttribute(name,a);return a;};
 const aPos=attr('iPos',3,MAX_PARTS),aA=attr('iA',4,MAX_PARTS),aB=attr('iB',4,MAX_PARTS),aC=attr('iC',4,MAX_PARTS),aW=attr('iWall',4,MAX_PARTS);
 geo.instanceCount=0;
 const smoke=new THREE.Mesh(geo,smokeMat);smoke.frustumCulled=false;smoke.renderOrder=30;smoke.name='crash-smoke';scene.add(smoke);
 // Sparks
 const sGeo=new THREE.InstancedBufferGeometry();const sq=new THREE.PlaneGeometry(1,1).translate(0,-.5,0);
 sGeo.index=sq.index;sGeo.setAttribute('position',sq.attributes.position);sGeo.setAttribute('uv',sq.attributes.uv);
 const sPos=new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS*3),3),sV=new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS*4),4);
 sPos.setUsage(THREE.DynamicDrawUsage);sV.setUsage(THREE.DynamicDrawUsage);sGeo.setAttribute('iPos',sPos);sGeo.setAttribute('iV',sV);sGeo.instanceCount=0;
 const sparkMat=new THREE.ShaderMaterial({uniforms:common,vertexShader:SPARK_VERT,fragmentShader:SPARK_FRAG,...premul,side:THREE.DoubleSide});
 const sparks=new THREE.Mesh(sGeo,sparkMat);sparks.frustumCulled=false;sparks.renderOrder=31;sparks.name='crash-sparks';scene.add(sparks);
 // Flames at the wreck: upright billboards playing the flame flipbook.
 const fGeo=new THREE.InstancedBufferGeometry(),fq=new THREE.PlaneGeometry(1,1);fGeo.index=fq.index;fGeo.setAttribute('position',fq.attributes.position);fGeo.setAttribute('uv',fq.attributes.uv);
 const fPos=new THREE.InstancedBufferAttribute(new Float32Array(MAX_FLAMES*3),3),fA=new THREE.InstancedBufferAttribute(new Float32Array(MAX_FLAMES*4),4);
 fPos.setUsage(THREE.DynamicDrawUsage);fA.setUsage(THREE.DynamicDrawUsage);fGeo.setAttribute('iPos',fPos);fGeo.setAttribute('iA',fA);fGeo.instanceCount=0;
 const flameMat=new THREE.ShaderMaterial({uniforms:{flameTex:{value:flameTex},camRight:common.camRight,camPos:common.camPos,thermalOn:common.thermalOn,thermalAir:common.thermalAir},vertexShader:FLAME_VERT,fragmentShader:FLAME_FRAG,...premul,side:THREE.DoubleSide});
 const flames=new THREE.Mesh(fGeo,flameMat);flames.frustumCulled=false;flames.renderOrder=31;flames.name='crash-flames';scene.add(flames);
 // Debris smoke ribbons
 const sunU={sunDir:light.direction,sunColor:light.sunColor,sunDirect:light.direct,day:light.day,haze:light.haze};
 const tGeo=new THREE.BufferGeometry(),tPosA=new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_PTS*2*3),3),tTA=new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_PTS*2*4),4);
 tPosA.setUsage(THREE.DynamicDrawUsage);tTA.setUsage(THREE.DynamicDrawUsage);tGeo.setAttribute('position',tPosA);tGeo.setAttribute('aT',tTA);
 const tIdx=new Uint32Array(MAX_TRAIL_PTS*6);tGeo.setIndex(new THREE.BufferAttribute(tIdx,1));tGeo.index.setUsage(THREE.DynamicDrawUsage);tGeo.setDrawRange(0,0);
 const trailMat=new THREE.ShaderMaterial({uniforms:{noiseTex:{value:noise},...sunU,fogColor:smokeU.fogColor,fogDensity:smokeU.fogDensity,camPos:common.camPos,thermalOn:common.thermalOn,thermalAir:common.thermalAir},vertexShader:TRAIL_VERT,fragmentShader:TRAIL_FRAG,...premul,side:THREE.DoubleSide});
 const trails=new THREE.Mesh(tGeo,trailMat);trails.frustumCulled=false;trails.renderOrder=29;trails.name='crash-trails';scene.add(trails);
 // Debris: lit like the scene (and patched for LWIR by the lighting); burning pieces glow faintly at the core.
 const crashThermal=common.thermalOn,crashAir=common.thermalAir;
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
 function sync(list){
  if(!Array.isArray(list))return;
  const now=performance.now();
  for(const ev of list){
   if(!ev||events.has(ev.id)||!Number.isFinite(ev.age)||ev.age/1000>LIFETIME_S)continue;
   let st;try{st=createExplosion(ev,{groundAt,quality,windAt:()=>wind});}catch(e){console.warn('Crash explosion:',e.message);continue;}
   events.set(ev.id,{st,start:now-ev.age,surf:null,ready:false});
  }
  // Keep the newest few: each one is simulated every frame.
  while(events.size>8){const [id,old]=events.entries().next().value;for(const m of old.surf?.meshes||[]){scene.remove(m);m.geometry.dispose();if(m.material!==scorchMat)m.material.dispose();}events.delete(id);}
 }
 function setWind(w){if(w&&Number.isFinite(w.eastMs)&&Number.isFinite(w.northMs))wind=[w.eastMs,0,-w.northMs];}
 const right=new THREE.Vector3(),up=new THREE.Vector3(),fwd=new THREE.Vector3(),_tmp=new THREE.Vector3();
 const order=[];let shakeAmp=0;
 // Coarse density grid per explosion: how much smoke lies between a puff and the sun, and around it.
 function shading(parts,sun){
  if(parts.length<8){for(const p of parts){p._sh=1;p._ao=1;}return;}
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
  for(const p of parts){if(p.k===KIND.FLAME||p.k===KIND.TRAIL||p.born>p._t)continue;x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);z0=Math.min(z0,p.z);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);z1=Math.max(z1,p.z);}
  const n=14,cs=Math.max(4,(x1-x0)/n,(y1-y0)/n,(z1-z0)/n)*1.0001,grid=new Float32Array(n*n*n);
  const idx=(x,y,z)=>{const i=Math.floor((x-x0)/cs),j=Math.floor((y-y0)/cs),k=Math.floor((z-z0)/cs);return i<0||j<0||k<0||i>=n||j>=n||k>=n?-1:(i*n+j)*n+k;};
  for(const p of parts){if(p.k===KIND.FLAME||p.born>p._t)continue;const c=idx(p.x,p.y,p.z);if(c>=0)grid[c]+=p.dens*Math.min(2,(p.size/cs)**2)*.35;}
  for(const p of parts){
   let tau=0;for(let s=1;s<=n;s++){const c=idx(p.x+sun.x*cs*s,p.y+sun.y*cs*s,p.z+sun.z*cs*s);if(c<0)break;tau+=grid[c];}
   const c=idx(p.x,p.y,p.z);p._sh=Math.exp(-tau*.9);p._ao=c>=0?Math.exp(-grid[c]*.25):1;
  }
 }
 function update(camera,nowMs=performance.now()){
  camera.updateMatrixWorld();const e=camera.matrixWorld.elements;
  right.set(e[0],e[1],e[2]).normalize();up.set(e[4],e[5],e[6]).normalize();fwd.set(-e[8],-e[9],-e[10]).normalize();
  common.camRight.value.copy(right);common.camUp.value.copy(up);common.camPos.value.copy(camera.position);
  smokeU.time.value=nowMs/1000;
  const fog=scene.fog;if(fog){smokeU.fogColor.value.copy(fog.color);smokeU.fogDensity.value=fog.density??0;}
  const thermal=(light.thermalOn?.value??0)>.5;
  order.length=0;let ns=0,nd=0,nf=0;const lightList=[],live=[];shakeAmp=0;let budget=160;
  const cam=camera.position,sun=light.direction.value;
  for(const [id,ev] of events){
   const age=(nowMs-ev.start)/1000,st=ev.st;
   if(age>LIFETIME_S+20||st.done){for(const m of ev.surf?.meshes||[]){scene.remove(m);m.geometry.dispose();if(m.material!==scorchMat)m.material.dispose();}events.delete(id);continue;}
   // Catch up within a step budget per frame; show it only once caught up (a late joiner sees it as it is now).
   const steps0=st.t;advance(st,Math.min(age,st.t+(ev.ready?age:budget*(st.t<4?1/30:st.t<20?.08:st.t<90?.25:.6))));budget-=Math.max(1,(st.t-steps0)*12);
   if(!ev.ready&&st.t>=age-.25){ev.ready=true;ev.surf=surfaceMeshes(st);}
   if(!ev.ready)continue;
   const dist=Math.hypot(st.C.x-cam.x,st.C.z-cam.z);
   ev.surf.glow.visible=!thermal&&dist<2500;ev.surf.glow.material.uniforms.light.value.set(st.light.x,st.light.y,st.light.z,st.light.i);
   for(const m of ev.surf.meshes)if(m!==ev.surf.glow)m.visible=!thermal;
   lightList.push({d:dist,v:st.light});
   // Ground shake for walkers: arrives with the sound of the blast.
   const arrive=age-dist/340;if(arrive>0&&arrive<2.5)shakeAmp=Math.max(shakeAmp,Math.exp(-arrive/.35)*Math.min(1,60/(dist+20)));
   if(dist>VISIBLE_RANGE)continue;
   for(const p of st.parts)p._t=st.t;shading(st.parts,sun);
   for(const p of st.parts){p._st=st;
    if(p.k===KIND.FLAME){if(nf<MAX_FLAMES&&p.age<p.life){const i=nf++;fPos.setXYZ(i,p.x,p.y-p.size*.35,p.z);
      fA.setXYZW(i,p.size*1.15,p.heat,Math.min(1,p.age/.1)*(1-smoothstep(p.life*.6,p.life,p.age)),((p.var*2+p.rot*5)+p.age*26)%32);}continue;}
    if(ns<MAX_PARTS){order.push(p);ns++;}}
   live.push(st);
   for(const s of st.sparks)if(s.age>0&&s.heat>0&&nd<MAX_SPARKS){const i=nd++;sPos.setXYZ(i,s.x,s.y,s.z);sV.setXYZW(i,s.vx,s.vy,s.vz,s.heat);}
  }
  // Fire lights: the brightest nearby.
  lightList.sort((a,b)=>b.v.i/(1+b.d*.01)-a.v.i/(1+a.d*.01));
  for(let i=0;i<MAX_LIGHTS;i++){const l=lightList[i]?.v;if(l)lights[i].set(l.x,l.y,l.z,l.i);else lights[i].set(0,0,0,0);}
  // Back to front.
  for(const p of order)p._depth=(p.x-cam.x)*fwd.x+(p.y-cam.y)*fwd.y+(p.z-cam.z)*fwd.z;
  order.sort((a,b)=>b._depth-a._depth);
  let n=0;
  for(const p of order){
   if(p._depth<-p.size||(p.born!==undefined&&p.born>p._st.t))continue;
   const fade=(1-smoothstep(p.life*.55,p.life,p.age))*Math.min(1,p.age/(p.k===KIND.FLAME?.08:.15)+.15);
   let dens=p.dens*fade;if(p.k===KIND.FIRE||p.k===KIND.SOOT)dens*=1-.55*smoothstep(25,140,p.age);
   if(dens<.01)continue;
   const c=p.cur||p.alb;
   // Flipbook frame: boils quickly while young and hot, then slowly; a random start and mirror per puff.
   const frame=(p.var*4+((p.rot*10)|0)+2*p.age+60*(1-Math.exp(-p.age/6)))%64,mirror=p.var&1?-1:1;
   const warm=p.k===KIND.FIRE||p.k===KIND.SOOT||p.k===KIND.TRAIL?.35*Math.exp(-p.age/18)+.6*p.heat:p.k===KIND.SURGE||p.k===KIND.STEM?.3*Math.exp(-p.age/7):p.k===KIND.SMOKE?.25*Math.exp(-p.age/8):p.k===KIND.FLAME?.9*p.heat:0;
   aPos.setXYZ(n,p.x,p.y,p.z);aA.setXYZW(n,p.size*mirror,p.rot,Math.min(1,dens),p.heat);aB.setXYZW(n,c[0],c[1],c[2],frame);
   aC.setXYZW(n,p._st.groundAt(p.x,p.z),p._sh??1,warm,p._ao??1);
   const wall=p.size>3&&p._st.env.boxes.length?nearestWallCached(p):null;
   if(wall)aW.setXYZW(n,wall[0],wall[1],wall[2],1);else aW.setXYZW(n,0,0,0,0);
   n++;
  }
  geo.instanceCount=n;for(const a of [aPos,aA,aB,aC,aW]){a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true;}
  sGeo.instanceCount=nd;for(const a of [sPos,sV]){a.clearUpdateRanges();a.addUpdateRange(0,nd*a.itemSize);a.needsUpdate=true;}
  fGeo.instanceCount=nf;for(const a of [fPos,fA]){a.clearUpdateRanges();a.addUpdateRange(0,nf*a.itemSize);a.needsUpdate=true;}
  // Trails
  let tv=0,ti=0;const P=tPosA.array,T=tTA.array;
  for(const st of live){
   for(const d of st.debris){const h=d.hist;if(!h||h.length<2)continue;
    const life=d.burn?5:3.5;if(tv/2+h.length>=MAX_TRAIL_PTS)break;
    const first=tv/2;let along=0;
    for(let k=0;k<h.length;k++){const p=h[k],q=h[Math.min(h.length-1,k+1)],o=h[Math.max(0,k-1)];
     const dx=q.x-o.x,dy=q.y-o.y,dz=q.z-o.z,age=Math.min(1,(st.t-p.t)/life);
     _tmp.set(cam.x-p.x,cam.y-p.y,cam.z-p.z);let sx=dy*_tmp.z-dz*_tmp.y,sy=dz*_tmp.x-dx*_tmp.z,sz=dx*_tmp.y-dy*_tmp.x;const l=Math.hypot(sx,sy,sz)||1;
     const w=(.22+d.size*1.1+age*(2.4+d.size*3))*(k===h.length-1?.35:1);sx*=w/l;sy*=w/l;sz*=w/l;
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
  for(const st of live)for(const d of st.debris){if(d.age<=0)continue;const k=d.shape%3,dm=debrisMeshes[k];const i=counts[k];if(i>=MAX_DEBRIS)continue;counts[k]++;
   dummy.position.set(d.x,d.y,d.z);dummy.rotation.set(d.rx,d.ry,d.rz);dummy.scale.setScalar(d.size);dummy.updateMatrix();
   dm.m.setMatrixAt(i,dummy.matrix);col.setRGB(d.col[0],d.col[1],d.col[2]);dm.m.setColorAt(i,col);dm.h.array[i]=d.burn?d.heat:d.heat*.4;}
  debrisMeshes.forEach(({m,h},k)=>{m.count=counts[k];m.visible=counts[k]>0;m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;h.needsUpdate=true;});
  smoke.visible=n>0;sparks.visible=nd>0;flames.visible=nf>0;trails.visible=ti>0;
 }
 function nearestWallCached(p){
  // Walls only move with the particle; refresh every few frames.
  p._wf=(p._wf??0)-1;if(p._wf>0)return p._wall;p._wf=6;
  p._wall=wallPlane(p._st.env,p);return p._wall;
 }
 return {sync,setWind,update,get shake(){return shakeAmp;},get count(){return events.size;},
  debugList:()=>[...events.values()].map(e=>({t:e.st.t,parts:e.st.parts.length,surface:e.st.hit.surface}))};
}
const smoothstep=(a,b,v)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};
function wallPlane(env,p){return nearestWall(env,p,p.size*.6);}
