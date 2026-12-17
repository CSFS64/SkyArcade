import * as THREE from '/vendor/three.module.js';
import {AO_FRAGMENT,CONTACT_FRAGMENT} from './visual-lighting.mjs';
// First-person output (the flight view keeps makeSceneOutput): native-resolution HDR scene, ambient
// occlusion and bounce (shared shaders), eye adaptation, temporal anti-aliasing with depth
// reprojection, bloom and filmic tone mapping. Options: ?taa=0, ?bloom=0, ?ao=0.

const QUAD_VS='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}';

// Average log luminance of the composited HDR frame (16×16 taps) blended toward the previous exposure.
const EXPOSURE_FS=`
uniform sampler2D source;uniform sampler2D previous;uniform float blend;uniform float key;uniform vec2 range;
varying vec2 vUv;
void main(){
 float sum=0.0;
 for(int y=0;y<16;y++)for(int x=0;x<16;x++){
  vec2 uv=(vec2(float(x),float(y))+.5)/16.0;uv=mix(vec2(.06),vec2(.94),uv); // ignore the very edges
  float w=1.0-.6*length(uv-.5); // centre-weighted
  float l=dot(texture2D(source,uv).rgb,vec3(.2126,.7152,.0722));sum+=w*log(max(l,1e-4));
 }
 float avg=exp(sum/(256.0*.8));
 // Partial adaptation (square root) around a daytime reference: dark scenes brighten, bright ones settle.
 float target=clamp(sqrt(key/max(avg,1e-4)),range.x,range.y);
 float prev=texture2D(previous,vec2(.5)).r;
 gl_FragColor=vec4(prev>0.0?mix(prev,target,blend):target,0.0,0.0,1.0);
}`;

