// Original fictional game art. Parameters affect appearance only.
// No real settlement data, collision data or gameplay geometry.
export const FACADE_TEXTURES=Object.freeze({plaster:'painted_plaster_wall',brick:'brick_wall_003',tileRoof:'roof_tiles',metalRoof:'corrugated_iron'});
export const FAMILIES=Object.freeze([
 {wall:'plaster',roof:'tileRoof',color:0xcac4b4,roofColor:0x9d6954,trim:0xd6d0c2},
 {wall:'brick',roof:'metalRoof',color:0xb9aa95,roofColor:0xaaa9a2,trim:0xd2c8b9},
 {wall:'wood',roof:'metalRoof',color:0xb4a295,roofColor:0x9b9c96,trim:0xc8c2b3},
 {wall:'plaster',roof:'metalRoof',color:0xbebdac,roofColor:0x9faaa5,trim:0xd4d4c7}
]);
const fract=n=>n-Math.floor(n);
export function artNoise(seed,i){return fract(Math.sin((seed+1)*17.123+i*73.19)*43758.5453);}
export function visualFamily(seed,tx,tz){return Math.min(FAMILIES.length-1,Math.floor(artNoise(seed,tx*137+tz*271)*FAMILIES.length));}
export function originalVariant(family,index,compound=false){
 const r=i=>artNoise(family*37+index*13+(compound?177:0),i);
 return {family,index,compound,wallH:.51+.11*r(1),roofH:.21+.12*r(2),overhang:.12+.12*r(3),hip:r(4)>.48,windows:2+Math.floor(r(5)*3),wing:compound||r(6)>.63,wingRatio:.55+.22*r(7),chimney:r(8)>.2,facadeTone:.88+.12*r(9),roofTone:.82+.18*r(10),eaveDepth:.10+.08*r(11),shutters:r(12)>.62,
  // Village detail: raised plinth, glazed veranda on the yard side, TV aerial, gutters, boarded gables.
  plinth:.34+.3*r(13),veranda:!compound&&r(14)>.4,aerial:r(15)>.5,gutters:r(16)>.3,boards:r(17)>.25};
}
// Assign style coherently in each decorative scene, retaining imported art as a mix.
// all: the Blender kit is loaded, so every house uses an original variant (no licensed low-poly houses).
export function selectVisual(family,home,seed,all=false){
 if(home.kind!=='house')return null;
 const r=artNoise(seed,Math.round(home.roof*100000)+31);
 if(r<.32&&!all)return null;
 const index=Math.min(5,Math.floor(artNoise(seed,Math.round(home.roof*100000)+53)*6));
 // Two wall materials per village: most houses follow the tile's family, the rest another one.
 const other=artNoise(seed,Math.round(home.roof*100000)+71)<.4,f=other?(family+1+Math.floor(artNoise(seed,Math.round(home.roof*100000)+73)*3))%FAMILIES.length:family;
 return originalVariant(f,index,home.assetId==='farm-house');
}

// UVs run along the horizontal eaves, not along the diagonal hip edge.
// Physical repeat size is in model metres, independent of polygon dimensions.
export function surfaceUV(p,origin,u,v,repeatU=2,repeatV=2){
 const d=p.map((n,i)=>n-origin[i]);
 return [d.reduce((sum,n,i)=>sum+n*u[i],0)/repeatU,d.reduce((sum,n,i)=>sum+n*v[i],0)/repeatV];
}
export function materialRepeat(key){
 return key==='panel'?[3.6,3.6]:key==='slab'?[2.2,2.2]:key==='paver'?[3,3]:key==='tileRoof'?[1.5,1.5]:key==='metalRoof'?[2,2]:key==='wood'?[2,1.5]:key==='brick'?[2,2]:[2,2];
}

// Subtle material-local ambient darkening. No directional or gameplay data.
// Walls retain their albedo; only the lowest strip receives damp/base shading.
export function facadeAmbient(height,wallHeight){
 const h=Math.max(.01,wallHeight),t=Math.max(0,Math.min(1,height/Math.min(.65,h*.24)));
 return .79+.21*t*t*(3-2*t);
}

