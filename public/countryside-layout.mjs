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
// Fictional decorative villages: four distinct street/lot patterns, no gameplay data.
export function villageForTile(p,tx,tz){
 if(p.generator!=='fictional-rolling-v1'||p.tiles?.[`${tx},${tz}`]?.albedo||p.tiles?.[`${tx},${tz}`]?.vegetation)return null;
 const s=p.tileSize,k=p.seed+190,r=hash(tx,tz,k+15);
 if(s<1000||hash(tx,tz,k)>.58)return null;
 const type=r<.18?'farmstead':r<.56?'ribbon':r<.87?'village':'town';
 const half=Math.min(type==='farmstead'?65:type==='ribbon'?220:type==='village'?170:230,s*.24);
 const lanes=type==='town'?[-95,0,95]:type==='village'?[0,82]:[0];
 const spread=Math.max(...lanes.map(Math.abs))+46;
 const bend=type==='farmstead'?6:12+hash(tx,tz,k+17)*14;
 const curve=u=>bend*Math.sin(u/half*Math.PI*.8);
 const cross=lanes.length>1?[-half*.73,half*.73]:[];
 const laneWidth=type==='farmstead'?3:6;
 for(let a=0;a<8;a++){
  const x=(tx+.34+.32*hash(tx+a*31,tz,k+1))*s,z=(tz+.34+.32*hash(tx,tz+a*31,k+2))*s;
  const angle=(hash(tx+a,tz,k+3)-.5)*Math.PI,co=Math.cos(angle),si=Math.sin(angle);
  const point=(u,v)=>({x:x+co*u-si*(v+curve(u)),z:z+si*u+co*(v+curve(u))});
  const samples=[point(-half,-spread),point(-half,spread),point(half,-spread),point(half,spread),{x,z}];
  if(samples.some(q=>q.x<=tx*s+8||q.x>=(tx+1)*s-8||q.z<=tz*s+8||q.z>=(tz+1)*s-8))continue;
  const heights=samples.map(q=>elevation(p,q.x,q.z));
  if(Math.min(...heights)<15||Math.max(...heights)-Math.min(...heights)>36||vegetation(p,x,z)>.52)continue;
  const homes=[],lots=[];
  for(let li=0;li<lanes.length;li++)for(const side of [-1,1]){
   const row=lanes[li],apartmentRow=type==='town'&&li===1;
   let cursor=-half+12,i=0;
   while(cursor<half-15){
    const h=hash(tx*37+i+li*101,tz*19+side,k+6);
    const asset=apartmentRow?BUILDING_ASSETS[3+(h>.56?1:0)]:BUILDING_ASSETS[h<.48?0:h<.77?1:2];
    const width=asset.width+ (apartmentRow?13:8)+hash(i+li*71,tz+side,k+7)*5;
    const u=cursor+width/2;cursor+=width;i++;
    if(cursor>half-8||cross.some(c=>Math.abs(c-u)<width/2+7)||hash(i+li*47,tx+side,k+8)<(type==='farmstead'?.42:.10))continue;
    const v=row+side*(laneWidth/2+5+asset.depth/2+hash(i,tz+side,k+9)*3),q=point(u,v),height=elevation(p,q.x,q.z);
    const corners=[point(u-asset.width/2,v-asset.depth/2),point(u+asset.width/2,v-asset.depth/2),point(u-asset.width/2,v+asset.depth/2),point(u+asset.width/2,v+asset.depth/2)].map(c=>elevation(p,c.x,c.z));
    if(height<14||Math.max(...corners)-Math.min(...corners)>3.5)continue;
    const yaw=-angle-Math.atan((curve(u+1)-curve(u-1))/2)+(side<0?Math.PI:0);
    homes.push({...q,u,v,w:asset.width,d:asset.depth,h:asset.height,kind:asset.kind,assetId:asset.id,angle:yaw,roof:h,shed:false});
    lots.push({u,v,row,side,width,depth:asset.depth+15,kind:asset.kind});
   }
  }
  if(homes.length<(type==='farmstead'?2:5))continue;
  return {x,z,angle,co,si,half,spread,bend,curve,lanes,cross,laneWidth,type,homes,lots,point};
 }return null;
}
export function villageMask(v,x,z){
 if(!v)return {lane:0,yard:0};
 const dx=x-v.x,dz=z-v.z,u=dx*v.co+dz*v.si,w=-dx*v.si+dz*v.co-v.curve(u);
 const ends=1-smooth(clamp01((Math.abs(u)-v.half+13)/13));
 let offset=Infinity;for(const row of v.lanes)offset=Math.min(offset,Math.abs(w-row));
 let lane=ends*(1-smooth(clamp01((offset-v.laneWidth/2)/2))),yard=ends*(1-smooth(clamp01((offset-29)/14)));
 if(v.cross.length){
  const span=1-smooth(clamp01((Math.abs(w-(v.lanes[0]+v.lanes.at(-1))/2)-(v.lanes.at(-1)-v.lanes[0])/2)/7));
  let d=Infinity;for(const c of v.cross)d=Math.min(d,Math.abs(u-c));
  lane=Math.max(lane,span*(1-smooth(clamp01((d-2.5)/2))));
 }
 return {lane,yard};
}

// Decorative materials only: no road network, collision or navigation data.
// Distances are continuous in world space, including across chunk boundaries.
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
 const roadType=lane.lane>track?(hash(Math.floor(village.x/p.tileSize),Math.floor(village.z/p.tileSize),s+236)>.7?1/3:0):(hash(fx,fz,s+237)>.48?1:2/3);
 return {kind,road,roadType,verge:Math.max(road,verge),yard:lane.yard};
}

export function nearGroundHeight(world,x,z){
 const n=['gentle','uplands','countryside'].includes(world.relief)?96:64,step=world.tileSize/n;
 const i=Math.floor(x/step),j=Math.floor(z/step),u=x/step-i,v=z/step-j;
 const a=elevation(world,i*step,j*step),b=elevation(world,i*step,(j+1)*step),c=elevation(world,(i+1)*step,j*step);
 if(u+v<=1)return a+(c-a)*u+(b-a)*v;
 const d=elevation(world,(i+1)*step,(j+1)*step);return d+(b-d)*(1-u)+(c-d)*(1-v);
}
