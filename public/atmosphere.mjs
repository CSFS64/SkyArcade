// Visual atmosphere for the fictional landscape. One shared aerial perspective
// for fog-enabled surfaces including terrain, vegetation, buildings and water.
export const HAZE_COLOR=0xb5c7d3;
export const rangeDensity=tileSize=>1/(tileSize*3.85);
const clamp01=v=>Math.max(0,Math.min(1,v));
const smooth=(a,b,x)=>{const t=clamp01((x-a)/(b-a));return t*t*(3-2*t);};
// CPU counterpart used by the visual math tests. Three midpoint density samples
// approximate optical thickness in a vertically stratified atmosphere.
export function hazeAmount(distance,observerHeight,objectHeight,density){
 const avg=[1/6,.5,5/6].reduce((sum,t)=>sum+Math.exp(-Math.max(0,observerHeight+(objectHeight-observerHeight)*t)/600),0)/3;
 const optical=density*distance*(.52+1.05*avg);
 const extinction=1-Math.exp(-optical*optical*.72);
 return extinction+(1-extinction)*smooth(.64,.99,density*distance);
}
export function skyBlend(up){return 1-smooth(.015,.19,up);}
export function installAtmosphere(THREE){
 const c=THREE.ShaderChunk;
 if(c.fog_pars_vertex.includes('vSceneryAirView'))return;
 // Three r180 exposes ShaderChunk. All changes are guarded by USE_FOG;
 // preserve the original depth varying and the non-exponential fog path.
 c.fog_pars_vertex+='\n#ifdef USE_FOG\nvarying vec3 vSceneryAirView;\n#endif\n';
 c.fog_pars_fragment+='\n#ifdef USE_FOG\nvarying vec3 vSceneryAirView;\nuniform vec3 airSunDirection;\nuniform vec3 airSunColor;\nuniform float airSunDirect;\nuniform float airThermal;\nuniform float airWalk;\n#endif\n';
 c.fog_vertex+='\n#ifdef USE_FOG\nvSceneryAirView=mvPosition.xyz;\n#endif\n';
 const before=c.fog_fragment;
 const expression=/float\s+fogFactor\s*=\s*1\.0\s*-\s*exp\([^;]+;/;
 if(!expression.test(before))throw Error('Unsupported Three.js fog shader');
 c.fog_fragment=before.replace(expression,`float airDistance=length(vSceneryAirView);
 // World-up is the second column of the camera view transform.
 float airDeltaY=dot(viewMatrix[1].xyz,vSceneryAirView);
 float airHeight=cameraPosition.y;
 float airLow=(exp(-max(0.0,airHeight+airDeltaY/6.0)/600.0)
              +exp(-max(0.0,airHeight+airDeltaY*.5)/600.0)
              +exp(-max(0.0,airHeight+airDeltaY*(5.0/6.0))/600.0))/3.0;
  // LWIR sees through light haze far better than visible light; the far-edge blend below is unchanged.
 float optical=fogDensity*airDistance*(.52+1.05*airLow)*(1.0-.55*airThermal);
 float fogFactor=1.0-exp(-optical*optical*.72);
 // Fully blend the far scenery before the streaming window ends.
 float airEdge=smoothstep(.64,.99,fogDensity*airDistance);
 fogFactor=mix(fogFactor,1.0,airEdge);`);
 const mixPattern=/gl_FragColor\.rgb\s*=\s*mix\(\s*gl_FragColor\.rgb\s*,\s*fogColor\s*,\s*fogFactor\s*\)\s*;/;
 // r180 fog fragment: retain linear-fog fallback and use wavelength-dependent
 // transmission plus a restrained forward-scattering term for exponential fog.
 if(mixPattern.test(c.fog_fragment))c.fog_fragment=c.fog_fragment.replace(mixPattern,`
 #ifdef FOG_EXP2
 vec3 airT=exp(-optical*optical*.72*vec3(.78,1.0,1.28))*(1.0-airEdge);
 // Ground view: separate the far tree line from the last row of
 // houses. Preserve local contrast, night and the distant sky blend.
 airT*=1.0-airWalk*.065*smoothstep(45.,740.,airDistance);
 vec3 airRay=normalize(transpose(mat3(viewMatrix))*vSceneryAirView+vec3(0.0,0.00001,0.0));
 float airMu=max(0.0,dot(airRay,airSunDirection));
 float airForward=pow(airMu,12.0)*airSunDirect*.20*fogFactor*(1.0-airEdge)*(1.0-airThermal);
 gl_FragColor.rgb=gl_FragColor.rgb*airT+fogColor*(1.0-airT)+airSunColor*airForward;
 #else
 gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,fogFactor);
 #endif`);
}
export function hazeSky(THREE,material,shared=null){
 // Blend in scene-linear radiance before tone mapping; the HDR output owns display conversion.
 const marker='#include <tonemapping_fragment>';
 if(!material.fragmentShader.includes(marker)||!material.fragmentShader.includes('vWorldPosition'))throw Error('Unsupported Three.js Sky shader');
 material.uniforms.sceneryHaze=shared?.haze??{value:new THREE.Color(HAZE_COLOR)};
 material.uniforms.sceneryDay=shared?.day??{value:1};
 material.fragmentShader='uniform vec3 sceneryHaze;uniform float sceneryDay;\n'+material.fragmentShader.replace(marker,`
 float sceneryUp=normalize(vWorldPosition-cameraPosition).y;
 vec3 nightSky=mix(sceneryHaze,vec3(.002,.004,.012),smoothstep(.03,.85,sceneryUp));
 vec3 starDirection=normalize(vWorldPosition-cameraPosition);
 vec2 starCoord=vec2(atan(starDirection.z,starDirection.x),asin(clamp(starDirection.y,-1.0,1.0)))*145.0;
 vec2 starCell=floor(starCoord);
 float starRandom=fract(sin(dot(starCell,vec2(12.9898,78.233)))*43758.5453);
 float star=smoothstep(.997,1.0,starRandom)*(1.0-smoothstep(.07,.24,length(fract(starCoord)-.5)))*smoothstep(.12,.5,sceneryUp);
 nightSky+=vec3(.65,.74,.92)*star*.24;
 gl_FragColor.rgb=mix(nightSky,mix(sceneryHaze,gl_FragColor.rgb,smoothstep(.015,.19,sceneryUp)),sceneryDay);
 ${marker}`);
 material.needsUpdate=true;
}
