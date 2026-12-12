import {BUILDING_ASSETS} from './building-assets.mjs';
// Art direction for a fictional temperate landscape. No geographic data.
import { elevation, vegetation } from './world-pack.mjs';
export const clamp01=v=>Math.max(0,Math.min(1,v));
export const smooth=t=>t*t*(3-2*t);
export const mix=(a,b,t)=>a+(b-a)*t;
export function hash(x,z,s){let h=Math.imul(x,374761393)^Math.imul(z,668265263)^Math.imul(s,1274126177);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;}
export function noise(x,z,s){const i=Math.floor(x),j=Math.floor(z),u=smooth(x-i),v=smooth(z-j);return mix(mix(hash(i,j,s),hash(i+1,j,s),u),mix(hash(i,j+1,s),hash(i+1,j+1,s),u),v);}
export function fieldAt(p,x,z){const s=p.seed;const wx=x+(noise(x/650,z/650,s+81)-.5)*75,wz=z+(noise(x/650,z/650,s+82)-.5)*75;
 const a=wx/285,b=wz/285,i=Math.floor(a),j=Math.floor(b);let nearest=Infinity,second=Infinity,fx=0,fz=0;
 for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){const xx=i+dx,zz=j+dz,cx=xx+.16+.68*hash(xx,zz,s+90),cz=zz+.16+.68*hash(xx,zz,s+91),d=(a-cx)**2+(b-cz)**2;if(d<nearest){second=nearest;nearest=d;fx=xx;fz=zz;}else if(d<second)second=d;}
 return {fx,fz,gap:second-nearest};
}
// Belts follow selected parcel boundaries and low-lying banks. The same
// signal is used by the albedo and the decorative forest renderer.
export function shelterAt(p,x,z,field=fieldAt(p,x,z),h=elevation(p,x,z)){
 if(h<3)return 0;
 const width=.065+.045*noise(x/580,z/580,p.seed+140);
 const line=(1-smooth(clamp01(field.gap/width)))*smooth(clamp01((noise(x/440,z/440,p.seed+141)-.22)/.22));
 const bank=(1-smooth(clamp01((h-5)/15)))*.64*smooth(clamp01((h-3)/4));
 return Math.max(line,bank);
}
// Seeded decorative art: size and silhouette are continuous parameters, not prefab villages.
export function villageForTile(p,tx,tz){
 if(p.generator!=='fictional-rolling-v1'||p.tiles?.[`${tx},${tz}`]?.albedo||p.tiles?.[`${tx},${tz}`]?.vegetation)return null;
 const s=p.tileSize,k=p.seed+190,R=(i,j=0)=>hash(tx*37+i*17,tz*43+j*29,k+101+i),r=hash(tx,tz,k+15);
 if(s<1000||hash(tx,tz,k)>.58)return null;
 const type=r<.18?'farmstead':r<.56?'ribbon':r<.87?'village':'town';
 const half=Math.min(55+260*r+45*R(1),s*.23);
 const laneWidth=3+3.8*r+R(2);
 const n=type==='farmstead'?1:type==='ribbon'?(R(3)<.22?2:1):type==='village'?(R(3)<.25?3:2):3+(R(3)>.65?1:0);
 const rows=[{offset:0,start:-half,end:half,width:laneWidth,wave:0,phase:0,skew:0,depth:26+13*R(4)}];
 for(let i=1;i<n;i++){
  const sign=i===1?(R(5)<.5?-1:1):i===2?-Math.sign(rows[1].offset):Math.sign(rows[1].offset);
  const outer=i===3?Math.abs(rows[1].offset):0;
  const offset=sign*(outer+68+32*R(6,i));
  rows.push({offset,start:-half*(.55+.37*R(7,i)),end:half*(.55+.37*R(8,i)),width:3.3+2.3*R(9,i),wave:5+8*R(10,i),phase:Math.PI*2*R(11,i),skew:(R(19,i)-.5)*22,depth:24+14*R(12,i)});
 }
 rows.sort((a,b)=>a.offset-b.offset);
 const lanes=rows.map(q=>q.offset),spread=Math.max(...lanes.map(Math.abs))+65;
 const bend=5+23*R(13),phase=Math.PI*2*R(14),bend2=3+11*R(15);
 const curve=u=>bend*Math.sin(u/half*Math.PI*.8+phase)+bend2*Math.sin(u/half*Math.PI*1.6+phase*.5);
 const rowAt=(row,u)=>row.offset+row.wave*Math.sin(u/half*Math.PI+row.phase)+row.skew*u/half;
 const commonStart=Math.max(...rows.map(row=>row.start)),commonEnd=Math.min(...rows.map(row=>row.end));
 const cross=n===1?[]:[commonStart+(commonEnd-commonStart)*(.12+.20*R(16))];
 if(n>1&&R(17)>.26)cross.push(commonStart+(commonEnd-commonStart)*(.67+.22*R(18)));
 for(let a=0;a<10;a++){
  const x=(tx+.35+.30*hash(tx+a*31,tz,k+1))*s,z=(tz+.35+.30*hash(tx,tz+a*31,k+2))*s;
  const angle=(hash(tx+a,tz,k+3)-.5)*Math.PI,co=Math.cos(angle),si=Math.sin(angle);
  const point=(u,v)=>({x:x+co*u-si*(v+curve(u)),z:z+si*u+co*(v+curve(u))});
  const samples=[point(-half,-spread),point(-half,spread),point(half,-spread),point(half,spread),point(0,-spread),point(0,spread),{x,z}];
  if(samples.some(q=>q.x<=tx*s+12||q.x>=(tx+1)*s-12||q.z<=tz*s+12||q.z>=(tz+1)*s-12))continue;
  const heights=samples.map(q=>elevation(p,q.x,q.z));
  if(Math.min(...heights)<15||Math.max(...heights)-Math.min(...heights)>42||vegetation(p,x,z)>.53)continue;
  const homes=[],lots=[],lotGroups=rows.map(()=>[[],[]]);
  for(let li=0;li<rows.length;li++)for(const side of [-1,1]){
   const row=rows[li],apartmentRow=type==='town'&&row.offset===0;
   let cursor=row.start+9+12*R(20,li*3+side),i=0;
   const density=.73+.25*R(21,li*3+side),mixBrick=.32+.37*R(22),mixWood=.13+.19*R(23);
   while(cursor<row.end-12){
    const j=i+li*101+side*211,h=R(30,j),apartment=apartmentRow&&R(31,j)<.62+.30*R(32);
    const asset=apartment?BUILDING_ASSETS[3+(h>.56?1:0)]:BUILDING_ASSETS[h<mixBrick?0:h<mixBrick+mixWood?1:2];
    const width=asset.width+(apartment?12:6)+14*R(33,j);
    const u=cursor+width/2;cursor+=width;i++;
    if(cursor>row.end-6||cross.some(c=>Math.abs(c-u)<width/2+7)||R(34,j)>density)continue;
    const street=rowAt(row,u),setback=2.5+9.5*R(35,j),v=street+side*(row.width/2+setback+asset.depth/2);
    const q=point(u,v),height=elevation(p,q.x,q.z);
    const corners=[point(u-asset.width/2,v-asset.depth/2),point(u+asset.width/2,v-asset.depth/2),point(u-asset.width/2,v+asset.depth/2),point(u+asset.width/2,v+asset.depth/2)].map(c=>elevation(p,c.x,c.z));
    if(height<14||Math.max(...corners)-Math.min(...corners)>3.5)continue;
    const yaw=-angle-Math.atan((curve(u+1)-curve(u-1)+rowAt(row,u+1)-rowAt(row,u-1))/2)+(side<0?Math.PI:0)+(.5-R(36,j))*.15;
    if(homes.some(h=>Math.abs(h.u-u)<(h.w+asset.width)/2+1&&Math.abs(h.v-v)<(h.d+asset.depth)/2+1))continue;
    homes.push({...q,u,v,w:asset.width,d:asset.depth,h:asset.height,kind:asset.kind,assetId:asset.id,angle:yaw,roof:h,shed:false,tint:.86+.14*R(37,j)});
    const front=street+side*row.width/2,neighbor=rows[li+side],available=neighbor?Math.abs(rowAt(neighbor,u)-street)*.5-row.width*.5-2:46;
    const depth=Math.min(46,Math.max(setback+asset.depth+2,Math.min(available,setback+asset.depth+10+17*R(38,j))));
    const lot={u,v,row:street,side,width,depth,kind:asset.kind,setback,front,style:R(39,j),houseDepth:asset.depth,houseWidth:asset.width,rowIndex:li};
    lots.push(lot);lotGroups[li][side===1?1:0].push(lot);
   }
  }
  if(homes.length<(type==='farmstead'?2:5)||type==='town'&&!homes.some(h=>h.kind==='apartment'))continue;
  const gardenTrees=[];
  for(const lot of lots){
   if(lot.kind==='apartment'||lot.style<.18)continue;
   const start=lot.setback+lot.houseDepth+3,room=lot.depth-start;
   if(room<5)continue;
   for(let k=0;k<(lot.style>.62&&lot.width>22?2:1);k++){
    const u=lot.u+(k===0?-.23:.23)*lot.width,dist=start+room*(.42+.14*k);
    const v=rowAt(rows[lot.rowIndex],u)+lot.side*(rows[lot.rowIndex].width/2+dist);
    if(cross.some(c=>Math.abs(c-u)<5)||homes.some(h=>Math.abs(h.u-u)<h.w/2+3.5&&Math.abs(h.v-v)<h.d/2+3.5))continue;
    const q=point(u,v),height=4.5+4.5*R(40,Math.round(lot.u*9)+k);
    if(q.x<tx*s+12||q.x>(tx+1)*s-12||q.z<tz*s+12||q.z>(tz+1)*s-12||elevation(p,q.x,q.z)<14||gardenTrees.some(t=>Math.hypot(t.x-q.x,t.z-q.z)<5))continue;
    gardenTrees.push({...q,height,r:R(41,Math.round(lot.u*9)+k),s:R(42,Math.round(lot.u*9)+k)});
   }
  }
  return {x,z,angle,co,si,half,spread,bend,curve,rowAt,rows,lanes,cross,laneWidth,type,homes,lots,lotGroups,gardenTrees,point};
 }return null;
}
export function villageMask(v,x,z){
 if(!v)return {lane:0,yard:0};
 const dx=x-v.x,dz=z-v.z,u=dx*v.co+dz*v.si,w=-dx*v.si+dz*v.co-v.curve(u);
 if(Math.abs(u)>v.half+10||Math.abs(w)>v.spread)return {lane:0,yard:0};
 let lane=0,yard=0,garden=0,court=0;
 for(let ri=0;ri<v.rows.length;ri++){
  const row=v.rows[ri];
  const ends=1-smooth(clamp01(Math.max(row.start+8-u,u-row.end+8)/8));
  const offset=Math.abs(w-v.rowAt(row,u));
  lane=Math.max(lane,ends*(1-smooth(clamp01((offset-row.width/2)/2.5))));
  const street=v.rowAt(row,u),side=w>=street?1:-1,dist=offset-row.width/2,group=v.lotGroups[ri][side===1?1:0];
  let lo=0,hi=group.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(group[mid].u<u)lo=mid+1;else hi=mid;}
  for(let j=Math.max(0,lo-1);j<Math.min(group.length,lo+1);j++){
   const lot=group[j],edge=Math.abs(u-lot.u)-lot.width*.5;
   const inside=(1-smooth(clamp01((edge+1)/3)))*(1-smooth(clamp01((dist-lot.depth+1)/4)))*smooth(clamp01((dist+1)/2));
   yard=Math.max(yard,inside);
   if(lot.kind!=='apartment'&&lot.style>.23){
    const rear=smooth(clamp01((dist-lot.setback-lot.houseDepth-1)/3));
    const strips=.72+.28*Math.cos((u-lot.u)*Math.PI*.62);
    garden=Math.max(garden,inside*rear*strips);
   }
   court=Math.max(court,inside*(1-smooth(clamp01((dist-lot.setback-1)/4)))*(.30+.55*lot.style));
  }
  yard=Math.max(yard,ends*.35*(1-smooth(clamp01((offset-row.width/2-3)/5))));
 }
 for(const c of v.cross){
  const lo=v.rowAt(v.rows[0],c),hi=v.rowAt(v.rows.at(-1),c);
  const span=1-smooth(clamp01(Math.max(lo-w,w-hi)/6));
  lane=Math.max(lane,span*(1-smooth(clamp01((Math.abs(u-c)-2.5)/2))));
 }
 return {lane,yard,garden:garden*(1-lane),court:court*(1-lane)};
}