// TAA resolve: reproject the history with the current depth, clip it to the current 3×3 neighbourhood
// (YCoCg), weight by luminance to keep highlights stable.
const TAA_FS=`
uniform sampler2D current;uniform sampler2D history;uniform sampler2D depth;
uniform mat4 inverseProjection;uniform mat4 stableProjection;uniform mat4 previousFromView;uniform vec2 texel;uniform float historyValid;uniform float cameraStill;
varying vec2 vUv;
vec3 toYCoCg(vec3 c){return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0.,-.5)),dot(c,vec3(-.25,.5,-.25)));}
vec3 fromYCoCg(vec3 c){return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
vec3 tonemap(vec3 c){return c/(1.0+max(max(c.r,c.g),c.b));}
vec3 untonemap(vec3 c){c=max(c,vec3(0.));return c/max(1e-4,1.0-max(max(c.r,c.g),c.b));}
void main(){
 vec3 c=tonemap(texture2D(current,vUv).rgb);
 float d=texture2D(depth,vUv).r;
 bool sky=d>=1.0;
 // Reconstruct the actual sample in view space, avoiding large world coordinates.
 vec4 view=inverseProjection*vec4(vUv*2.0-1.0,d*2.0-1.0,1.0);
 view/=view.w;
 float viewDepth=sky?0.0:max(0.0,-view.z);
 vec4 fresh=vec4(untonemap(c),viewDepth);
 if(historyValid<.5){gl_FragColor=fresh;return;}
 // History uses a stable pixel grid. Camera motion excludes Halton jitter.
 vec4 stable=stableProjection*view;
 vec4 prev=previousFromView*(sky?vec4(view.xyz,0.0):view);
 if(prev.w<=0.0||stable.w<=0.0){gl_FragColor=fresh;return;}
 vec2 puv=vUv+.5*(prev.xy/prev.w-stable.xy/stable.w);
 if(any(lessThan(puv,texel*.5))||any(greaterThan(puv,1.0-texel*.5))){gl_FragColor=fresh;return;}
 // History alpha is linear eye depth, zero for sky; sample without depth interpolation.
 vec2 historyPixel=(floor(puv/texel)+.5)*texel;
 float previousDepth=texture2D(history,historyPixel).a;
 bool depthMismatch=(sky&&previousDepth>0.0)||(!sky&&(previousDepth<=0.0||
    abs(previousDepth-prev.w)>max(.075,prev.w*.018)));
 // A nearest depth mismatch can be a coverage change at a fine moving edge.
 // Validate the four actual bilinear history taps before accepting any history.
 vec3 m1=vec3(0.),m2=vec3(0.),lo=vec3(1e5),hi=vec3(-1e5);
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  vec2 o=vec2(float(x),float(y))*texel;
  vec3 s=toYCoCg(tonemap(texture2D(current,vUv+o).rgb));
  m1+=s;m2+=s*s;lo=min(lo,s);hi=max(hi,s);
 }
 vec3 mean=m1/9.0,sigma=sqrt(max(m2/9.0-mean*mean,0.0));
 vec3 h=toYCoCg(tonemap(texture2D(history,puv).rgb));
 vec3 cc=toYCoCg(c);
 float motion=length((vUv-puv)/texel);
 // Depth-aware bilinear history reconstruction for camera motion. Each tap
 // uses its own depth; mixed foreground/background taps cannot drag a trail.
 vec2 hp=puv/texel-.5,base=floor(hp),f=fract(hp);
 vec3 matched=vec3(0.);float support=0.0;
 if(cameraStill<.5){
  for(int y=0;y<=1;y++)for(int x=0;x<=1;x++){
   vec2 ij=vec2(float(x),float(y));
   vec2 uv=(base+ij+.5)*texel;
   vec2 weight=mix(1.0-f,f,ij);
   float bw=weight.x*weight.y;
   if(any(lessThan(uv,texel*.5))||any(greaterThan(uv,1.0-texel*.5)))continue;
   vec4 tap=texture2D(history,uv);
   bool valid=sky?tap.a<=0.0:(tap.a>0.0&&abs(tap.a-prev.w)<=max(.075,prev.w*.018));
   if(valid){matched+=toYCoCg(tonemap(tap.rgb))*bw;support+=bw;}
  }
  if(support>.001)h=matched/support;
 }
 float contrast=length((hi-lo)*vec3(1.0,.7,.7));
 float edge=smoothstep(.025,.13,contrast);
 // Preserve accumulated coverage at stationary silhouettes instead of treating
 // every alternating wire/sky sample as motion. Reject colours outside the
 // current neighbourhood, even while stationary.
 vec3 bounded=clamp(h,lo,hi);
 float outside=length((h-bounded)*vec3(1.0,.7,.7));
 float change=length((h-cc)*vec3(1.0,.7,.7));
 // With validated taps, keep moving edge coverage without trusting stale
 // disocclusions. Fade confidence for large screen-space motion.
 float movingEdge=(1.0-cameraStill)*edge*smoothstep(.12,.70,support)*(1.0-smoothstep(2.0,16.0,motion));
 float stableEdge=max(cameraStill*edge*(1.0-smoothstep(.08,.6,motion)),movingEdge*.85);
 float reactive=smoothstep(.025,.16,mix(change,outside,stableEdge));
 vec3 lower=mix(max(lo,mean-1.25*sigma),lo,stableEdge);
 vec3 upper=mix(min(hi,mean+1.25*sigma),hi,stableEdge);
 h=clamp(h,lower,upper);
 float a=mix(.88,.24,smoothstep(.25,12.0,motion));
 a=mix(a,.94,stableEdge)*(1.0-.9*reactive);
 if(cameraStill<.5){
  a*=smoothstep(.06,.5,support);
  // When history is unavailable, apply a bounded spatial coverage filter
  // only to high-contrast moving edges, never blur the whole scene.
  if(support<.5){
   vec3 e=tonemap(texture2D(current,vUv+vec2(texel.x,0.)).rgb);
   vec3 west=tonemap(texture2D(current,vUv-vec2(texel.x,0.)).rgb);
   vec3 n=tonemap(texture2D(current,vUv+vec2(0.,texel.y)).rgb);
   vec3 south=tonemap(texture2D(current,vUv-vec2(0.,texel.y)).rgb);
   float gx=length(e-west),gy=length(n-south);
   vec3 across=gx>gy?(e+west)*.5:(n+south)*.5;
   c=mix(c,across,.22*edge*(1.0-smoothstep(.05,.5,support)));
  }
 }else if(depthMismatch){
  if(stableEdge<.1||outside>.04){gl_FragColor=fresh;return;}
  a=min(a,.80*stableEdge);
 }
 gl_FragColor=vec4(untonemap(mix(c,max(fromYCoCg(h),vec3(0.)),a)),viewDepth);
}`;

