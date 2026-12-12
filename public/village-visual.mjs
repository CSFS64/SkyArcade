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
 return {family,index,compound,wallH:.51+.11*r(1),roofH:.21+.12*r(2),overhang:.12+.12*r(3),hip:r(4)>.48,windows:2+Math.floor(r(5)*3),wing:compound||r(6)>.63,wingRatio:.55+.22*r(7),chimney:r(8)>.2,facadeTone:.88+.12*r(9),roofTone:.82+.18*r(10),eaveDepth:.10+.08*r(11),shutters:r(12)>.62};
}
// Assign style coherently in each decorative scene, retaining imported art as a mix.
export function selectVisual(family,home,seed){
 if(home.kind==='apartment')return null;
 const r=artNoise(seed,Math.round(home.roof*100000)+31);
 if(r<.32)return null;
 const index=Math.min(5,Math.floor(artNoise(seed,Math.round(home.roof*100000)+53)*6));
 return originalVariant(family,index,home.assetId==='farm-house');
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
