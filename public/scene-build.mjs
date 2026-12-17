// Deterministic, renderer-independent scenery preparation for the fictional game.
import {tileMesh,elevation,vegetation} from './world-pack.mjs';
import {shelterAt,villageForTile,villageMask,fieldAt,surfaceAt,nearGroundHeight} from './countryside-layout.mjs';
import {villageLife} from './village-life.mjs';
function grain(x,y){let n=Math.imul(x+17,374761393)^Math.imul(y+31,668265263);return ((Math.imul(n^(n>>>13),1274126177)>>>0)/4294967295);}
export function buildTerrainData(world,t){
 const raw=tileMesh(world,t.x,t.z,t.lod);
 return {positions:new Float32Array(raw.positions),normals:new Float32Array(raw.normals),colors:new Float32Array(raw.colors),uv:new Float32Array(raw.uv),indices:new Uint16Array(raw.indices)};
}
export function forestLists(world,t,maskData=null,area=null){
 const key=t.x+','+t.z,mask=maskData?(u,v)=>maskData[(Math.min(127,Math.floor(v*128))*128+Math.min(127,Math.floor(u*128)))*4]/255:null;
 const lists=[[],[],[],[]],s=world.tileSize,n=Math.ceil(s/10);const density=[.95,.95,.85][t.lod],village=villageForTile(world,t.x,t.z),custom=!!world.tiles?.[key]?.albedo||!!mask;
 // Physics asks for just the lattice cells crossed by this step. Keep the
 // same global random keys, road exclusion and height as the full near tile.
 const index=(v,k)=>Math.max(0,Math.min(n,Math.floor((v/s-k)*n)));
 const x0=area?index(area.x0,t.x):0,x1=area?Math.min(n,index(area.x1,t.x)+1):n;
 const z0=area?index(area.z0,t.z):0,z1=area?Math.min(n,index(area.z1,t.z)+1):n;
 for(let j=z0;j<z1;j++)for(let i=x0;i<x1;i++){const gx=t.x*n+i,gz=t.z*n+j;if(t.lod===1&&((gx+gz)&1)||t.lod===2&&((gx&1)||(gz&1)))continue;if(grain(gx+1277,gz-471)>density)continue;const u=(i+.12+.76*grain(gx,gz))/n,v=(j+.12+.76*grain(gz+453,gx))/n,x=(t.x+u)*s,z=(t.z+v)*s,y=elevation(world,x,z);if(y<7)continue;const cover=mask?mask(u,v):vegetation(world,x,z);const field=custom?null:fieldAt(world,x,z);const belt=custom?0:shelterAt(world,x,z,field,y);const vm=villageMask(village,x,z),yard=vm.yard;if(village&&(vm.yard>.03||vm.lane>.02||vm.court>.02||vm.garden>.02))continue;/* settlements: only their own planted trees */const road=custom?0:surfaceAt(world,x,z,field,y,cover,village).road;const coverage=Math.max(Math.pow(cover,.64),belt*.98)*(1-yard)*(1-Math.min(1,road*2));if(grain(gx+1277,gz-471)>coverage*density)continue;const grove=grain(Math.floor(gx/21)+763,Math.floor(gz/21)+17),mix=grain(gx+763,gz+17),k=mix>(grove>.69?.28:.85)?1:grain(gx+91,gz+57)<(grove<.3?.45:.18)?3:0;lists[k].push({x,y:nearGroundHeight(world,x,z,t.lod)-.18,z,r:grain(gx+123,gz+31),s:grain(gz+83,gx+4)});}
  for(const tree of village?.gardenTrees||[])if(!area||(tree.x>=area.x0&&tree.x<=area.x1&&tree.z>=area.z0&&tree.z<=area.z1))lists[tree.sp||0].push({...tree,y:nearGroundHeight(world,tree.x,tree.z,t.lod)-.10});

 return lists;
}
function fillMatrix(out,i,p,shadow=false,species=0){
 const h=p.height??(10+p.r*9),angle=p.s*Math.PI*2,sy=Math.sin(angle/2),cy=Math.cos(angle/2),c=1-2*sy*sy,s=2*sy*cy,xz=h*(shadow?[1.15,.72,.42,.85][species]??1.15:1),j=i*16;
 out.set([c*xz,0,-s*xz,0,0,h,0,0,s*xz,0,c*xz,0,p.x,p.y+(shadow?h*.63:0),p.z,1],j);
}
export function buildForestData(world,t,maskData=null){
 return forestLists(world,t,maskData).map((list,k)=>{
  const matrices=new Float32Array(list.length*16),step=Math.max(1,Math.ceil(list.length/(t.lod===0?1800:800))),shadowCount=t.lod<=1?Math.ceil(list.length/step):0,shadows=new Float32Array(shadowCount*16);
  for(let i=0;i<list.length;i++){fillMatrix(matrices,i,list[i]);if(shadowCount&&i%step===0)fillMatrix(shadows,i/step,list[i],true,k);}
  return {list,matrices,shadows,shadowStep:step};
 });
}
export function buildSceneData(kind,world,t,mask){if(kind==='terrain')return buildTerrainData(world,t);if(kind==='forest')return buildForestData(world,t,mask);if(kind==='life'){const v=villageForTile(world,t.x,t.z);return v?villageLife(world,v,{walk:t.walk}):null;}throw Error('Unknown scene build type');}
export function sceneTransfers(kind,data){if(kind==='life')return data?[data.weeds.buffer,...(data.areas?[data.areas.buffer]:[]),...Object.values(data.batches).flatMap(b=>[b.position.buffer,b.normal.buffer,b.uv.buffer,b.color.buffer])]:[];return kind==='terrain'?Object.values(data).map(a=>a.buffer):data.flatMap(e=>[e.matrices.buffer,e.shadows.buffer]);}
