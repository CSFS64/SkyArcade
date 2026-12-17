import * as THREE from '/vendor/three.module.js';
// Shared breeze for vegetation (first person; the flight view keeps strength 0, so nothing moves there).
// Use real seconds so the accelerated day cycle cannot speed up the breeze.
export const WIND={windTime:{value:0},windDir:{value:new THREE.Vector2(.8,.6)},windStrength:{value:0}};
export function updateWind(seconds){
 WIND.windTime.value=seconds;
 const a=.6+.35*Math.sin(seconds*.013)+.2*Math.sin(seconds*.0071+1.3);WIND.windDir.value.set(Math.cos(a),Math.sin(a));
 WIND.windStrength.value=.55+.25*Math.sin(seconds*.021)+.2*Math.sin(seconds*.057+2.1);
}
// GLSL: displacement of a point at height fraction k (0 root … 1 tip) at world xz.
export const WIND_GLSL=`
uniform float windTime;uniform vec2 windDir;uniform float windStrength;
vec2 windAt(vec2 xz,float k,float phase){
 float wave=sin(windTime*1.18+dot(xz,windDir)*.42+phase)*.5+.5;
 float gust=sin(windTime*.43+dot(xz,windDir)*.11)*.5+.5;gust=gust*gust;
 float flutter=sin(windTime*4.9+phase*3.1+xz.x*1.7)*.075;
 return windDir*(wave*.55+gust*.75+flutter)*windStrength*k*k;
}
`;
// Sway for a standard material whose geometry stands on y=0 (weeds, grass cards): `amp` metres at `height`.
export function windMaterial(m,{amp=.18,height=1}={}){
 if(m.userData.wind)return m;m.userData.wind=true;
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
 m.onBeforeCompile=function(shader,r){previous.call(this,shader,r);Object.assign(shader.uniforms,WIND);
  shader.vertexShader=WIND_GLSL+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
  {vec4 wp=vec4(transformed,1.0);
  #ifdef USE_INSTANCING
   wp=instanceMatrix*wp;
  #endif
   wp=modelMatrix*wp;float k=clamp(transformed.y/${height.toFixed(3)},0.0,1.5);vec2 o=windAt(wp.xz,k,wp.x*.37+wp.z*.71)*${amp.toFixed(3)};
   // back to object space (instances are rotated and scaled)
   mat3 inv=mat3(1.0);
  #ifdef USE_INSTANCING
   inv=inverse(mat3(modelMatrix*instanceMatrix));
  #else
   inv=inverse(mat3(modelMatrix));
  #endif
   transformed+=inv*vec3(o.x,0.0,o.y);}`);};
 m.customProgramCacheKey=()=>key+'|wind-v1';
 return m;
}
