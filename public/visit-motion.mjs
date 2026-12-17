// Resident exploration: deterministic scenery, local pedestrian motion, no flight session.
import {buildingKey,buildingTime,currentBuildingDamage,supportsVillageFracture,wallBlocks} from './building-damage.mjs';
import {contains} from './world-pack.mjs';
import {KIT_FOOTPRINTS} from './kit-footprints.mjs';
import {selectVisual,visualFamily} from './village-visual.mjs';
import {villageForTile,nearGroundHeight,footingHeights} from './countryside-layout.mjs';
import {landing,localPoint,baseHeight,approach} from './street-art.mjs';
export const EYE_HEIGHT=1.68, WALK_SPEED=1.65, RUN_SPEED=4.5, BODY_RADIUS=.28;
export const settlementLabels={farmstead:'农庄',village:'村庄',large:'大型村庄',town:'城镇'};
export function walkGround(world,x,z){
 let y=nearGroundHeight(world,x,z,0);
 const v=villageForTile(world,Math.floor(x/world.tileSize),Math.floor(z/world.tileSize));
 if(!v)return y;
 for(const a of v.homes){
  if(!a.rects||a.rects.length<2)continue;
  if(Math.abs(a.x-x)>42||Math.abs(a.z-z)>42)continue;
  const [lx,lz]=localPoint(a,x,z);
  for(let i=1;i<a.rects.length;i++){
   const p=landing(a,i);if(!p)continue;
   const [cx,cz,w,d]=a.rects[i],inset=lz-(cz-d/2);
   if(inset>d||Math.abs(lx-cx)>w/2)continue;
   if(inset<0){
    if(inset < -5)continue;
    const flight=approach(world,v,a,i);
    if(flight&&Math.abs(lx-cx)<=flight.width/2){
     const k=Math.floor(-inset/flight.run);
     if(k<flight.count)y=Math.max(y,flight.top-k*flight.rise);
    }
    continue;
   }
   const steps=Math.round(p[1]/.16),step=Math.min(steps,1+Math.floor(inset/.30));
   const stairWidth=a.assetId==='sa-club'?13:w*.8;
   if(step<steps&&Math.abs(lx-cx)>stairWidth/2)continue;
   y=Math.max(y,baseHeight(world,a)+p[1]*step/steps);
  }
 }
 return y;
}
export function blocksHome(a,x,z,r=BODY_RADIUS){
 const [lx,lz]=localPoint(a,x,z);
 const rects=a.rects||[[0,0,a.w,a.d]];
 for(let i=0;i<rects.length;i++){
  const [cx,cz,w,d]=rects[i],dx=Math.abs(lx-cx);
  if(dx>=w/2+r||Math.abs(lz-cz)>=d/2+r)continue;
  const p=landing(a,i);
  if(!p)return true;
  const depth=cz+d/2-lz;
  if(p[2].some(u=>Math.hypot(lx-cx-u,depth-p[3])<r+p[4]))return true;
  if(a.assetId==='sa-shop'&&Math.abs(dx-2.106)<.68+r&&depth<.83+r)return true;
  // The rail posts follow the outside edges of the stairs.
  if(a.assetId!=='sa-club'&&Math.abs(dx-(w*.4-.08))<r+.025&&depth>d-.3*(Math.round(p[1]/.16)-1)-r)return true;
 }
 return false;
}
export function blocksResident(world,x,z,r=BODY_RADIUS){
 if(!contains(world,x,z))return true;
 const s=world.tileSize;
 // Settlements are contained in their tile. Include neighbors at tile boundaries.
 for(let tz=Math.floor((z-r)/s);tz<=Math.floor((z+r)/s);tz++)for(let tx=Math.floor((x-r)/s);tx<=Math.floor((x+r)/s);tx++){
  if(tx<world.bounds.minX||tx>world.bounds.maxX||tz<world.bounds.minZ||tz>world.bounds.maxZ)continue;
  const v=villageForTile(world,tx,tz);if(!v)continue;
  for(const a of v.homes){
   const extent=((a.mbw??a.w)+(a.mbd??a.d))*.5+r;
   const damaged=currentBuildingDamage().get(buildingKey(a.x,a.z));
   if(damaged){if(Math.abs(x-a.x)<20&&Math.abs(z-a.z)<20&&wallBlocks(damaged,x,nearGroundHeight(world,x,z),z,r,buildingTime()))return true;}
   else if(Math.abs(x-a.x)<=extent&&Math.abs(z-a.z)<=extent&&blocksHome(a,x,z,r))return true;
  }
  for(const a of v.gardenTrees){if(Math.hypot(x-a.x,z-a.z)<r+.25)return true;}
 }
 return false;
}
// A repeatable street-level starting point for visual comparison on the stock map.
// Uses a fixed existing testable house in the stock map, not a new asset.
export function fractureArrival(world){
 if(world.id!=='temperate-plains'||world.generator!=='fictional-rolling-v1')return null;
 const tx=-3,tz=2,v=villageForTile(world,tx,tz);
 const h=v?.homes.find(a=>Math.abs(a.x+5173.0217)<.1&&Math.abs(a.z-5258.9778)<.1);
 if(!h)return null;
 const spec=selectVisual(visualFamily(world.seed,tx,tz),h,world.seed,true);
 const model=spec&&KIT_FOOTPRINTS['kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound)],body=model?.rects?.[0];
 if(!supportsVillageFracture(spec,body))return null;
 const [cx,cz,w,d]=body,c=Math.cos(h.angle),s=Math.sin(h.angle);
 const local=(x,z)=>({x:h.x+c*x+s*z,z:h.z-s*x+c*z});
 const u=cx-w/2+.78,wall=cz-d/2+.06;
 const aim=local(u,wall);
 const y0=footingHeights(world,h.x,h.z,Math.max(model.w,model.d),Math.min(model.w,model.d),h.angle,0).high-.07;
 for(const back of [4,3,2]){
  const p=local(u,wall-back),y=walkGround(world,p.x,p.z);
  if(!Number.isFinite(y)||blocksResident(world,p.x,p.z))continue;
  return {...p,y,yaw:Math.atan2(p.x-aim.x,p.z-aim.z),pitch:Math.atan2(y0+1.05-y-EYE_HEIGHT,back),
   key:tx+','+tz,tx,tz,type:v.type,homes:v.homes.length,fractureHouse:h};
 }
 return null;
}
export function marketArrival(world){
 const tx=-8,tz=-5,b=world.bounds;
 if(world.generator!=='fictional-rolling-v1'||world.id!=='temperate-plains'||
    tx<b.minX||tx>b.maxX||tz<b.minZ||tz>b.maxZ)return null;
 const v=villageForTile(world,tx,tz),h=v?.homes.find(a=>a.assetId==='sa-shop');
 if(!h)return null;
 const c=Math.cos(h.angle),s=Math.sin(h.angle);
 const x=h.x+1.3*c-10*s,z=h.z-1.3*s-10*c,y=walkGround(world,x,z);
 if(!(y>.15)||blocksResident(world,x,z))return null;
 return {x,y,z,yaw:Math.atan2(x-h.x,z-h.z),pitch:.16,key:tx+','+tz,tx,tz,type:v.type,homes:v.homes.length};
}
// A shareable visit uses the same arrival and collision rules as a random walk.
// Choose the verge before the central junction so a repeat visit faces into town.
export function settlementArrival(world,tx,tz,rand=()=>.24){
  const b=world.bounds,key=tx+','+tz;
  if(world.generator!=='fictional-rolling-v1'||!Number.isInteger(tx)||!Number.isInteger(tz)||
     tx<b.minX||tz<b.minZ||tx>b.maxX||tz>b.maxZ)return null;
  const v=villageForTile(world,tx,tz);if(!v||!v.homes.length)return null;
  const row=v.rows.find(r=>r.main);if(!row)return null;
  const centre=Number.isFinite(v.centreU)?v.centreU:0;
  const start=Math.max(row.start+4,Math.min(row.end-4,centre+(rand()-.5)*Math.min(90,v.half)));
  for(const u of [start,centre,0,-v.half*.35,v.half*.35]){
   if(u<row.start+2||u>row.end-2)continue;
   for(const side of [1,-1,0]){
    const off=side*(row.width*.5+.75),q=v.point(u,v.rowAt(row,u)+off),y=walkGround(world,q.x,q.z);
    if(y<=.15||!Number.isFinite(y)||blocksResident(world,q.x,q.z))continue;
    const p=v.point(u+1,v.rowAt(row,u+1)+off);
    return {...q,y,yaw:Math.atan2(q.x-p.x,q.z-p.z),key,tx,tz,type:v.type,homes:v.homes.length};
   }
  }
  return null;
}
export function chooseSettlement(world,previous=null,rand=Math.random){
 if(world.generator!=='fictional-rolling-v1')return null;
 const b=world.bounds,nx=b.maxX-b.minX+1,nz=b.maxZ-b.minZ+1,count=nx*nz;
 const seen=new Set();
 function at(i){
  if(seen.has(i))return null;seen.add(i);
  const tx=b.minX+i%nx,tz=b.minZ+Math.floor(i/nx),key=tx+','+tz;
  if(key===previous)return null;
  return settlementArrival(world,tx,tz,rand);
 }
 for(let i=0;i<Math.min(96,count*2);i++){const a=at(Math.min(count-1,Math.floor(rand()*count)));if(a)return a;}
 const offset=Math.min(count-1,Math.floor(rand()*count));
 for(let i=0;i<count;i++){const a=at((offset+i)%count);if(a)return a;}
 return null;
}
// Camera looks down -Z at yaw 0. Diagonal input is normalized.
export function moveIntent(yaw,forward,side,sprint=false){
 const length=Math.hypot(forward,side);if(!length)return {x:0,z:0};
 const speed=(sprint?RUN_SPEED:WALK_SPEED)/Math.max(1,length);
 return {x:(side*Math.cos(yaw)-forward*Math.sin(yaw))*speed,z:(-side*Math.sin(yaw)-forward*Math.cos(yaw))*speed};
}
export function stepResident(p,vel,dt,ground,blocked,jump=false){
 dt=Math.max(0,Math.min(.05,dt));const out={...p};
 if(jump&&out.grounded){out.grounded=false;out.vy=4.1;}
 const dx=vel.x*dt,dz=vel.z*dt,n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.12));
 function attempt(x,z){
  if(blocked(x,z))return;
  const h=ground(x,z);if(!Number.isFinite(h)||h<=.05||h>out.y+.38)return;
  out.x=x;out.z=z;if(out.grounded&&Math.abs(h-out.y)<=.38)out.y=h;
 }
 for(let i=0;i<n;i++){if(dx)attempt(out.x+dx/n,out.z);if(dz)attempt(out.x,out.z+dz/n);}
 const h=ground(out.x,out.z);
 if(out.grounded&&out.y-h>.38){out.grounded=false;out.vy=0;}
 if(!out.grounded){out.vy-=9.81*dt;out.y+=out.vy*dt;if(out.y<=h){out.y=h;out.vy=0;out.grounded=true;}}
 else{out.y=h;out.vy=0;}
 return out;
}
