// Crash explosions in the shared world (simulation: crash-sim.mjs, records: server crash-events.mjs).
// Drawn as lit, sorted smoke/fire billboards (sun- and fire-lit, self-shadowed through a coarse density grid,
// soft against the ground and nearby walls), debris chunks, spark streaks, fire light thrown on the ground
// and facades (shadowed by buildings), and scorch marks. In LWIR the same particles write temperature.
import * as THREE from '/vendor/three.module.js';
import {createExplosion,advance,KIND,LIFETIME_S,nearestWall} from './crash-sim.mjs';

const MAX_PARTS=6500,MAX_SPARKS=900,MAX_DEBRIS=1400,MAX_LIGHTS=4,MAX_OCC=8;
const VISIBLE_RANGE=9000;

const SMOKE_VERT=`
attribute vec3 iPos;attribute vec4 iA;attribute vec4 iB;attribute vec4 iC;attribute vec4 iWall;
uniform vec3 camRight;uniform vec3 camUp;uniform vec3 camPos;
varying vec2 vUv;varying vec3 vWorld;varying vec4 vA;varying vec4 vB;varying vec4 vC;varying vec4 vWall;varying vec3 vSX;varying vec3 vSY;varying float vNear;
void main(){
 float cr=cos(iA.y),sr=sin(iA.y);
 vSX=camRight*cr+camUp*sr;vSY=-camRight*sr+camUp*cr;
 vec3 w=iPos+(vSX*position.x+vSY*position.y)*iA.x;
 vWorld=w;vUv=uv;vA=iA;vB=iB;vC=iC;vWall=iWall;
 float d=length(iPos-camPos);vNear=mix(.3,1.0,smoothstep(iA.x*.12,iA.x*.7,d));
 gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
const SMOKE_FRAG=`
uniform sampler2D atlas;uniform sampler2D noiseTex;uniform float time;
uniform vec3 sunDir;uniform vec3 sunColor;uniform float sunDirect;uniform float day;uniform vec3 haze;
uniform vec3 camRight;uniform vec3 camUp;uniform vec3 camPos;
uniform vec4 fxLights[${MAX_LIGHTS}];
uniform vec3 fogColor;uniform float fogDensity;
uniform float thermalOn;uniform float thermalAir;
varying vec2 vUv;varying vec3 vWorld;varying vec4 vA;varying vec4 vB;varying vec4 vC;varying vec4 vWall;varying vec3 vSX;varying vec3 vSY;varying float vNear;
vec3 fireColor(float h){return vec3(1.0,.12+.75*smoothstep(.12,.95,h),.02+.6*smoothstep(.55,1.0,h))*(.35+4.2*h*h);}
void main(){
 float variant=mod(vB.w,16.0),kind=floor(vB.w/16.0);
 vec2 cell=vec2(mod(variant,4.0),floor(variant/4.0));
 vec2 nz=texture2D(noiseTex,vUv*.45+vec2(time*.021,time*.013)+variant*.17).rg-.5;
 vec2 uv=clamp(vUv+nz*(.05+.05*vA.w),.004,.996);
 vec4 t=texture2D(atlas,(cell+uv)*.25);
 float a=t.a*vA.z*vNear;
 // Soft against the ground and the nearest wall.
 a*=smoothstep(0.0,vA.x*.2+.3,vWorld.y-vC.x);
 if(vWall.w>.5)a*=smoothstep(0.0,vA.x*.25+.3,dot(vWorld.xz,vWall.xy)-vWall.z);
 if(a<.004)discard;
 float heat=vA.w,flick=texture2D(noiseTex,vUv*.8+vec2(variant*.31,-time*.9)).b;
 float body=t.b*.72+t.a*.28;
 float hot=heat>0.0?smoothstep(0.0,.3,body-(1.0-heat*1.12)+(flick-.5)*.3):0.0;
 if(kind>.5&&kind<1.5)hot=max(hot,smoothstep(.1,.6,body)*heat); // flames
 if(thermalOn>.5){
  float warm=vC.z;
  float T=thermalAir+warm+hot*heat*6.5;
  float at=a*clamp(.42+.58*max(hot,clamp(warm*3.0,0.0,1.0)),0.0,1.0);
  gl_FragColor=vec4(vec3(T)*at,at);return;
 }
 vec3 n=normalize(vSX*(t.r*2.0-1.0)+vSY*(t.g*2.0-1.0)+normalize(camPos-vWorld)*.75);
 float ndl=dot(n,sunDir);
 float sun=clamp((ndl+.4)/1.4,0.0,1.0)*mix(.18,1.0,vC.y);
 vec3 view=normalize(vWorld-camPos);
 float forward=pow(max(dot(view,sunDir),0.0),6.0)*(1.0-a)*.9; // silver lining where the puff is thin
 vec3 skyAmb=haze*(.22+.55*day)+vec3(.004,.005,.008);
 vec3 amb=mix(skyAmb*.45,skyAmb,n.y*.5+.5)*mix(.45,1.0,vC.w)*(1.0-.35*t.b*vA.z);
 vec3 lit=sunColor*sunDirect*1.35*(sun+forward)+amb;
 for(int i=0;i<${MAX_LIGHTS};i++){
  vec4 L=fxLights[i];if(L.w<=0.0)continue;
  vec3 d=L.xyz-vWorld;float r2=dot(d,d);
  lit+=vec3(1.0,.45,.13)*L.w*90.0/(r2+60.0)*(.35+.65*clamp(dot(n,d*inversesqrt(r2))*.5+.5,0.0,1.0));
 }
 vec3 col=vB.rgb*lit;
 col=col*(1.0-hot*.95)+fireColor(heat*hot)*hot;
 float depth=length(vWorld-camPos);float f=1.0-exp(-fogDensity*fogDensity*depth*depth);
 col=mix(col,fogColor,f);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 gl_FragColor=vec4(gl_FragColor.rgb*a,a);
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

function debrisGeometry(){
 // Irregular chunk: a squashed, dented icosahedron.
 const g=new THREE.IcosahedronGeometry(.5,0),p=g.attributes.position;
 for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=.75+.5*Math.abs(Math.sin(x*12.9+y*78.2+z*37.7));p.setXYZ(i,x*k*1.2,y*k*.6,z*k);}
 g.computeVertexNormals();return g;
}