// Rendering-only utilities. No change to the position of any scenery object.
export function edgeBlend(offset,length,width,feather=.6){
 const t=Math.max(0,Math.min(1,(width*.5-Math.abs(offset))/Math.max(.01,feather)));
 const e=Math.max(0,Math.min(1,length/Math.max(.01,feather)));
 return t*t*(3-2*t)*e*e*(3-2*e);
}
// A visible skirt joins a model's existing wall base to the rendered ground.
// Geometry is not shared with simulation, collision, or placement logic.
export function visualSkirt(rect,top,sample,transform,aboveSoil=null){
 const vertices=[],uv=[],indices=[];
 const corners=[[-1,-1],[-1,1],[1,1],[1,-1]];
 let base=0,distance=0;
 for(let e=0;e<4;e++){
  const a=corners[e],b=corners[(e+1)%4],length=e%2===0?rect.d:rect.w,n=Math.max(1,Math.ceil(length/1.5));
  for(let i=0;i<=n;i++){
   const t=i/n,lx=rect.x+(a[0]+(b[0]-a[0])*t)*rect.w*.5,lz=rect.z+(a[1]+(b[1]-a[1])*t)*rect.d*.5;
   const q=transform(lx,lz),ground=sample(q.x,q.z),bottom=Math.min(top-.005,ground-.055),u=(distance+length*t)/2;
   aboveSoil?.push(top-ground,bottom-ground);
   vertices.push(q.x,top,q.z,q.x,bottom,q.z);uv.push(u,top/2,u,bottom/2);
  }
  for(let i=0;i<n;i++){const a=base+i*2,b=a+2;indices.push(a,a+1,b,b,a+1,b+1);}
  base+=2*(n+1);distance+=length;
 }
 // Top cap at the plinth level: hidden under walls and landings, it closes the strip beside narrower steps.
 for(const [cx,cz] of corners){const q=transform(rect.x+cx*rect.w*.5,rect.z+cz*rect.d*.5);vertices.push(q.x,top,q.z);uv.push(q.x/2,q.z/2);}
 aboveSoil?.push(1,1,1,1); // Top caps stay clear of the splash band.
 indices.push(base,base+1,base+2,base,base+2,base+3);
 return {vertices,uv,indices};
}

// Measured median sRGB of the supplied color maps, not their normal/roughness maps.
// Texture color is preserved; the paint tint is a restrained multiplier.
export const ART_MAP_MEDIANS=Object.freeze({
 asphalt:[68,56,46],concrete:[148,132,116],gravel:[122,88,63],dirt:[143,130,100],
 forest:[157,128,91],rock:[97,74,43],foundation:[132,116,97],
 brick:[154,129,106],plaster:[171,163,160],metalRoof:[169,178,175],
 tileRoof:[173,143,110],wood:[80,68,59]
});
export function srgbToLinear(v){const c=Math.max(0,Math.min(1,v));return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}
export function mappedTint(rgb,hasMap){
 const channels=[(rgb>>16)&255,(rgb>>8)&255,rgb&255].map(v=>srgbToLinear(v/255));
 return hasMap?channels.map(v=>.72+.28*v):channels;
}
// Median luminance in the same linear color space as Three.js color textures.
export function mapReference(key){
 const c=ART_MAP_MEDIANS[key]||[128,128,128];
 return c.map(v=>srgbToLinear(v/255)).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
}

