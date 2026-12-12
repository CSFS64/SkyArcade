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
 const rows=[{offset:0,start:-half,end:half,width:laneWidth,wave:0,phase:0,depth:26+13*R(4)}];
 for(let i=1;i<n;i++){
  const sign=i===1?(R(5)<.5?-1:1):i===2?-Math.sign(rows[1].offset):Math.sign(rows[1].offset);
  const outer=i===3?Math.abs(rows[1].offset):0;
  const offset=sign*(outer+68+32*R(6,i));
  rows.push({offset,start:-half*(.55+.37*R(7,i)),end:half*(.55+.37*R(8,i)),width:3.3+2.3*R(9,i),wave:5+8*R(10,i),phase:Math.PI*2*R(11,i),depth:24+14*R(12,i)});
 }
 rows.sort((a,b)=>a.offset-b.offset);
 const lanes=rows.map(q=>q.offset),spread=Math.max(...lanes.map(Math.abs))+65;
 const bend=5+23*R(13),phase=Math.PI*2*R(14),bend2=3+11*R(15);
 const curve=u=>bend*Math.sin(u/half*Math.PI*.8+phase)+bend2*Math.sin(u/half*Math.PI*1.6+phase*.5);
 const rowAt=(row,u)=>row.offset+row.wave*Math.sin(u/half*Math.PI+row.phase);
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
  const homes=[],lots=[];
  for(let li=0;li<rows.length;li++)for(const side of [-1,1]){
   const row=rows[li],apartmentRow=type==='town'&&row.offset===0;
   let cursor=row.start+9+12*R(20,li*3+side),i=0;
   const density=.73+.25*R(21,li*3+side),mixBrick=.32+.37*R(22),mixWood=.13+.19*R(23);
   while(cursor<row.end-12){
    const j=i+li*101+side*211,h=R(30,j),apartment=apartmentRow&&R(31,j)<.62+.30*R(32);
    const asset=apartment?BUILDING_ASSETS[3+(h>.56?1:0)]:BUILDING_ASSETS[h<mixBrick?0:h<mixBrick+mixWood?1:2];
    const width=asset.width+(apartment?12:6)+10*R(33,j);
    const u=cursor+width/2;cursor+=width;i++;
    if(cursor>row.end-6||cross.some(c=>Math.abs(c-u)<width/2+7)||R(34,j)>density)continue;
    const street=rowAt(row,u),setback=3+7*R(35,j),v=street+side*(row.width/2+setback+asset.depth/2);
    const q=point(u,v),height=elevation(p,q.x,q.z);
    const corners=[point(u-asset.width/2,v-asset.depth/2),point(u+asset.width/2,v-asset.depth/2),point(u-asset.width/2,v+asset.depth/2),point(u+asset.width/2,v+asset.depth/2)].map(c=>elevation(p,c.x,c.z));
    if(height<14||Math.max(...corners)-Math.min(...corners)>3.5)continue;
    const yaw=-angle-Math.atan((curve(u+1)-curve(u-1)+rowAt(row,u+1)-rowAt(row,u-1))/2)+(side<0?Math.PI:0)+(.5-R(36,j))*.15;
    if(homes.some(h=>Math.abs(h.u-u)<(h.w+asset.width)/2+1&&Math.abs(h.v-v)<(h.d+asset.depth)/2+1))continue;
    homes.push({...q,u,v,w:asset.width,d:asset.depth,h:asset.height,kind:asset.kind,assetId:asset.id,angle:yaw,roof:h,shed:false,tint:.86+.14*R(37,j)});
    lots.push({u,v,row:street,side,width,depth:asset.depth+8+12*R(38,j),kind:asset.kind,setback,front:street+side*row.width/2,style:R(39,j)});
   }
  }
  if(homes.length<(type==='farmstead'?2:5)||type==='town'&&!homes.some(h=>h.kind==='apartment'))continue;
  return {x,z,angle,co,si,half,spread,bend,curve,rowAt,rows,lanes,cross,laneWidth,type,homes,lots,point};
 }return null;
}
export function villageMask(v,x,z){
 if(!v)return {lane:0,yard:0};
 const dx=x-v.x,dz=z-v.z,u=dx*v.co+dz*v.si,w=-dx*v.si+dz*v.co-v.curve(u);
 if(Math.abs(u)>v.half+10||Math.abs(w)>v.spread)return {lane:0,yard:0};
 let lane=0,yard=0;
 for(const row of v.rows){
  const ends=1-smooth(clamp01(Math.max(row.start+8-u,u-row.end+8)/8));
  const offset=Math.abs(w-v.rowAt(row,u));
  lane=Math.max(lane,ends*(1-smooth(clamp01((offset-row.width/2)/2.5))));
  const irregular=row.depth+3*Math.sin(u*.047+row.phase)+2*Math.cos(u*.13);
  yard=Math.max(yard,ends*(1-smooth(clamp01((offset-irregular)/13))));
 }
 for(const c of v.cross){
  const lo=v.rowAt(v.rows[0],c),hi=v.rowAt(v.rows.at(-1),c);
  const span=1-smooth(clamp01(Math.max(lo-w,w-hi)/6));
  lane=Math.max(lane,span*(1-smooth(clamp01((Math.abs(u-c)-2.5)/2))));
 }
 return {lane,yard};
}

// Decorative materials only: no road network, collision or navigation data.
// Distances are continuous in world space, including across chunk boundaries.
export function villageRoadType(p,village){return hash(Math.floor(village.x/p.tileSize),Math.floor(village.z/p.tileSize),p.seed+236)>.7?1/3:0;}
export function surfaceAt(p,x,z,field,h,forest,village){
 const s=p.seed, {fx,fz,gap}=field;
 const kind=Math.min(5,Math.floor(hash(fx,fz,s+231)*6));
 const lane=villageMask(village,x,z);
 const selection=smooth(clamp01((noise(x/550,z/550,s+232)-.58)/.14));
 const dry=smooth(clamp01((h-5)/8))*(1-smooth(clamp01((forest-.18)/.45)));
 const track=selection*dry*(1-smooth(clamp01((gap-.008)/.021)));
 const verge=Math.max(selection*dry*(1-smooth(clamp01((gap-.024)/.035))),lane.yard*.23);
 const road=Math.max(track,lane.lane);
 // Road classes: village asphalt/concrete, decorative field gravel/dirt.
 const roadType=lane.lane>0&&lane.lane>=track?villageRoadType(p,village):(hash(fx,fz,s+237)>.48?1:2/3);
 return {kind,road,roadType,verge:Math.max(road,verge),yard:lane.yard};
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