export function makeCrashFx(scene,{light,groundAt,quality=1,walk=false}){
 const loader=new THREE.TextureLoader();
 const load=(url)=>{const t=loader.load(url);t.colorSpace=THREE.NoColorSpace;t.generateMipmaps=true;return t;};
 const atlas=load('/assets/surfaces/fx-smoke.png'),noise=load('/assets/surfaces/fx-noise.png');noise.wrapS=noise.wrapT=THREE.RepeatWrapping;
 const lights=Array.from({length:MAX_LIGHTS},()=>new THREE.Vector4());
 const common={camRight:{value:new THREE.Vector3()},camUp:{value:new THREE.Vector3()},camPos:{value:new THREE.Vector3()},
  thermalOn:light.thermalOn||{value:0},thermalAir:light.thermalAir||{value:.12}};
 const smokeU={...common,atlas:{value:atlas},noiseTex:{value:noise},time:{value:0},sunDir:light.direction,sunColor:light.sunColor,sunDirect:light.direct,day:light.day,haze:light.haze,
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
 // Debris: lit like the scene (and patched for LWIR by the lighting), glowing while it burns.
 const dGeo=debrisGeometry(),dHeat=new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS),1);dHeat.setUsage(THREE.DynamicDrawUsage);dGeo.setAttribute('iHeat',dHeat);
 const debrisMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95,metalness:0});
 const crashThermal=light.thermalOn||{value:0},crashAir=light.thermalAir||{value:.12};
 debrisMat.onBeforeCompile=sh=>{sh.uniforms.crashThermal=crashThermal;sh.uniforms.crashAir=crashAir;
  sh.vertexShader='attribute float iHeat;varying float vCrashHeat;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vCrashHeat=iHeat;');
  sh.fragmentShader='uniform float crashThermal;uniform float crashAir;varying float vCrashHeat;\n'+sh.fragmentShader
   .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=vec3(1.0,.32,.06)*vCrashHeat*vCrashHeat*5.0;')
   .replace('#include <opaque_fragment>','#include <opaque_fragment>\n if(crashThermal>.5)gl_FragColor.rgb=max(gl_FragColor.rgb,vec3(crashAir+vCrashHeat*4.5));');};
 debrisMat.customProgramCacheKey=()=>'crash-debris-v1';
 const debris=new THREE.InstancedMesh(dGeo,debrisMat,MAX_DEBRIS);debris.count=0;debris.frustumCulled=false;debris.name='crash-debris';
 debris.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS*3),3);debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(debris);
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
 const right=new THREE.Vector3(),up=new THREE.Vector3(),fwd=new THREE.Vector3();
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
  order.length=0;let ns=0,nd=0;const lightList=[];shakeAmp=0;let budget=160;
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
   for(const p of st.parts)if(ns<MAX_PARTS){order.push(p);p._st=st;ns++;}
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
   const c=p.cur||p.alb,kind=p.k===KIND.FLAME?1:0;
   const warm=p.k===KIND.FIRE||p.k===KIND.SOOT||p.k===KIND.TRAIL?.35*Math.exp(-p.age/18)+.6*p.heat:p.k===KIND.SURGE||p.k===KIND.STEM?.3*Math.exp(-p.age/7):p.k===KIND.SMOKE?.25*Math.exp(-p.age/8):p.k===KIND.FLAME?.9*p.heat:0;
   aPos.setXYZ(n,p.x,p.y,p.z);aA.setXYZW(n,p.size,p.rot,Math.min(1,dens),p.heat);aB.setXYZW(n,c[0],c[1],c[2],p.var+kind*16);
   aC.setXYZW(n,p._st.groundAt(p.x,p.z),p._sh??1,warm,p._ao??1);
   const wall=p.size>3&&p._st.env.boxes.length?nearestWallCached(p):null;
   if(wall)aW.setXYZW(n,wall[0],wall[1],wall[2],1);else aW.setXYZW(n,0,0,0,0);
   n++;
  }
  geo.instanceCount=n;for(const a of [aPos,aA,aB,aC,aW]){a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true;}
  sGeo.instanceCount=nd;for(const a of [sPos,sV]){a.clearUpdateRanges();a.addUpdateRange(0,nd*a.itemSize);a.needsUpdate=true;}
  // Debris
  let m=0;
  for(const ev of events.values()){if(!ev.ready)continue;const st=ev.st;
   for(const d of st.debris){if(d.age<=0||m>=MAX_DEBRIS)continue;
    dummy.position.set(d.x,d.y,d.z);dummy.rotation.set(d.rx,d.ry,d.rz);const s=d.size;dummy.scale.set(s*(1+.4*(d.shape===1)),s*(1-.4*(d.shape===2)),s);dummy.updateMatrix();
    debris.setMatrixAt(m,dummy.matrix);col.setRGB(d.col[0],d.col[1],d.col[2]);debris.setColorAt(m,col);dHeat.array[m]=d.burn?d.heat:d.heat*.6;m++;}}
  debris.count=m;debris.instanceMatrix.needsUpdate=true;if(debris.instanceColor)debris.instanceColor.needsUpdate=true;dHeat.needsUpdate=true;
  smoke.visible=n>0;sparks.visible=nd>0;debris.visible=m>0;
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