// Blender kit (scripts/blender/village-kit.py): one kit node with '<name>-near' and '<name>-far' children.
// Geometry is dequantised to float and merged per material; UVs are unpacked from [0,1] to metres / repeat;
// the baked AO in the vertex colour is multiplied by toneFor(role) and, for untextured detail roles, by the
// role's linear colour (so many small parts share one vertex-coloured material).
// roleFor(role) → {material, color:[r,g,b]|null, ao: share of the baked occlusion kept (default 1)}. THREE and mergeGeometries are passed in (pure module).
export const KIT_UV_SPAN=64;
export const KIT_ROLES=[];
export function kitRoleIndex(role){let i=KIT_ROLES.indexOf(role);if(i<0){i=KIT_ROLES.length;KIT_ROLES.push(role);}return i;}
export function kitParts(THREE,mergeGeometries,root,name,roleFor,toneFor=()=>1){
 const node=root?.getObjectByName(name),near=node?.getObjectByName(name+'-near'),far=node?.getObjectByName(name+'-far');
 if(!node||!near||!far)return null;
 const info=typeof node.userData.kit==='string'?JSON.parse(node.userData.kit):node.userData.kit||{};
 const v=new THREE.Vector3(),nm=new THREE.Matrix3();
 function collect(obj){
  const out=new Map();
  obj.traverse(o=>{
   if(!o.isMesh)return;
   const role=String(o.material?.name||'').replace(/\.\d+$/,''),r=roleFor(role);if(!r)throw Error('Unknown kit material '+role+' in '+name);
   const m=r.material,src=o.geometry.attributes,n=src.position.count,p=new Float32Array(n*3),nn=new Float32Array(n*3),uv=new Float32Array(n*2),c=new Float32Array(n*3);
   const rep=m.userData.repeat||[2,2],t=toneFor(role),rgb=r.color||[1,1,1];
   nm.getNormalMatrix(o.matrixWorld);
   for(let i=0;i<n;i++){
    v.fromBufferAttribute(src.position,i).applyMatrix4(o.matrixWorld);p[i*3]=v.x;p[i*3+1]=v.y;p[i*3+2]=v.z;
    v.fromBufferAttribute(src.normal,i).applyMatrix3(nm).normalize();nn[i*3]=v.x;nn[i*3+1]=v.y;nn[i*3+2]=v.z;
    uv[i*2]=(src.uv.getX(i)-.5)*KIT_UV_SPAN/rep[0];uv[i*2+1]=(src.uv.getY(i)-.5)*KIT_UV_SPAN/rep[1];
    const a=(src.color?1-(r.ao??1)*(1-src.color.getX(i)):1)*t;/* r.ao: share of the baked occlusion kept */c[i*3]=a*rgb[0];c[i*3+1]=a*rgb[1];c[i*3+2]=a*rgb[2];
   }
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3));g.setAttribute('normal',new THREE.BufferAttribute(nn,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.setAttribute('color',new THREE.BufferAttribute(c,3));
   if(SCENE_PROFILE.walk&&r.color){
    paintedFrames(m);
    g.setAttribute('frameMask',new THREE.BufferAttribute(new Uint8Array(n).fill(role==='frame'?1:role==='sill'||role==='metal'?2:0),1));
   }
   // Which kit role each vertex came from (destruction tells glass, walls and roofs apart after merging).
   g.setAttribute('kitRole',new THREE.BufferAttribute(new Uint8Array(n).fill(kitRoleIndex(role)),1));
   const index=o.geometry.index?Uint32Array.from(o.geometry.index.array):Uint32Array.from({length:n},(_,i)=>i);g.setIndex(new THREE.BufferAttribute(index,1));
   (out.get(m)||out.set(m,[]).get(m)).push(g);
  });
  return out;
 }
 const merge=source=>{const out=[];for(const [material,list] of source){const geometry=mergeGeometries(list,false);for(const g of list)g.dispose();if(!geometry)throw Error('Kit merge failed '+name);out.push({geometry,material,matrix:new THREE.Matrix4()});}return out;};
 const parts=merge(collect(near)),lodParts=merge(collect(far));
 const bounds=new THREE.Box3();for(const p of parts){p.geometry.computeBoundingBox();bounds.union(p.geometry.boundingBox);}
 const size=bounds.getSize(new THREE.Vector3()),mid=bounds.getCenter(new THREE.Vector3());
 for(const {geometry:g,material} of [...parts,...lodParts]){
  g.translate(-mid.x,-bounds.min.y,-mid.z);
  material.userData.finishOrigin?.set([mid.x,bounds.min.y,mid.z]);
  if(material.userData.interior){
   const bounds=paneBounds(g.attributes.position,g.attributes.normal,g.index.array);
   g.setAttribute('pane',new THREE.BufferAttribute(bounds,4));
  }
 }
 const shift=r=>({x:r.x-mid.x,z:r.z-mid.z,w:r.w,d:r.d}),fr=info.front;
 return {parts,lodParts,size,baseRects:(info.baseRects||[]).map(shift),
  anchors:fr?{front:{x0:fr.x0-mid.x,x1:fr.x1-mid.x,z:fr.z-mid.z,eave:fr.eave-bounds.min.y}}:undefined};
}
// Linear colour of an sRGB hex, for kit detail roles.
export function kitColor(hex){return [(hex>>16)&255,(hex>>8)&255,hex&255].map(v=>srgbToLinear(v/255));}