// Render-only fictional road ribbons. Shared edge coordinates are independent of
// loading order and map bounds. No vehicle navigation, collision or real map data.
const roadCache=new WeakMap();
const authored=(p,x,z)=>!!(p.tiles?.[`${x},${z}`]?.albedo||p.tiles?.[`${x},${z}`]?.vegetation);
export function scenicRoadEdge(p,axis,tx,tz){
 if(p.generator!=='fictional-rolling-v1'||p.tileSize<1000)return null;
 // axis x: boundary between west/east tiles; axis z: north/south.
 const ax=axis==='x',s=p.tileSize;
 if(authored(p,tx,tz)||authored(p,tx-(ax?1:0),tz-(ax?0:1)))return null;
 if(!ax&&hash(tx,tz,p.seed+820)>.54)return null;
 const t=.23+.54*hash(tx,tz,p.seed+(ax?821:822)),offset=t*s;
 return {x:tx*s+(ax?0:offset),z:tz*s+(ax?offset:0),width:ax?8:6.5,type:ax?0:hash(tx,tz,p.seed+829)<.48?1/3:2/3};
}
function scenicRoadTile(p,tx,tz){
 let cache=roadCache.get(p);if(!cache){cache=new Map();roadCache.set(p,cache);}
 const key=tx+','+tz;
 if(cache.has(key)){const cached=cache.get(key);cache.delete(key);cache.set(key,cached);return cached;}
 const s=p.tileSize,cell=128,bins=new Map(),ox=tx*s,oz=tz*s;
 const result={bins,ox,oz,cell,paths:[]};
 cache.set(key,result);if(cache.size>128)cache.delete(cache.keys().next().value);
 if(p.generator!=='fictional-rolling-v1'||authored(p,tx,tz)||s<1000)return result;
 const v=villageForTile(p,tx,tz),row=v?.rows.find(r=>r.offset===0);
 const hub={x:ox+s*(.43+.14*hash(tx,tz,p.seed+827)),z:oz+s*(.43+.14*hash(tx,tz,p.seed+828))};
 function add(a,b,width,type){
  const dx=b.x-a.x,dz=b.z-a.z,den=dx*dx+dz*dz;if(den<.001)return;
  const seg={a,dx,dz,den,width,type},pad=width*.5+7;
  for(let j=Math.floor((Math.min(a.z,b.z)-pad-oz)/cell);j<=Math.floor((Math.max(a.z,b.z)+pad-oz)/cell);j++)
   for(let i=Math.floor((Math.min(a.x,b.x)-pad-ox)/cell);i<=Math.floor((Math.max(a.x,b.x)+pad-ox)/cell);i++){
    const k=i+','+j,list=bins.get(k)||[];list.push(seg);bins.set(k,list);
   }
 }
 const edges=[
  [scenicRoadEdge(p,'x',tx,tz),1,0,-1],
  [scenicRoadEdge(p,'x',tx+1,tz),-1,0,1],
  [scenicRoadEdge(p,'z',tx,tz),0,1,0],
  [scenicRoadEdge(p,'z',tx,tz+1),0,-1,0]
 ];
 for(const [edge,nx,nz,side] of edges){
  if(!edge)continue;
  const inner={x:edge.x+nx*48,z:edge.z+nz*48};
  add(edge,inner,edge.width,edge.type);
  let end=hub,ex=0,ez=0;
  if(v&&row){
   const sign=side||((edge.x-v.x)*v.co+(edge.z-v.z)*v.si>=0?1:-1),u=sign>0?row.end:row.start;
   // Slight overlap with the existing village street at its end.
   end=v.point(u-sign*5,v.rowAt(row,u-sign*5));
   const ahead=v.point(u+sign*8,v.rowAt(row,u+sign*8)),len=Math.hypot(ahead.x-end.x,ahead.z-end.z)||1;
   ex=(ahead.x-end.x)/len;ez=(ahead.z-end.z)/len;
  }
  const len=Math.hypot(inner.x-end.x,inner.z-end.z),reach=Math.min(260,len*.32);
  if(!v){ex=(inner.x-end.x)/(len||1);ez=(inner.z-end.z)/(len||1);}
  const a={x:inner.x+nx*reach,z:inner.z+nz*reach},b={x:end.x+ex*reach,z:end.z+ez*reach};
  const n=Math.max(12,Math.ceil(len/20));let last=inner;const points=[edge,inner];
  for(let i=1;i<=n;i++){
   const t=i/n,q=1-t;
   const pt={x:q*q*q*inner.x+3*q*q*t*a.x+3*q*t*t*b.x+t*t*t*end.x,z:q*q*q*inner.z+3*q*q*t*a.z+3*q*t*t*b.z+t*t*t*end.z};
   add(last,pt,edge.width,edge.type);last=pt;points.push(pt);
  }
  result.paths.push({points,width:edge.width,type:edge.type,variation:hash(Math.round(edge.x),Math.round(edge.z),p.seed+830),phase:hash(Math.round(edge.x),Math.round(edge.z),p.seed+831)*7.5,flip:nx<0||nz<0});
 }
 return result;
}
export function scenicRoadPaths(p,tx,tz){return scenicRoadTile(p,tx,tz).paths;}
export function scenicRoadMask(p,x,z,h){
 if(p.generator!=='fictional-rolling-v1'||h<1||p.tileSize<1000)return {road:0,verge:0,type:0};
 const s=p.tileSize,tx=Math.floor(x/s),tz=Math.floor(z/s),r=scenicRoadTile(p,tx,tz);
 const segments=r.bins.get(Math.floor((x-r.ox)/r.cell)+','+Math.floor((z-r.oz)/r.cell));
 let road=0,verge=0,type=0;
 if(!segments)return {road,verge,type};
 for(const seg of segments){
  const t=clamp01(((x-seg.a.x)*seg.dx+(z-seg.a.z)*seg.dz)/seg.den);
  const d=Math.hypot(x-seg.a.x-t*seg.dx,z-seg.a.z-t*seg.dz),half=seg.width*.5;
  const core=1-smooth(clamp01((d-half)/3.5));
  if(core>road||(core===road&&core>0&&seg.type<type)){road=core;type=seg.type;}
  verge=Math.max(verge,1-smooth(clamp01((d-half-2)/5)));
 }
 const dry=smooth(clamp01((h-1)/5));return {road:road*dry,verge:verge*dry,type};
}

