// Orthographic, fictional-world aerial map. All placement comes from the game generator.
import {contains,elevation,vegetation,hasTile} from './world-pack.mjs';
import {villageForTile,scenicRoadPaths,fieldAt,shelterAt,hash,noise} from './countryside-layout.mjs';
import {BUILDING_ASSETS} from './building-assets.mjs';
import {SETTLEMENT_BY_ID,SETTLEMENT_PROXIES} from './settlement-catalog.mjs';
import {sampleLandscape} from './assets/landscape-art.js';
import {forestLists} from './scene-build.mjs';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),mix=(a,b,t)=>a+(b-a)*t;
const assets={...Object.fromEntries(BUILDING_ASSETS.map(a=>[a.id,a])),...SETTLEMENT_BY_ID};
const fields=[[108,119,82],[149,132,96],[125,105,81],[91,111,80],[137,128,91],[102,118,84]];
export const OVERVIEW_SIZE=1280;
export function mapBounds(w){if(w.generator==='legacy-island-v1')return {minX:-4600,maxX:4600,minZ:-4600,maxZ:4600};const s=w.tileSize,b=w.bounds;return {minX:b.minX*s,maxX:(b.maxX+1)*s,minZ:b.minZ*s,maxZ:(b.maxZ+1)*s};}
export function mapWorld(b,x,y,width,height){return {x:b.minX+x/width*(b.maxX-b.minX),z:b.minZ+y/height*(b.maxZ-b.minZ)};}
export function routeLength(points){let n=0;for(let i=1;i<points.length;i++)n+=Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z);return n;}
export function validDraft(w,points){return Array.isArray(points)&&points.length<=128&&points.every(p=>p&&contains(w,p.x,p.z));}
export function detailResolution(tilePixels){return tilePixels<120?0:tilePixels<384?256:tilePixels<1250?1024:2048;}
export function budgetedResolution(tilePixels,count,budget=96*1024*1024){let n=detailResolution(tilePixels);if(count>48||count<1)return 0;while(n&&n*n*4*count>budget*.8)n=n===2048?1024:n===1024?256:0;return n;}
function water(h,n=0){const k=clamp((h+5)/5,0,1);return [43+k*13+n,65+k*12+n,58+k*8+n];}
// Low-cost whole-map overview: same field boundaries, crops and woodland distribution as the scene.
export function mapColor(w,x,z){
 const h=elevation(w,x,z),f=vegetation(w,x,z),s=w.seed,n=(noise(x/39,z/39,s+94)-.5)*13;
 if(h<=0)return water(h,n*.22).map(Math.round);
 const field=fieldAt(w,x,z),c=fields[Math.min(5,Math.floor(hash(field.fx,field.fz,s+231)*6))];
 const cover=Math.max(f,shelterAt(w,x,z,field,h)*.76),shade=(noise(x/210,z/210,s+95)-.5)*15;
 return c.map((v,i)=>Math.round(clamp(mix(v+n+shade,[58,76,51][i]+n*.75,cover),0,255)));
}
export function mapTile(w,tx,tz){
 const v=villageForTile(w,tx,tz),roads=scenicRoadPaths(w,tx,tz).map(r=>({points:r.points,width:r.width,type:r.type}));
 if(!v)return {tx,tz,roads,buildings:[]};
 for(const row of v.rows){const points=[];for(let u=row.start;u<row.end;u+=8)points.push(v.point(u,v.rowAt(row,u)));points.push(v.point(row.end,v.rowAt(row,row.end)));roads.push({points,width:row.width,type:.0});}
 for(const c of v.crossSpans)roads.push({points:[v.point(c.u,c.lo),v.point(c.u,c.hi)],width:5,type:0});
 return {tx,tz,roads,buildings:v.homes.map(h=>{const a=assets[h.assetId],p=SETTLEMENT_PROXIES[h.assetId];return {x:h.x,z:h.z,w:a?.width??h.w,d:a?.depth??h.d,angle:h.angle,height:h.h,kind:h.kind,roof:h.roof,roofColor:p?.roof??null};})};
}
// Tile output is north-up (+x east, +z south), not the flipped WebGL UV texture.
// Use the same landscape material sampler as the 3D game, plus fixed illumination and crowns.
export function makeAerialTile(w,tx,tz,size){
 if(w.generator!=='fictional-rolling-v1'||!hasTile(w,tx,tz)||![256,1024,2048].includes(size))throw Error('Invalid aerial tile');
 const s=w.tileSize,n=size===256?128:size===1024?256:384,step=s/n,ox=tx*s,oz=tz*s,v=villageForTile(w,tx,tz);
 const grid=new Float32Array(n*n*3),heights=new Float32Array(n*n),data=new Uint8ClampedArray(size*size*4);
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const x=ox+(i+.5)*step,z=oz+(j+.5)*step,k=j*n+i,h=elevation(w,x,z);heights[k]=h;
  const c=h<=0?water(h,(noise(x/17,z/17,w.seed+95)-.5)*4):sampleLandscape(w,x,z,v);
  grid.set(c.slice(0,3),k*3);
 }
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const k=j*n+i;if(heights[k]<=0)continue;
  const dx=heights[j*n+Math.min(n-1,i+1)]-heights[j*n+Math.max(0,i-1)],dz=heights[Math.min(n-1,j+1)*n+i]-heights[Math.max(0,j-1)*n+i];
  const shade=1+clamp((dx+dz)/(step*4),-.20,.20);
  for(let c=0;c<3;c++)grid[k*3+c]*=shade;
 }
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const gx=clamp((i+.5)*n/size-.5,0,n-1),gz=clamp((j+.5)*n/size-.5,0,n-1),x=Math.floor(gx),z=Math.floor(gz),x1=Math.min(n-1,x+1),z1=Math.min(n-1,z+1),fx=gx-x,fz=gz-z,k=(j*size+i)*4;
  const fine=(hash(Math.floor((ox+(i+.5)*s/size)*2),Math.floor((oz+(j+.5)*s/size)*2),w.seed+662)-.5)*6;
  for(let c=0;c<3;c++)data[k+c]=mix(mix(grid[(z*n+x)*3+c],grid[(z*n+x1)*3+c],fx),mix(grid[(z1*n+x)*3+c],grid[(z1*n+x1)*3+c],fx),fz)+fine;
  data[k+3]=255;
 }
 if(size>=1024){
  const px=size/s,lists=forestLists(w,{x:tx,z:tz,lod:0});
  function crown(x,z,r,color,opacity){
   const cx=(x-ox)*px,cy=(z-oz)*px,rr=Math.max(.6,r*px);
   for(let j=Math.max(0,Math.floor(cy-rr));j<=Math.min(size-1,Math.ceil(cy+rr));j++)for(let i=Math.max(0,Math.floor(cx-rr));i<=Math.min(size-1,Math.ceil(cx+rr));i++){
    const d=((i+.5-cx)/rr)**2+((j+.5-cy)/rr)**2;if(d>=1)continue;
    const a=opacity*Math.min(1,(1-d)*4),k=(j*size+i)*4;
    for(let c=0;c<3;c++)data[k+c]=mix(data[k+c],color[c],a);
   }
  }
  for(const [species,trees] of lists.entries())for(const t of trees){
   const h=t.height??(10+t.r*9),r=h*(species===1?.22:species===2?.11:species===3?.27:.34),c=species===1?[43,65,44]:species===3?[74,96,54]:[61,85,48],light=8+16*t.r;
   crown(t.x+h*.24,t.z+h*.29,r,[29,39,29],.61);
   crown(t.x,t.z,r,c,.95);
   crown(t.x-r*.23,t.z-r*.26,r*.65,c.map(v=>v+light),.9);
   if(!species)crown(t.x+r*.36,t.z-r*.08,r*.49,c.map(v=>v+light*.45),.78);
  }
 }
 return {size,data};
}