// ---- First-person building shading (walk profile only; the flight view keeps its look) ----
// SCENE_PROFILE.walk is set by the first-person page before the scenery is built.
export const SCENE_PROFILE={walk:false,range:{value:1}};
// Walking detail distances (metres). Other detail systems and flight LODs are unchanged.
export const WALK_LOD=Object.freeze({tree:95,treeHysteresis:12,treeCap:72,treeTriangles:400000,apartment:260,house:175,buildingHysteresis:20});
export function walkDetailDistance(base,quality,retained=false,hysteresis=0){
 return base*quality+(retained?hysteresis:0);
}
export function walkTreeCap(tris){
 return Math.min(WALK_LOD.treeCap,Math.floor(WALK_LOD.treeTriangles/Math.max(1,tris)));
}
// Keep the trim batch intact. Reuse one byte for plain trim, enamel frames and exposed sheet metal.
function paintedFrames(m){
 if(m.userData.paintedFrames)return;
 m.userData.paintedFrames=true;
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
 m.onBeforeCompile=function(shader,r){
  previous.call(this,shader,r);
  const vary='varying float vTrimKind;\n';
  shader.vertexShader=vary+'attribute float frameMask;\n'+shader.vertexShader.replace('#include <color_vertex>',`#include <color_vertex>
   vTrimKind=frameMask;
   #if defined(USE_INSTANCING) && defined(USE_COLOR)
    float owner=fract(dot(instanceMatrix[3].xz,vec2(.371,.219)));
    float floorId=floor((position.y-.7)/2.8);
    float paint=fract(owner+.381*floorId);
    vec3 enamel=paint<.17?vec3(.51,.67,.68):paint<.34?vec3(.78,.69,.54):vec3(1.,.994,.966);
    if(frameMask==1.)vColor.rgb*=enamel;
   #endif`);
  shader.fragmentShader=vary+shader.fragmentShader
   .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    float trimFade=1.-smoothstep(7.,26.,length(vViewPosition));
    if(vTrimKind>.5)roughnessFactor=mix(roughnessFactor,vTrimKind>1.5?.53:.65,trimFade);`)
   .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
    if(vTrimKind>1.5)metalnessFactor=.32*trimFade;`);
 };
 m.customProgramCacheKey=()=>key+'|painted-frames-v2';
}

