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
// Small ornamental hamlets. All features stay inside their tile; they are not
// collision objects or navigational data. Expansion never changes the layout.
export function villageForTile(p,tx,tz){
 if(p.generator!=='fictional-rolling-v1'||p.tiles?.[`${tx},${tz}`]?.albedo||p.tiles?.[`${tx},${tz}`]?.vegetation)return null;
 const s=p.tileSize,k=p.seed+190;if(s<1000||hash(tx,tz,k)>.58)return null;
 for(let a=0;a<5;a++){
  const x=(tx+.30+.4*hash(tx+a*31,tz,k+1))*s,z=(tz+.30+.4*hash(tx,tz+a*31,k+2))*s;
  const angle=(hash(tx,tz,k+3)-.5)*Math.PI,co=Math.cos(angle),si=Math.sin(angle),scale=hash(tx,tz,k+15),half=Math.min(scale<.33?80:scale<.70?135:195,s*.16),spread=45;
  const point=(u,v)=>({x:x+co*u-si*v,z:z+si*u+co*v});
  const samples=[point(-half,-spread),point(-half,spread),point(half,-spread),point(half,spread),{x,z}].map(q=>elevation(p,q.x,q.z));
  if(Math.min(...samples)<15||Math.max(...samples)-Math.min(...samples)>20||vegetation(p,x,z)>.42)continue;
  const homes=[];for(let j=-1;j<=1;j+=2){for(let u=-half+18,i=0;u<half-10;u+=25,i++){
   if(hash(tx*31+i,tz*17+j,k+6)<.19)continue;
   const along=u+(hash(i,tx+j,k+7)-.5)*8,off=j*(19+hash(i,tz+j,k+8)*9),q=point(along,off);
   const apartment=scale>=.70&&hash(i,tx+j,k+16)<.12;
   homes.push({...q,u:along,v:off,w:apartment?18:7+hash(i,tx+j,k+9)*4,d:apartment?10:5+hash(i,tz+j,k+10)*3,h:apartment?8.5:3.1+hash(i,tx-j,k+11)*1.4,roof:hash(i,tz-j,k+12),kind:apartment?'apartment':'house',shed:false});
   if(hash(i+91,tx+j,k+13)>.65){const r=point(along+5,off+j*12);homes.push({...r,u:along+5,v:off+j*12,w:5,d:4,h:2.6,roof:hash(i,tz+j,k+14),shed:true});}
  }}
  return {x,z,angle,co,si,half,spread,homes,point};
 }return null;
}
export function villageMask(v,x,z){if(!v)return {lane:0,yard:0};const dx=x-v.x,dz=z-v.z,u=dx*v.co+dz*v.si,w=-dx*v.si+dz*v.co;const ends=1-smooth(clamp01((Math.abs(u)-v.half+13)/13));return {lane:ends*(1-smooth(clamp01((Math.abs(w)-3)/2))),yard:ends*(1-smooth(clamp01((Math.abs(w)-32)/13)))};}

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
