import * as THREE from '/vendor/three.module.js';
// First-person sky: photographed sky domes (Poly Haven "pure sky" HDRIs, CC0, tonemapped and cropped to the
// upper hemisphere; see SKY_PHOTOS) instead of the procedural cloud layer, which looks
// soft and blobby at walking height. The photo is turned so its sun matches the world sun's azimuth,
// crossfaded from midday to golden hour by sun elevation, and faded out at night to the procedural sky
// (stars, moonless haze) underneath. Lighting and reflections still come from the dynamic sky probe.

// An infinite sky is a screen-space ray, not a world-space sphere. No vertex
// can cross the observer, the near plane or the edge of a fixed dome.
const VS=`uniform mat4 skyInverseProjection;varying vec3 vRay;
void main(){
 vec4 v=skyInverseProjection*vec4(position.xy,0.0,1.0);
 vRay=transpose(mat3(viewMatrix))*(v.xyz/v.w);
 gl_Position=vec4(position.xy,1.0,1.0);
}`;
const FS=`
uniform sampler2D skyA;uniform sampler2D skyB;uniform float mixB;uniform vec2 rot;uniform vec2 gain;uniform vec2 photoSunEl;
uniform vec3 sunDir;uniform vec3 sunColor;uniform float alpha;uniform vec3 haze;uniform float drift;
varying vec3 vRay;
const float PI=3.14159265;
// Explicit periodic derivatives avoid selecting a coarse mip at atan's
// longitude discontinuity. A narrow symmetric blend also joins photo edges.
vec3 sampleSky(sampler2D t,vec2 uv,vec2 dx,vec2 dy){
 float u=fract(uv.x);
 vec3 c=textureGrad(t,vec2(u,uv.y),dx,dy).rgb;
 float seam=min(u,1.0-u);
 float blend=.5*(1.0-smoothstep(0.0,.006,seam));
 if(blend>0.0)c=mix(c,textureGrad(t,vec2(1.0-u,uv.y),vec2(-dx.x,dx.y),vec2(-dy.x,dy.y)).rgb,blend);
 return c;
}
vec3 photo(sampler2D t,vec3 d,float r,float el){
 float u=atan(d.z,d.x)/(2.0*PI)+.5+r+drift;
 float v=asin(clamp(d.y,0.0,1.0))/(PI*.5);
 vec2 uv=vec2(u,v),dx=dFdx(uv),dy=dFdy(uv);
 dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
 vec3 c=sampleSky(t,uv,dx,dy);
 // Hide the photo's own sun (it sits at the photo's elevation, not the world's).
 vec3 ps=normalize(vec3(sunDir.x,0.0,sunDir.z)*cos(el)+vec3(0.0,sin(el),0.0));
 float k=smoothstep(.9965,.9995,dot(d,ps));
 if(k>0.0){vec3 a=normalize(d+vec3(0.0,.14,0.0));vec3 alt=sampleSky(t,vec2(u,asin(clamp(a.y,0.0,1.0))/(PI*.5)),dx,dy);c=mix(c,min(c,alt),k);}
 return c;
}
void main(){
 vec3 d=normalize(vRay);
 vec3 c=mix(photo(skyA,d,rot.x,photoSunEl.x)*gain.x,photo(skyB,d,rot.y,photoSunEl.y)*gain.y,mixB);
 float up=d.y;
 c=mix(haze,c,smoothstep(.0,.16,up));
 float s=max(dot(d,normalize(sunDir)),0.0);
 c+=sunColor*(pow(s,2200.0)*40.0+pow(s,90.0)*.35+pow(s,8.0)*.05)*step(-.02,sunDir.y)*smoothstep(0.0,.10,up);
 gl_FragColor=vec4(c,alpha);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

// Measured from the photos (sun column u, sun elevation in degrees, mean linear sky luminance, horizon colour).
export const SKY_PHOTOS=Object.freeze({"day":{"file":"/assets/surfaces/sky-day.jpg","sunU":0.6021,"sunElevation":50.8,"meanLinear":0.336,"horizon":[0.2236,0.239,0.255]},"golden":{"file":"/assets/surfaces/sky-golden.jpg","sunU":0.6128,"sunElevation":4.7,"meanLinear":0.259,"horizon":[0.3953,0.3651,0.3396]}});
export async function makeWalkSky(scene,{target=.62}={}){
 const info=SKY_PHOTOS,loader=new THREE.TextureLoader();
 const load=async k=>{const t=await loader.loadAsync(info[k].file);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=THREE.RepeatWrapping;t.wrapT=THREE.ClampToEdgeWrapping;t.anisotropy=8;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;return t;};
 const [day,golden]=await Promise.all([load('day'),load('golden')]);
 const u={skyInverseProjection:{value:new THREE.Matrix4()},skyA:{value:day},skyB:{value:golden},mixB:{value:0},rot:{value:new THREE.Vector2()},gain:{value:new THREE.Vector2(target/info.day.meanLinear,target/info.golden.meanLinear)},
  photoSunEl:{value:new THREE.Vector2(info.day.sunElevation*Math.PI/180,info.golden.sunElevation*Math.PI/180)},sunDir:{value:new THREE.Vector3(0,1,0)},sunColor:{value:new THREE.Color()},alpha:{value:1},haze:{value:new THREE.Color()},drift:{value:0}};
 const material=new THREE.ShaderMaterial({uniforms:u,vertexShader:VS,fragmentShader:FS,side:THREE.FrontSide,depthWrite:false,depthTest:true,depthFunc:THREE.LessEqualDepth,transparent:true,fog:false});
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
 const dome=new THREE.Mesh(geometry,material);dome.frustumCulled=false;dome.renderOrder=-999;
 dome.onBeforeRender=(_renderer,_scene,camera)=>{u.skyInverseProjection.value.copy(camera.projectionMatrixInverse);material.uniformsNeedUpdate=true;};
 scene.add(dome);
 // The procedural sky (with ray-marched clouds) only needs drawing when the photo is not fully opaque.
 let procedural=null;scene.traverse(o=>{if(!procedural&&o.material?.uniforms?.turbidity)procedural=o;});
 const horizonDay=new THREE.Color().setRGB(...info.day.horizon),horizonGold=new THREE.Color().setRGB(...info.golden.horizon),tmp=new THREE.Color();
 const uOf=d=>Math.atan2(d.z,d.x)/(2*Math.PI)+.5;
 return {
  dome,
  // light: makeVisualLighting().shared (day, direction, sunColor uniforms). Call after lighting.update().
  update(light,seconds=0){
   const dir=light.direction.value,day=light.day.value,el=Math.asin(Math.max(-1,Math.min(1,dir.y)))*180/Math.PI;
   u.sunDir.value.copy(dir);u.sunColor.value.copy(light.sunColor?.value??new THREE.Color(1,1,1));
   const b=Math.max(0,Math.min(1,(20-el)/14));u.mixB.value=b*b*(3-2*b);
   const su=uOf(dir);u.rot.value.set(info.day.sunU-su,info.golden.sunU-su);
   u.drift.value=(seconds*.00004)%1; // slow cloud drift
   const a=Math.max(0,Math.min(1,(day-.08)/.5));u.alpha.value=a*a*(3-2*a);
   if(procedural)procedural.visible=u.alpha.value<.995;
   // Fog/haze toward the photo's horizon colour (scaled like the dome), keeping the lighting's night tint.
   if(scene.fog){tmp.copy(horizonDay).multiplyScalar(u.gain.value.x).lerp(tmp.clone().copy(horizonGold).multiplyScalar(u.gain.value.y),u.mixB.value);scene.fog.color.lerp(tmp,.75*u.alpha.value);u.haze.value.copy(scene.fog.color);
    light.haze?.value.copy(scene.fog.color);if(scene.background?.isColor)scene.background.copy(scene.fog.color);}
  },
  dispose(){scene.remove(dome);dome.geometry.dispose();material.dispose();day.dispose();golden.dispose();}
 };
}