const BRIGHT_FS=`uniform sampler2D source;uniform sampler2D exposure;uniform float threshold;varying vec2 vUv;
void main(){vec3 c=texture2D(source,vUv).rgb*texture2D(exposure,vec2(.5)).r;float l=dot(c,vec3(.2126,.7152,.0722));gl_FragColor=vec4(c*smoothstep(threshold,threshold*2.5,l)/(1.0+l*.1),1.0);}`;
// 13-tap downsample (Jimenez 2014) and a tent upsample.
const DOWN_FS=`uniform sampler2D source;uniform vec2 texel;varying vec2 vUv;
void main(){vec2 t=texel;vec3 a=texture2D(source,vUv+t*vec2(-2,2)).rgb,b=texture2D(source,vUv+t*vec2(0,2)).rgb,c=texture2D(source,vUv+t*vec2(2,2)).rgb,
 d=texture2D(source,vUv+t*vec2(-2,0)).rgb,e=texture2D(source,vUv).rgb,f=texture2D(source,vUv+t*vec2(2,0)).rgb,g=texture2D(source,vUv+t*vec2(-2,-2)).rgb,
 h=texture2D(source,vUv+t*vec2(0,-2)).rgb,i=texture2D(source,vUv+t*vec2(2,-2)).rgb,j=texture2D(source,vUv+t*vec2(-1,1)).rgb,k=texture2D(source,vUv+t*vec2(1,1)).rgb,
 l=texture2D(source,vUv+t*vec2(-1,-1)).rgb,m=texture2D(source,vUv+t*vec2(1,-1)).rgb;
 gl_FragColor=vec4(e*.125+(a+c+g+i)*.03125+(b+d+f+h)*.0625+(j+k+l+m)*.125,1.0);}`;
const UP_FS=`uniform sampler2D source;uniform sampler2D base;uniform vec2 texel;varying vec2 vUv;
void main(){vec2 t=texel;vec3 s=texture2D(source,vUv).rgb*4.0+(texture2D(source,vUv+vec2(t.x,0)).rgb+texture2D(source,vUv-vec2(t.x,0)).rgb+texture2D(source,vUv+vec2(0,t.y)).rgb+texture2D(source,vUv-vec2(0,t.y)).rgb)*2.0
 +texture2D(source,vUv+t).rgb+texture2D(source,vUv-t).rgb+texture2D(source,vUv+vec2(t.x,-t.y)).rgb+texture2D(source,vUv+vec2(-t.x,t.y)).rgb;
 gl_FragColor=vec4(texture2D(base,vUv).rgb+s/16.0,1.0);}`;