// Material clones belonging to stationary cars only. Their geometry is already
// centred on the axles in XZ and has y=0 at the bottom of the tyres.
export function parkedFinish(m){
 if(!SCENE_PROFILE.walk||!m.isMeshStandardMaterial||m.transparent||m.userData.parkedFinish)return;
 m.userData.parkedFinish=true;
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
 m.onBeforeCompile=function(shader,r){
  previous.call(this,shader,r);
  shader.vertexShader='varying vec3 vParked; varying float vOwner;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   vParked=position;vOwner=.5;
   #ifdef USE_INSTANCING
    vParked*=length(instanceMatrix[1].xyz);
    vOwner=fract(dot(instanceMatrix[3].xz,vec2(.3763,.1717)));
   #endif`);
  shader.fragmentShader='varying vec3 vParked; varying float vOwner;\n'+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
   float dust=(1.-smoothstep(.13,.74,vParked.y))*(.045+.15*vOwner);
   dust*=.86+.14*sin(dot(vParked,vec3(13.,8.,17.))+vOwner);
   vec3 paint=vOwner<.3?vec3(.71,.84,.94):vOwner<.6?vec3(.94,.80,.69):vec3(.91,.95,.86);
   diffuseColor.rgb=mix(diffuseColor.rgb*paint,vec3(.19,.157,.116),dust);
   roughnessFactor=mix(roughnessFactor,.86,dust*1.7);`);
 };
 m.customProgramCacheKey=()=>key+'|parked-summer';
}

// Shared with countryside-props setNight: 0 by day, 1 at night (rooms light up).
export const INTERIOR_NIGHT={value:0};
const WEATHER_VS_PARS='varying vec3 vWeatherPos;varying float vWeatherY;varying float vWeatherSeed;\n';
const WEATHER_VS=`
 {vec4 wp=vec4(transformed,1.0);
 #ifdef USE_INSTANCING
  wp=instanceMatrix*wp;
 #endif
  vWeatherPos=(modelMatrix*wp).xyz;vWeatherY=transformed.y;vWeatherSeed=0.0;
 #ifdef USE_INSTANCING
  vWeatherSeed=fract(dot(instanceMatrix[3].xz,vec2(.0731,.1173)));
 #endif
 }`;
const WEATHER_FS_PARS=`varying vec3 vWeatherPos;varying float vWeatherY;varying float vWeatherSeed;uniform float weatherStrength;uniform float weatherKind;
float wHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float wNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(wHash(i),wHash(i+vec2(1,0)),f.x),mix(wHash(i+vec2(0,1)),wHash(i+vec2(1,1)),f.x),f.y);}
`;
const WEATHER_FS=`
 {vec3 p=vWeatherPos;float h=dot(p.xz,vec2(.85,.53)),luma=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
  float blotch=wNoise(p.xz*.09+p.y*.05)*.6+wNoise(vec2(h*.37,p.y*.29))*.4;
  float amount;vec3 dirt;
  if(weatherKind<.5){ // walls: rain streaks, splash zone, stains; paint a little faded
   // Streaks differ per building and are not evenly spaced (two incommensurate scales, warped).
   float sd=vWeatherSeed*97.0,warp=wNoise(vec2(h*.31+sd,p.y*.07))*1.7;
   float streak=wNoise(vec2(h*2.3+warp+sd,p.y*.16+sd*.3))*wNoise(vec2(h*.71+4.1+sd*.7,p.y*.055));
   streak=smoothstep(.24,.66,streak)*(.55+.45*wNoise(vec2(h*.13+sd,3.7)));
   float splash=1.0-smoothstep(.05,1.25,vWeatherY);
   amount=streak*.23+splash*.32+(blotch-.5)*.25;
   // Small areas of newer mineral render, most often near the plinth.
   vec2 renderUV=vec2(h*.54+sd,vWeatherY*1.46);
   float coat=smoothstep(.82,.91,wHash(floor(renderUV)))*(1.-smoothstep(.4,2.4,vWeatherY));
   coat*=1.-smoothstep(.40,.49,max(abs(fract(renderUV.x)-.5),abs(fract(renderUV.y)-.5))+.035*warp);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(luma*1.18,luma*1.15,luma*1.08),coat*.45);
   dirt=vec3(.46,.42,.35)*luma*1.05;
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(luma),.16);
  }else{ // roofs and concrete: moss, rust or soot patches
   float patchy=smoothstep(.5,.85,wNoise(p.xz*.42)*.7+wNoise(p.xz*1.7)*.3);
   amount=patchy*.45+(blotch-.5)*.25;
   dirt=weatherKind<1.5?vec3(.34,.22,.13)*luma*1.7:vec3(.30,.33,.22)*luma*1.4;
  }
  diffuseColor.rgb=mix(diffuseColor.rgb,dirt,clamp(amount,0.0,.72)*weatherStrength);
  diffuseColor.rgb*=.93+.14*blotch;}
