// Visual-only synthetic landscape material. No geographic imagery or gameplay changes.
import { elevation, vegetation } from '../world-pack.mjs';
import { hash, noise, smooth, mix, fieldAt, shelterAt, villageForTile, surfaceAt } from '../countryside-layout.mjs';
export const ART_RESOLUTIONS=[2048,1024,512];
export const SURFACE_MASK_SIZE=512;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
// Crops, stubble, ploughed soil, meadow, dry pasture and mixed grass.
const palette=[[108,119,82],[149,132,96],[125,105,81],[91,111,80],[137,128,91],[102,118,84]];
function macro(p,x,z,village){
 const s=p.seed,h=elevation(p,x,z),forest=vegetation(p,x,z),field=fieldAt(p,x,z),{fx,fz,gap}=field;
 const m=surfaceAt(p,x,z,field,h,forest,village),c=palette[m.kind];
 const boundary=1-smooth(clamp(gap*17));
 const angle=hash(fx,fz,s+93)*Math.PI,axis=x*Math.cos(angle)+z*Math.sin(angle),along=-x*Math.sin(angle)+z*Math.cos(angle);
 const rowPeriod=[11,16,14,22,20,18][m.kind],row=Math.cos(axis*2*Math.PI/rowPeriod);
 const crop=(m.kind===0||m.kind===1||m.kind===2)?1:.30;
 const broad=(noise(x/115,z/115,s+94)-.5)*19+(noise(x/24,z/24,s+95)-.5)*9;
 const patch=noise(x/35,z/35,s+219),headland=smooth(clamp(gap*22));
 const rows=row*(3.2*crop)*headland+(noise(axis/8,along/48,s+220)-.5)*6*crop;
 const dryPatch=smooth(clamp((patch-.54)/.29))*(m.kind===0?.32:.20);
 const f=Math.max(smooth(clamp((forest-.10)/.66)),shelterAt(p,x,z,field,h)*.75)*(1-m.road)*(1-m.yard*.90);
 const canopy=(noise(x/18,z/18,s+96)-.5)*37+(noise(x/6,z/6,s+97)-.5)*16;
 const litter=(noise(x/10,z/10,s+224)-.5)*13;
 const woods=[62+canopy*.76+litter*.7,79+canopy*.76+litter*.7,56+canopy*.65+litter*.7];
 const soil=[133,116,92], shoulder=[126,117,98], asphalt=[[91,88,83],[138,130,116],[126,114,98],[121,106,86]][Math.round(m.roadType*3)];
 const land=c.map((v,k)=>{
   let q=mix(v+broad+rows-boundary*4,soil[k]+broad,dryPatch);
   q=mix(q,woods[k],f);const garden=[95+patch*21,112+patch*22,79+patch*16];q=mix(q,garden[k]+broad*.68+rows*.15,m.yard*.82);
   q=mix(q,[104,104,73][k]+broad*.5,m.garden*.84);
   q=mix(q,[137,124,103][k]+broad*.45,m.court*.72);
   q=mix(q,shoulder[k]+broad*.4,m.verge*.78);
   q=mix(q,asphalt[k]+broad*.22,m.road*.94);
   return mix([102,111,83][k],q,smooth(clamp((h+2)/8)));
 });
 // RGBA material weights: dry soil, road core, rough verge, forest litter.
 const soilWeight=clamp(((m.kind===2?.9:m.kind===1?.48:.12)+dryPatch)*(1-.64*m.yard)+m.garden*.35+m.court*.30);
 return [...land,mix(soilWeight*(1-f),m.roadType,m.road),m.road,m.verge,f];
}
// One world-space lattice per tile. Shared edges have exactly the same samples;
// colour and material channels are filtered separately and use the same UVs.
export function makeArt(p,tx,tz,lod){
 const n=ART_RESOLUTIONS[lod];if(!n)throw Error('Unknown art LOD');const s=p.tileSize,m=512,stride=m+1,C=7,grid=new Float32Array(stride*stride*C),village=villageForTile(p,tx,tz);
 for(let j=0;j<=m;j++)for(let i=0;i<=m;i++)grid.set(macro(p,(tx+i/m)*s,(tz+j/m)*s,village),(j*stride+i)*C);
 const bytes=new Uint8Array(n*n*4),mask=new Uint8Array(SURFACE_MASK_SIZE**2*4),originX=tx*s,originZ=tz*s;
 function gridSample(i,j,size,out,k0,count,isColor){
   const u=i*m/(size-1),v=j*m/(size-1),gi=Math.min(m-1,Math.floor(u)),gj=Math.min(m-1,Math.floor(v)),fx=u-gi,fy=v-gj,a=(gj*stride+gi)*C,b=a+stride*C;
   const x=originX+i*s/(size-1),z=originZ+j*s/(size-1);
   const fine=isColor?(noise(x/5,z/5,p.seed+111)-.5)*7+(hash(Math.round(x*4),Math.round(z*4),p.seed+112)-.5)*2:0;
   const at=((size-1-j)*size+i)*4;
   for(let k=0;k<count;k++){const k1=k+k0,c=mix(mix(grid[a+k1],grid[a+C+k1],fx),mix(grid[b+k1],grid[b+C+k1],fx),fy);out[at+k]=Math.round(clamp(isColor?c+fine:c*255,0,255));}if(isColor)out[at+3]=255;
 }
 for(let j=0;j<n;j++)for(let i=0;i<n;i++)gridSample(i,j,n,bytes,0,3,true);
 for(let j=0;j<SURFACE_MASK_SIZE;j++)for(let i=0;i<SURFACE_MASK_SIZE;i++)gridSample(i,j,SURFACE_MASK_SIZE,mask,3,4,false);
 return {width:n,height:n,bytes,mask,maskSize:SURFACE_MASK_SIZE};
}

// Shared with the fictional aerial map; keep the game art generator unchanged.
export {macro as sampleLandscape};