// Exposure, bloom, light sharpening, filmic tone mapping (renderer.toneMapping), vignette, output colour space.
const FINAL_FS=`uniform sampler2D source;uniform sampler2D bloom;uniform sampler2D exposure;uniform vec2 texel;uniform float bloomStrength;uniform float sharpen;uniform vec2 grade;
varying vec2 vUv;
void main(){
 vec3 c=texture2D(source,vUv).rgb;
 vec3 e=texture2D(source,vUv+vec2(texel.x,0)).rgb,w=texture2D(source,vUv-vec2(texel.x,0)).rgb;
 vec3 n=texture2D(source,vUv+vec2(0,texel.y)).rgb,s=texture2D(source,vUv-vec2(0,texel.y)).rgb;
 vec3 lo=min(c,min(min(e,w),min(n,s))),hi=max(c,max(max(e,w),max(n,s)));
 // Sharpen low-contrast surface detail, not high-contrast subpixel silhouettes.
 float contrast=length(hi-lo)/max(.15,length(hi));
 float detail=1.0-smoothstep(.12,.55,contrast);
 c=clamp(c+(c-(e+w+n+s)*.25)*sharpen*detail,lo,hi);
 float ex=texture2D(exposure,vec2(.5)).r;
 c=c*ex+texture2D(bloom,vUv).rgb*bloomStrength;
 gl_FragColor=vec4(c,1.0);
 #include <tonemapping_fragment>
 {vec3 t=clamp(gl_FragColor.rgb,0.0,1.0);vec3 s=t*t*(3.0-2.0*t);gl_FragColor.rgb=mix(t,s,grade.x); // contrast
  float l=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));gl_FragColor.rgb=max(mix(vec3(l),gl_FragColor.rgb,grade.y),0.0);} // saturation
 vec2 xy=vUv*2.0-1.0;gl_FragColor.rgb*=1.0-.055*smoothstep(.5,1.9,dot(xy,xy));
 #include <colorspace_fragment>
}`;

