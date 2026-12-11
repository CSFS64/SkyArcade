// Visual-only synthetic landscape material. No geographic imagery or gameplay changes.
import { elevation, vegetation } from '../world-pack.mjs';
import { hash, noise, smooth, mix, fieldAt, shelterAt, villageForTile, surfaceAt } from '../countryside-layout.mjs';
export const ART_RESOLUTIONS=[2048,1024,512];
export const SURFACE_MASK_SIZE=512;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
// Crops, stubble, ploughed soil, meadow, dry pasture and mixed grass.
const palette=[[111,119,65],[161,139,91],[125,93,64],[87,107,62],[145,127,79],[105,120,74]];
// An independent, decorative silver-print palette. Values are ink tones,
 // not physical properties of the landscape or simulated sensor readings.
export function printTone(fieldVariation,paperVariation,rowMark){
 return clamp(.085+.38*clamp(fieldVariation)+.075*(clamp(paperVariation)-.5)+.025*clamp(rowMark,-1,1),.035,.55);
}
function macro(p,x,z,village){
 const s=p.seed,h=elevation(p,x,z),forest=vegetation(p,x,z),field=fieldAt(p,x,z),{fx,fz,gap}=field;
 const m=surfaceAt(p,x,z,field,h,forest,village),c=palette[m.kind];
 const boundary=1-smooth(clamp(gap*17));
 const angle=hash(fx,fz,s+93)*Math.PI,axis=x*Math.cos(angle)+z*Math.sin(angle),along=-x*Math.sin(angle)+z*Math.cos(angle);
 const rowPeriod=[11,16,14,22,20,18][m.kind],row=Math.cos(axis*2*Math.PI/rowPeriod);
 const crop=(m.kind===0||m.kind===1||m.kind===2)?1:.30;
 const broad=(noise(x/115,z/115,s+94)-.5)*26+(noise(x/24,z/24,s+95)-.5)*13;
 const patch=noise(x/35,z/35,s+219),headland=smooth(clamp(gap*22));
 const rows=row*(4.8*crop)*headland+(noise(axis/8,along/48,s+220)-.5)*9*crop;
 const dryPatch=smooth(clamp((patch-.54)/.29))*(m.kind===0?.32:.20);
 const f=Math.max(smooth(clamp((forest-.10)/.66)),shelterAt(p,x,z,field,h)*.75)*(1-m.road)*(1-m.yard*.90);
 const canopy=(noise(x/18,z/18,s+96)-.5)*37+(noise(x/6,z/6,s+97)-.5)*16;
 const litter=(noise(x/10,z/10,s+224)-.5)*13;
 const woods=[57+canopy+litter,70+canopy+litter,43+canopy*.76+litter];
 const soil=[135,111,78], shoulder=[124,110,81], asphalt=[[83,83,80],[137,133,120],[132,118,96],[119,96,68]][Math.round(m.roadType*3)];
 const land=c.map((v,k)=>{
   let q=mix(v+broad+rows-boundary*4,soil[k]+broad,dryPatch);
   q=mix(q,woods[k],f);q=mix(q,soil[k]+broad*.5,m.yard*.54);
   q=mix(q,shoulder[k]+broad*.4,m.verge*.78);
   q=mix(q,asphalt[k]+broad*.22,m.road*.94);
   return mix([102,111,83][k],q,smooth(clamp((h+2)/8)));
 });
 // RGBA material weights: dry soil, road core, rough verge, forest litter.
 const soilWeight=clamp((m.kind===2?.9:m.kind===1?.48:.12)+dryPatch);
 const print=printTone(hash(fx,fz,s+317),noise(x/90,z/90,s+318),row*headland);
 return [...land,mix(soilWeight*(1-f),m.roadType,m.road),m.road,m.verge,f,print];
}
// One world-space lattice per tile. Shared edges have exactly the same samples;
// colour and material channels are filtered separately and use the same UVs.
export function makeArt(p,tx,tz,lod){
 const n=ART_RESOLUTIONS[lod];if(!n)throw Error('Unknown art LOD');const s=p.tileSize,m=512,stride=m+1,C=8,grid=new Float32Array(stride*stride*C),village=villageForTile(p,tx,tz);
 for(let j=0;j<=m;j++)for(let i=0;i<=m;i++)grid.set(macro(p,(tx+i/m)*s,(tz+j/m)*s,village),(j*stride+i)*C);
 const bytes=new Uint8Array(n*n*4),mask=new Uint8Array(SURFACE_MASK_SIZE**2*4),print=new Uint8Array(SURFACE_MASK_SIZE**2),originX=tx*s,originZ=tz*s;
 function gridSample(i,j,size,out,k0,count,isColor){
   const u=i*m/(size-1),v=j*m/(size-1),gi=Math.min(m-1,Math.floor(u)),gj=Math.min(m-1,Math.floor(v)),fx=u-gi,fy=v-gj,a=(gj*stride+gi)*C,b=a+stride*C;
   const x=originX+i*s/(size-1),z=originZ+j*s/(size-1);
   const fine=isColor?(noise(x/5,z/5,p.seed+111)-.5)*12+(hash(Math.round(x*4),Math.round(z*4),p.seed+112)-.5)*5:0;
   const at=((size-1-j)*size+i)*4;
   for(let k=0;k<count;k++){const k1=k+k0,c=mix(mix(grid[a+k1],grid[a+C+k1],fx),mix(grid[b+k1],grid[b+C+k1],fx),fy);out[at+k]=Math.round(clamp(isColor?c+fine:c*255,0,255));}if(isColor)out[at+3]=255;
 }
 for(let j=0;j<n;j++)for(let i=0;i<n;i++)gridSample(i,j,n,bytes,0,3,true);
 for(let j=0;j<SURFACE_MASK_SIZE;j++)for(let i=0;i<SURFACE_MASK_SIZE;i++)gridSample(i,j,SURFACE_MASK_SIZE,mask,3,4,false);
 // One byte per texel, independent from the RGB artwork. Same world-space lattice.
 for(let j=0;j<SURFACE_MASK_SIZE;j++)for(let i=0;i<SURFACE_MASK_SIZE;i++){
  const u=i*m/(SURFACE_MASK_SIZE-1),v=j*m/(SURFACE_MASK_SIZE-1);
  const gi=Math.min(m-1,Math.floor(u)),gj=Math.min(m-1,Math.floor(v)),fx=u-gi,fy=v-gj,a=(gj*stride+gi)*C+7,b=a+stride*C;
  const tone=mix(mix(grid[a],grid[a+C],fx),mix(grid[b],grid[b+C],fx),fy);
  print[(SURFACE_MASK_SIZE-1-j)*SURFACE_MASK_SIZE+i]=Math.round(clamp(tone)*255);
 }
 return {width:n,height:n,bytes,mask,maskSize:SURFACE_MASK_SIZE,print};
}