// Decorative materials only. No collision or navigation data.
export function villageRoadType(p,village){return hash(Math.floor(village.x/p.tileSize),Math.floor(village.z/p.tileSize),p.seed+236)>.7?1/3:0;}
export function surfaceAt(p,x,z,field,h,forest,village){
 const s=p.seed, {fx,fz,gap}=field;
 const kind=Math.min(5,Math.floor(hash(fx,fz,s+231)*6));
 const lane=villageMask(village,x,z);
 const selection=smooth(clamp01((noise(x/550,z/550,s+232)-.58)/.14));
 const dry=smooth(clamp01((h-5)/8))*(1-smooth(clamp01((forest-.18)/.45)));
 const track=selection*dry*(1-smooth(clamp01((gap-.008)/.021)));
 const verge=Math.max(selection*dry*(1-smooth(clamp01((gap-.024)/.035))),lane.yard*.23);
 const scenic=scenicRoadMask(p,x,z,h),road=Math.max(track,lane.lane,scenic.road);
 const roadType=lane.lane>0&&lane.lane>=Math.max(track,scenic.road)?villageRoadType(p,village):scenic.road>0&&scenic.road>=track?scenic.type:(hash(fx,fz,s+237)>.48?1:2/3);
 return {kind,road,roadType,verge:Math.max(road,verge,scenic.verge),yard:lane.yard,garden:lane.garden||0,court:lane.court||0};
}

export function nearGroundHeight(world,x,z,lod=0){
 const n=(['gentle','uplands','countryside'].includes(world.relief)?[96,48,24]:[64,32,16])[lod],step=world.tileSize/n;
 const i=Math.floor(x/step),j=Math.floor(z/step),u=x/step-i,v=z/step-j;
 const a=elevation(world,i*step,j*step),b=elevation(world,i*step,(j+1)*step),c=elevation(world,(i+1)*step,j*step);
 if(u+v<=1)return a+(c-a)*u+(b-a)*v;
 const d=elevation(world,(i+1)*step,(j+1)*step);return d+(b-d)*(1-u)+(c-d)*(1-v);
}

// Render-only footing: sample the actual rotated footprint on the active
// triangle mesh, not the analytic terrain or just the center.
export function footingHeights(world,x,z,width,depth,yaw,lod=0){
 const c=Math.cos(yaw),s=Math.sin(yaw),samples=[];
 for(const u of [-.5,0,.5])for(const v of [-.5,0,.5]){
  samples.push(nearGroundHeight(world,x+c*u*width+s*v*depth,z-s*u*width+c*v*depth,lod));
 }
 return {low:Math.min(...samples),high:Math.max(...samples),center:samples[4]};
}