`;
// Metric finish on residential kit pieces. Keep the Blender origin even when
// kitParts centres a building including its off-centre porches and balconies.
const FINISH_VARYING='varying vec3 vFinish;\n';
const FINISH_VS=`
 vec3 localWall=position+finishOrigin;
 vFinish=vec3(abs(normal.z)>.5?localWall.x:localWall.z,localWall.y,normal.z);`;
const FINISH_FS=`
 float nearWall=1.-smoothstep(7.,37.,length(vViewPosition)/finishRange);
 float fineGrain=0.;
 float grainFade=1.-smoothstep(.45,1.45,28.*length(fwidth(vFinish.xy)));
 if(nearWall>0.){
  vec2 wall=vFinish.xy;
  vec2 offset=vec2(vWeatherSeed*39.,0.);
  float grain=wNoise(wall*28.+offset);
  float irregular=wNoise(wall*4.6+offset);
  fineGrain=(grain-.5)*nearWall*grainFade;
  float wetFoot=(1.-smoothstep(.03,.51,wall.y+.18*(irregular-.5)))*nearWall;
  diffuseColor.rgb*=1.+fineGrain*.19+nearWall*(irregular-.5)*.095;
  diffuseColor.rgb*=1.-wetFoot*vec3(.23,.22,.20);
  if(panelSize.x>0.){
   // Seams and 1.5 m sills match b_panel in settlement-kit.py.
   bool front=abs(vFinish.z)>.5;
   float span=front?panelSize.x:panelSize.y;
   float bay=front?3.2:span*.25;
   vec2 unit=vec2(bay,2.8);
   vec2 grid=(wall+vec2(span*.5,-.7))/unit;
   vec2 edge=fract(grid)*unit;
   vec2 border=min(edge,unit-edge);
   float batch=wHash(floor(grid)+offset);
   float seam=1.-smoothstep(.012,.109,min(border.x,border.y)+.033*(irregular-.5));
   vec3 batchTint=mix(vec3(.916,.934,.947),vec3(1.082,1.057,1.016),batch);
   diffuseColor.rgb*=mix(vec3(1.),batchTint*(1.-.16*seam),nearWall);
   float centre=(floor(grid.x)+.5)*bay;
   float stair=abs(fract(centre/panelSize.z)-.5)*panelSize.z;
   bool opening=vFinish.z<0.?stair>=bay*.55:(grid.y<1.||mod(floor(grid.x),3.)!=1.);
   if(front&&opening&&edge.y<.90){
    float down=.9-edge.y;
    float lip=abs(edge.x-bay*.5)+.04*(irregular-.5);
    float drip=(1.-smoothstep(.01,.11,abs(lip-.75)))*(1.-smoothstep(.0,.82,down));
    float under=(1.-smoothstep(.71,.92,lip))*(1.-smoothstep(.0,.24,down));
    diffuseColor.rgb*=1.-nearWall*(.21*under+.23*drip*(.27+batch));
   }
  }
 }`;
const FINISH_NORMAL=`
 #ifdef USE_NORMALMAP_TANGENTSPACE
 if(nearWall>0.){
  vec2 pores=texture2D(normalMap,vNormalMapUv*4.37+vWeatherSeed).xy*2.-1.;
  normal=normalize(normal+(tbn[0]*pores.x+tbn[1]*pores.y)*(.32*nearWall));
 }
 #endif`;
