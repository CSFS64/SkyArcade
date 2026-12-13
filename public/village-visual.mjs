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
export function selectVisual(family,home,seed){
 if(home.kind!=='house')return null;
 const r=artNoise(seed,Math.round(home.roof*100000)+31);
 if(r<.32)return null;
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
 return key==='tileRoof'?[1.5,1.5]:key==='metalRoof'?[2,2]:key==='wood'?[2,1.5]:key==='brick'?[2,2]:[2,2];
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
export function visualSkirt(rect,top,sample,transform){
 const vertices=[],uv=[],indices=[];
 const corners=[[-1,-1],[-1,1],[1,1],[1,-1]];
 let base=0,distance=0;
 for(let e=0;e<4;e++){
  const a=corners[e],b=corners[(e+1)%4],length=e%2===0?rect.d:rect.w,n=Math.max(1,Math.ceil(length/1.5));
  for(let i=0;i<=n;i++){
   const t=i/n,lx=rect.x+(a[0]+(b[0]-a[0])*t)*rect.w*.5,lz=rect.z+(a[1]+(b[1]-a[1])*t)*rect.d*.5;
   const q=transform(lx,lz),ground=sample(q.x,q.z),bottom=Math.min(top-.005,ground-.055),u=(distance+length*t)/2;
   vertices.push(q.x,top,q.z,q.x,bottom,q.z);uv.push(u,top/2,u,bottom/2);
  }
  for(let i=0;i<n;i++){const a=base+i*2,b=a+2;indices.push(a,a+1,b,b,a+1,b+1);}
  base+=2*(n+1);distance+=length;
 }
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