export function makeWalkOutput(renderer,timed=(name,fn)=>fn()){
 const opts=new URLSearchParams(location.search),size=new THREE.Vector2();renderer.getDrawingBufferSize(size);
 if(!renderer.extensions.has('EXT_color_buffer_float'))throw Error('Float render targets unavailable');
 const hdr=(w,h,extra={})=>{const t=new THREE.WebGLRenderTarget(Math.max(1,w),Math.max(1,h),{type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:false,...extra});t.texture.colorSpace=THREE.LinearSRGBColorSpace;return t;};
 // HDR colour and resolved depth must support the same sample count. Query
 // the actual formats instead of assuming MAX_SAMPLES applies to half floats.
 const gl=renderer.getContext();
 const supportedSamples=format=>Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,format,gl.SAMPLES)||[]);
 const colourSamples=supportedSamples(gl.RGBA16F),depthSamples=supportedSamples(gl.DEPTH_COMPONENT24);
 const samples=[4,2].find(n=>colourSamples.includes(n)&&depthSamples.includes(n)&&n<=renderer.capabilities.maxSamples)||0;
 const scene0=hdr(size.x,size.y,{depthBuffer:true,samples,resolveDepthBuffer:true});scene0.depthTexture=new THREE.DepthTexture(size.x,size.y,THREE.UnsignedIntType);scene0.depthTexture.minFilter=scene0.depthTexture.magFilter=THREE.NearestFilter;
 const comp=hdr(size.x,size.y),hist=[hdr(size.x,size.y),hdr(size.x,size.y)];
 const ao=new THREE.WebGLRenderTarget(Math.max(1,size.x>>1),Math.max(1,size.y>>1),{type:THREE.UnsignedByteType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:false});
 const expo=[0,1].map(()=>new THREE.WebGLRenderTarget(1,1,{type:THREE.FloatType,format:THREE.RGBAFormat,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthBuffer:false}));
 const LEVELS=5,mips=[],ups=[];
 const camera2=new THREE.OrthographicCamera(-1,1,1,-1,0,1),quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2));quad.frustumCulled=false;const quadScene=new THREE.Scene();quadScene.add(quad);
 const pass=(material,target,name)=>{quad.material=material;renderer.setRenderTarget(target);timed(name,()=>renderer.render(quadScene,camera2));};
 const shader=(fs,uniforms,toneMapped=false)=>new THREE.ShaderMaterial({uniforms,vertexShader:QUAD_VS,fragmentShader:fs,depthTest:false,depthWrite:false,toneMapped});

 let aoPref=null;try{aoPref=localStorage.getItem('skyarcade.ao');}catch{}
 const aoOn=opts.get('ao')==='0'?0:opts.get('ao')==='1'?1:aoPref==='0'?0:1,taaOn=opts.get('taa')!=='0',bloomOn=opts.get('bloom')!=='0';
 const aoU={sceneDepth:{value:scene0.depthTexture},resolution:{value:new THREE.Vector2()},inverseProjection:{value:new THREE.Matrix4()},projection:{value:new THREE.Matrix4()}};
 // Contact shadows: from each pixel a short ray toward the sun through the depth buffer (10 steps, 0.25–1.4 m);
 // a hit darkens the sunlit result a little. Written to the AO target's green channel.
 Object.assign(aoU,{sunView:{value:new THREE.Vector3(0,1,0)},sunDirect:{value:0}});
 const CONTACT_AO=('uniform vec3 sunView;uniform float sunDirect;\n'+AO_FRAGMENT).replace('gl_FragColor=vec4(ao,ao,ao,1.0);',`
   float contact=1.0;
   if(sunDirect>.01&&range<80.0&&dot(N,sunView)>.035){
    float len=clamp(.035*range,.25,1.4),hit=0.0;
    for(int i=1;i<=10;i++){
     float t=(float(i)-noise*.5)/10.0*len;vec3 S=P+sunView*t+N*(.035+range*.0015);
     vec4 c=projection*vec4(S,1.0);vec2 uv=c.xy/c.w*.5+.5;
     if(uv.x<=0.0||uv.y<=0.0||uv.x>=1.0||uv.y>=1.0)break;
     float d=texture2D(sceneDepth,uv).r;if(d>=.999999)continue;
     vec3 Q=viewPosition(uv,d);float dz=Q.z-S.z;
     // Reject self-shadowing on the same receiver plane.
     float above=dot(N,Q-P),bias=.045+range*.002;
     if(above>bias&&dz>.025+range*.002&&dz<min(.65,.13+t*.55)){hit=1.0;break;}
    }
    contact=1.0-.34*hit*sunDirect*(1.0-smoothstep(50.0,80.0,range));
   }
   gl_FragColor=vec4(ao,contact,ao,1.0);`);
 if(!CONTACT_AO.includes('float contact'))throw Error('AO shader changed: contact shadows not attached');
 const aoMat=new THREE.ShaderMaterial({defines:{WALK_DEPTH_PIXELS:1},uniforms:aoU,depthTest:false,depthWrite:false,vertexShader:'varying vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:CONTACT_AO});
 const compU={sceneColor:{value:scene0.texture},sceneDepth:{value:scene0.depthTexture},aoTexture:{value:ao.texture},resolution:{value:new THREE.Vector2()},inverseProjection:{value:new THREE.Matrix4()},occlusionEnabled:{value:aoOn},contactEnabled:{value:opts.get('contact')==='0'?0:1},bounceEnabled:{value:opts.get('gi')==='0'?0:1},
  gradeEnabled:{value:0},gradeExposure:{value:0},gradeContrast:{value:1},gradeSaturation:{value:1},gradeWarmth:{value:0},gradeVignette:{value:0},gradeGrain:{value:0},gradeSharpness:{value:0},gradeSoftness:{value:0},gradeColorShift:{value:0},gradeTime:{value:0}};
 const compMat=new THREE.ShaderMaterial({defines:{WALK_DEPTH_PIXELS:1},uniforms:compU,depthTest:false,depthWrite:false,vertexShader:'varying vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:CONTACT_FRAGMENT});
 const expoU={source:{value:comp.texture},previous:{value:expo[1].texture},blend:{value:.05},key:{value:.25},range:{value:new THREE.Vector2(.75,1.7)}},expoMat=shader(EXPOSURE_FS,expoU);
 const taaU={current:{value:comp.texture},history:{value:hist[1].texture},depth:{value:scene0.depthTexture},inverseProjection:{value:new THREE.Matrix4()},stableProjection:{value:new THREE.Matrix4()},previousFromView:{value:new THREE.Matrix4()},texel:{value:new THREE.Vector2()},historyValid:{value:0},cameraStill:{value:0}},taaMat=shader(TAA_FS,taaU);
 const brightU={source:{value:null},exposure:{value:expo[0].texture},threshold:{value:1.1}},brightMat=shader(BRIGHT_FS,brightU);
 const downU={source:{value:null},texel:{value:new THREE.Vector2()}},downMat=shader(DOWN_FS,downU);
 const upU={source:{value:null},base:{value:null},texel:{value:new THREE.Vector2()}},upMat=shader(UP_FS,upU);
 const black=new THREE.DataTexture(new Uint8Array([0,0,0,255]),1,1);black.needsUpdate=true;
 const finalU={source:{value:null},bloom:{value:black},exposure:{value:expo[0].texture},texel:{value:new THREE.Vector2()},bloomStrength:{value:bloomOn?.035:0},sharpen:{value:taaOn?.075:0},grade:{value:new THREE.Vector2(opts.get('grade')==='0'?0:.075,opts.get('grade')==='0'?1:1.015)}},finalMat=shader(FINAL_FS,finalU,true);

 function resize(w,h){
  for(const t of [scene0,comp,...hist])t.setSize(w,h);ao.setSize(Math.max(1,w>>1),Math.max(1,h>>1));
  for(const m of [...mips,...ups])m.dispose();mips.length=ups.length=0;
  for(let i=0,mw=w>>1,mh=h>>1;i<LEVELS;i++,mw>>=1,mh>>=1){mips.push(hdr(Math.max(1,mw),Math.max(1,mh)));if(i<LEVELS-1)ups.push(hdr(Math.max(1,mw),Math.max(1,mh)));}
  taaU.historyValid.value=0;
 }
 resize(size.x,size.y);
 // Halton(2,3) sub-pixel jitter, 16 phases; hardware MSAA also covers each jittered sample.
 const halton=(i,b)=>{let f=1,r=0;while(i>0){f/=b;r+=f*(i%b);i=Math.floor(i/b);}return r;};
 const jitter=Array.from({length:16},(_,i)=>[halton(i+1,2)-.5,halton(i+1,3)-.5]);
 const viewProj=new THREE.Matrix4(),prevViewProj=new THREE.Matrix4(),stableProjection=new THREE.Matrix4(),jitteredInverse=new THREE.Matrix4();
 let frame=0,flip=0,lastNow=0,jitterScale=1;const sunWorld=new THREE.Vector3(0,1,0);
 const priorPosition=new THREE.Vector3(),priorRotation=new THREE.Quaternion();
 return {
  get samples(){return samples;},
  get occlusion(){return !!compU.occlusionEnabled.value;},
  setOcclusion(on){compU.occlusionEnabled.value=on?1:0;taaU.historyValid.value=0;try{localStorage.setItem('skyarcade.ao',on?'1':'0');}catch{}},
  resetHistory(){taaU.historyValid.value=0;frame=0;lastNow=0;jitterScale=1;},
  setSun(dirWorld,direct){aoU.sunDirect.value=direct;sunWorld.copy(dirWorld);},
  render(scene,camera,now=performance.now()){
   renderer.getDrawingBufferSize(size);const w=size.x,h=size.y;
   if(scene0.width!==w||scene0.height!==h)resize(w,h);
   const dt=lastNow?Math.min(.25,(now-lastNow)/1000):.016;lastNow=now;
   // Jittered projection for the scene; reprojection uses the unjittered matrices.
   camera.updateMatrixWorld();
   stableProjection.copy(camera.projectionMatrix);
   viewProj.multiplyMatrices(stableProjection,camera.matrixWorldInverse);
   taaU.cameraStill.value=taaU.historyValid.value&&priorPosition.distanceToSquared(camera.position)<1e-6&&Math.abs(priorRotation.dot(camera.quaternion))>1-1e-8?1:0;
   // Hardware multisampling already provides spatial coverage. Reduce the
   // projection jitter smoothly during motion to avoid crawling thin edges.
   const targetJitter=taaU.cameraStill.value||samples===0?1:.35;
   jitterScale+= (targetJitter-jitterScale)*Math.min(1,dt*18);
   const j=jitter[frame%jitter.length],jx=j[0]*jitterScale*2/w,jy=j[1]*jitterScale*2/h,pm=camera.projectionMatrix;
   if(taaOn){pm.elements[8]+=jx;pm.elements[9]+=jy;camera.projectionMatrixInverse.copy(pm).invert();}
   try{
    renderer.setRenderTarget(scene0);timed('scenePass',()=>renderer.render(scene,camera));
    aoU.sunView.value.copy(sunWorld).transformDirection(camera.matrixWorldInverse);
    if(compU.occlusionEnabled.value){aoU.resolution.value.set(ao.width,ao.height);aoU.inverseProjection.value.copy(camera.projectionMatrixInverse);aoU.projection.value.copy(camera.projectionMatrix);pass(aoMat,ao,'aoPass');}
    compU.resolution.value.set(w,h);compU.inverseProjection.value.copy(camera.projectionMatrixInverse);pass(compMat,comp,'compositePass');
    jitteredInverse.copy(camera.projectionMatrixInverse);
   }finally{if(taaOn){pm.elements[8]-=jx;pm.elements[9]-=jy;camera.projectionMatrixInverse.copy(pm).invert();}}
   // Eye adaptation (a few seconds to adjust, faster when it gets brighter).
   expoU.previous.value=expo[1].texture;expoU.blend.value=1-Math.exp(-dt*1.2);pass(expoMat,expo[0],'exposure');
   brightU.exposure.value=finalU.exposure.value=expo[0].texture;
   let resolved=comp;
   if(taaOn){
    const out=hist[flip],prev=hist[1-flip];
    taaU.history.value=prev.texture;taaU.inverseProjection.value.copy(jitteredInverse);taaU.stableProjection.value.copy(stableProjection);taaU.previousFromView.value.multiplyMatrices(prevViewProj,camera.matrixWorld);taaU.texel.value.set(1/w,1/h);
    pass(taaMat,out,'taa');taaU.historyValid.value=1;resolved=out;flip=1-flip;
   }
   prevViewProj.copy(viewProj);priorPosition.copy(camera.position);priorRotation.copy(camera.quaternion);
   if(bloomOn){
    brightU.source.value=resolved.texture;pass(brightMat,mips[0],'bloomBright');
    for(let i=1;i<LEVELS;i++){downU.source.value=mips[i-1].texture;downU.texel.value.set(1/mips[i-1].width,1/mips[i-1].height);pass(downMat,mips[i],'bloomDown');}
    // Upsample from the smallest level, adding each larger level of the downsample chain.
    for(let i=LEVELS-2;i>=0;i--){const src=i===LEVELS-2?mips[LEVELS-1]:ups[i+1];upU.source.value=src.texture;upU.base.value=mips[i].texture;upU.texel.value.set(1/src.width,1/src.height);pass(upMat,ups[i],'bloomUp');}
    finalU.bloom.value=ups[0].texture;
   }
   finalU.source.value=resolved.texture;finalU.texel.value.set(1/w,1/h);
   pass(finalMat,null,'final');renderer.setRenderTarget(null);
   const e=expo[0];expo[0]=expo[1];expo[1]=e; // this frame's exposure becomes the next frame's history
   frame++;
  }
 };
}