// kind: 0 wall, 1 metal roof (rust), 2 concrete/stone (moss and soot).
export function weatherMaterial(m,{strength=1,kind=0,residential=null,panel=false}={}){
 if(!SCENE_PROFILE.walk||m.userData.weathered)return m;m.userData.weathered=true;
 const origin=residential?(m.userData.finishOrigin=new Float32Array(3)):null;
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
 m.onBeforeCompile=function(shader,r){previous.call(this,shader,r);
  shader.uniforms.weatherStrength={value:strength};shader.uniforms.weatherKind={value:kind};
  shader.vertexShader=WEATHER_VS_PARS+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>'+WEATHER_VS);
  shader.fragmentShader=WEATHER_FS_PARS+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>'+WEATHER_FS);
  if(!residential)return;
  const {width,depth,height}=residential;
  const sections=Math.max(1,Math.round(width/(height>20?14:15)));
  shader.uniforms.finishOrigin={value:origin};
  shader.uniforms.finishRange=SCENE_PROFILE.range;
  shader.uniforms.panelSize={value:new Float32Array([panel?width:0,depth,width/sections])};
  shader.vertexShader=FINISH_VARYING+'uniform vec3 finishOrigin;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>'+FINISH_VS);
  shader.fragmentShader=FINISH_VARYING+'uniform vec3 panelSize;uniform float finishRange;\n'+shader.fragmentShader
   .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>'+FINISH_FS+'\n roughnessFactor=clamp(roughnessFactor+.18*fineGrain,.28,1.);')
   .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>'+FINISH_NORMAL);
 };
 m.customProgramCacheKey=()=>key+'|weather-v3-'+kind+'-'+strength+(residential?'|residential':'');
 return m;
}
// The Blender mesh has a separate connected surface for each opening. Bake
// its horizontal and vertical limits once, so that a curtain or partition
// never cuts a window in two when the facade bay spacing changes.
export function paneBounds(position,normal,index){
 const n=position.count,parents=Uint32Array.from({length:n},(_,i)=>i);
 function root(i){
  while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}
  return i;
 }
 for(let i=0;i<index.length;i+=3){
  const r=root(index[i]);
  parents[root(index[i+1])]=r;
  parents[root(index[i+2])]=r;
 }
 const out=new Float32Array(n*4),limits=new Map();
 for(let i=0;i<n;i++){
  const u=Math.abs(normal.getZ(i))>Math.abs(normal.getX(i))?position.getX(i):position.getZ(i);
  const v=position.getY(i),r=root(i),b=limits.get(r);
  if(!b)limits.set(r,[u,v,u,v]);
  else{
   b[0]=Math.min(b[0],u);b[1]=Math.min(b[1],v);
   b[2]=Math.max(b[2],u);b[3]=Math.max(b[3],v);
  }
 }
 for(let i=0;i<n;i++)out.set(limits.get(root(i)),i*4);
 return out;
}

const ROOM_VARYINGS=`
 varying vec3 vRoomPos;
 varying vec3 vRoomEye;
 varying vec3 vRoomNormal;
 varying vec4 vPane;
 varying float vRoomSeed;
`;
const INTERIOR_VS_PARS=ROOM_VARYINGS+'attribute vec4 pane;\n';
const INTERIOR_VS=`
 {mat4 im=modelMatrix;
 #ifdef USE_INSTANCING
  im=modelMatrix*instanceMatrix;
 #endif
  vRoomPos=transformed;
  vRoomEye=(inverse(im)*vec4(cameraPosition,1.0)).xyz;
  vRoomNormal=objectNormal;
  vPane=pane;
  vRoomSeed=fract(dot(im[3].xz,vec2(.117,.231)));}`;
const INTERIOR_FS_PARS=ROOM_VARYINGS+`
uniform float interiorNight;
float rHash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
vec3 roomColor(vec3 pos,vec3 n){
 bool zFace=abs(n.z)>abs(n.x);
 vec3 ray=normalize(pos-vRoomEye);
 vec3 d=vec3(zFace?ray.x:ray.z,ray.y,-dot(ray,normalize(n)));
 if(d.z<=.001)return vec3(0.);
 vec2 paneSize=max(vPane.zw-vPane.xy,vec2(.06));
 vec2 center=(vPane.xy+vPane.zw)*.5;
 vec2 p=vec2(zFace?pos.x:pos.z,pos.y)-center;
 float id=rHash(vec3(floor(center*10.+.37),floor(vRoomSeed*47.)));
 bool shop=paneSize.x>3.&&paneSize.y>1.9;
 vec2 halfRoom=max(vec2(1.6,1.4),paneSize*.5+.54);
 vec2 t=(halfRoom-p*sign(d.xy))/max(abs(d.xy),vec2(.0001));
 float depth=(shop?5.:3.6)/d.z;
 float hit=min(depth,min(t.x,t.y));
 vec2 q=(p+d.xy*hit)/halfRoom;
 vec3 wall=mix(vec3(.58,.48,.36),vec3(.39,.5,.48),fract(id*7.3));
 vec3 c=wall;
 if(hit==depth){
  // Framed print, sideboard and skirting, all on the back wall.
  vec2 frame=abs(q-vec2(id-.5,.19));
  if(frame.x<.26&&frame.y<.195)c=frame.x<.23&&frame.y<.16?vec3(.36,.32,.21):vec3(.11,.068,.043);
  if(q.y<-.42&&abs(q.x+.23)<.59)c=vec3(.18,.106,.067);
  if(q.y<-.91)c*=.36;
 }else if(t.x<t.y)c*=.64;
 else c=d.y>0.?vec3(.75,.71,.65):vec3(.19,.124,.073);
 c*=mix(.9,.44,hit/depth);
 float lit=(shop?1.:step(id,.4))*interiorNight;
 vec3 light=vec3(shop?.135:mix(.074,.16,fract(id*13.1)))*(1.-interiorNight)+vec3(1.,.68,.38)*lit+vec3(.009);
 if(shop){
  // A row of stocked shelves set behind the display window.
  vec2 s=p+d.xy*(1.12/d.z);
  if(abs(s.x)<1.86&&s.y<.69&&s.y>-.99){
   vec2 cell=s*vec2(7.,3.);
   float k=rHash(vec3(floor(cell),id));
   if(fract(cell.y)<.095)c=vec3(.34,.23,.14);
   else if(fract(cell.x)<.88&&fract(cell.y)<.56+.33*k)
    c=mix(vec3(.61,.23,.10),vec3(.26,.45,.29),k)*(.4+.6*step(.34,fract(cell.y)));
  }
 }else{
  // Pleated fabric hangs 12 cm behind the glass, at different widths per household.
  vec2 cloth=p+d.xy*(.12/d.z);
  float u=cloth.x/paneSize.x+.5;
  float fold=cos(cloth.x*48.+.35*sin(cloth.y*3.));
  float coverage=.12+.29*fract(id*11.7)+.008*fold;
  if(fract(id*3.95)<.19&&cloth.y>paneSize.y*(.09+.30*fract(id*39.))){
   c=vec3(.51,.48,.39)*(.89+.07*cos(cloth.y*93.));
  }else if(u<coverage||u>1.-coverage*.72){
   vec3 linen=mix(vec3(.76,.68,.57),vec3(.34,.46,.5),fract(id*5.9));
   c=linen*(.78+.21*fold)*mix(1.,.55,lit);
  }
 }
 return c*light;
}
`;
export function interiorGlass(m){
 if(!SCENE_PROFILE.walk||m.userData.interior)return m;m.userData.interior=true;m.envMapIntensity*=1.13;
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
 m.onBeforeCompile=function(shader,r){previous.call(this,shader,r);
  shader.uniforms.interiorNight=INTERIOR_NIGHT;
  shader.uniforms.glassRange=SCENE_PROFILE.range;
  shader.vertexShader=INTERIOR_VS_PARS+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>'+INTERIOR_VS);
  shader.fragmentShader='uniform float glassRange;\n'+INTERIOR_FS_PARS+shader.fragmentShader
   .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    // Rain leaves a thin film inside the frame, concentrated at the lower corners.
    float glassNear=1.-smoothstep(5.,21.,length(vViewPosition)/glassRange);
    if(glassNear>0.){
     vec2 xy=vec2(abs(vRoomNormal.z)>abs(vRoomNormal.x)?vRoomPos.x:vRoomPos.z,vRoomPos.y);
     vec2 margin=min(xy-vPane.xy,vPane.zw-xy);
     float film=1.-smoothstep(.056,.146,min(margin.x,margin.y));
     float ledge=1.-smoothstep(.04,.23,xy.y-vPane.y);
     float wash=rHash(vec3(floor((vPane.xy+vPane.zw)*5.+.37),vRoomSeed));
     float dust=(film*.63+ledge*.37)*(.6+.4*wash);
     roughnessFactor+=glassNear*(.08*(wash-.5)+.21*dust);
     diffuseColor.rgb+=glassNear*dust*vec3(.038,.033,.026);
    }`)
   .replace('#include <color_fragment>','#include <color_fragment>\n diffuseColor.rgb*=.06;')
   .replace('#include <opaque_fragment>',`{vec3 vd=normalize(vViewPosition);float cosT=abs(dot(normalize(normal),vd));float fres=.04+.96*pow(1.0-cosT,5.0);
     outgoingLight=outgoingLight+roomColor(vRoomPos,vRoomNormal)*(1.0-fres);}
 #include <opaque_fragment>`);};
 m.customProgramCacheKey=()=>key+'|interior-v3';
 return m;
}
