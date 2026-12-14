import {scenicRoadPaths,hash,villageForTile} from './public/countryside-layout.mjs';
import {elevation,contains,hasTile} from './public/world-pack.mjs';
import {VEHICLE_ART,visualJunctionOwner} from './public/vehicle-art.mjs';
// Server-owned traffic. Rendering and contact sample the same published poses.
export const AMBIENT_TICK_MS=100,AMBIENT_SNAPSHOT_MS=200,AMBIENT_MAX_CARS=256;
const REGION_LIMIT=128,HOLD_MS=20000,SEND_RADIUS=2800;
export function makeSharedAmbient(world,available=VEHICLE_ART.map(a=>a.id)){
 const models=new Set(available),assets=VEHICLE_ART.filter(a=>models.has(a.id));
 const tiles=new Map(),nodes=new Map(),strips=new Map(),cars=[],regions=new Map();
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t;
 const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
 const nodeKey=p=>Math.round(p.x*100)+','+Math.round(p.z*100);
 let previousCars=new Map(),duration=AMBIENT_SNAPSHOT_MS;
 let dirty=true,serial=0,lastTick=null,lastRegions=-Infinity,lastFill=-Infinity,lastPublish=-Infinity,seq=0,publication={seq:0,time:0,cars:[]};
 function add(key,t){
  tiles.delete(key);dirty=true;
  const paths=scenicRoadPaths(world,t.x,t.z),list=[];
  function addStrip(id,points,width,type){
   if(points.length<2)return;
   const dist=[0];
   for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(elevation(world,b.x,b.z)<7||elevation(world,(a.x+b.x)/2,(a.z+b.z)/2)<7)return;
    dist.push(dist.at(-1)+Math.hypot(b.x-a.x,b.z-a.z));
   }
   if(elevation(world,points[0].x,points[0].z)<7||dist.at(-1)<20)return;
   list.push({id,points,dist,length:dist.at(-1),width,type,lod:0,a:nodeKey(points[0]),b:nodeKey(points.at(-1))});
  }
  for(let i=0;i<paths.length;i++){const p=paths[i];addStrip(key+':'+i,p.points,p.width,p.type);}
  // The central village street joins the two ribbon endpoints.
  const v=villageForTile(world,t.x,t.z),row=v?.rows.find(r=>r.offset===0);
  if(row){
   const from=row.start+5,to=row.end-5,n=Math.max(2,Math.ceil((to-from)/12)),points=[];
   for(let i=0;i<=n;i++){const u=i===n?to:mix(from,to,i/n);points.push(v.point(u,v.rowAt(row,u)));}
   addStrip(key+':village',points,row.width,1/3);
  }
  tiles.set(key,list);
 }
 function drop(key){if(tiles.delete(key))dirty=true;}
 function rebuild(){
  const previous=new Map(nodes);nodes.clear();strips.clear();
  for(const list of tiles.values())for(const s of list){
   strips.set(s.id,s);
   for(const [id,dir] of [[s.a,1],[s.b,-1]]){
    let n=nodes.get(id);if(!n){n={links:[],owner:previous.get(id)?.owner??null};nodes.set(id,n);}n.links.push({s,dir});
   }
  }
  for(const c of cars){
   const s=strips.get(c.s.id);
   if(s){c.s=s;c.d=clamp(c.d,0,s.length);}else c.retire=true;
  }
  dirty=false;
 }
 function sample(s,d,dir){
  const pos=clamp(dir===1?d:s.length-d,0,s.length);
  let lo=1,hi=s.dist.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(s.dist[mid]<pos)lo=mid+1;else hi=mid;}
  const a=s.points[lo-1],b=s.points[lo],span=s.dist[lo]-s.dist[lo-1]||1,t=clamp((pos-s.dist[lo-1])/span,0,1);
  const dx=(b.x-a.x)/span*dir,dz=(b.z-a.z)/span*dir;
  const start=nodes.get(dir===1?s.a:s.b),end=nodes.get(dir===1?s.b:s.a);
  const taper=Math.min(start?.links.length===2?1:smooth(d/10),end?.links.length===2?1:smooth((s.length-d)/10));
  const off=Math.min(1.65,s.width*.25)*taper;
  return {x:mix(a.x,b.x,t)-dz*off,z:mix(a.z,b.z,t)+dx*off,dx,dz};
 }
 function choice(c){
  const n=nodes.get(c.dir===1?c.s.b:c.s.a);if(!n)return null;
  const links=n.links.filter(l=>l.s.id!==c.s.id);
  if(!links.length)return null;
  // Prefer a visually straight continuation, with occasional turns at junctions.
  const here=sample(c.s,c.s.length,c.dir);
  let best=null,score=-Infinity;
  for(const l of links){
   const next=sample(l.s,0,l.dir),dot=here.dx*next.dx+here.dz*next.dz;
   const varied=hash(c.id,c.hops+Math.round(next.x),world.seed+1913+Math.round(next.z));
   const value=dot*.65+varied*.65+(l.s.type===0?.12:0);
   if(value>score){best=l;score=value;}
  }
  return best;
 }

 function regionUpdate(players,now){
  const wanted=new Map(),s=world.tileSize,radius=Math.min(4,Math.max(2,Math.ceil((SEND_RADIUS+500)/s)));
  for(const p of players){
   if(!contains(world,p.x,p.z))continue;
   const tx=Math.floor(p.x/s),tz=Math.floor(p.z/s);
   for(let dz=-radius;dz<=radius;dz++)for(let dx=-radius;dx<=radius;dx++){
    const x=tx+dx,z=tz+dz;if(!hasTile(world,x,z))continue;
    const key=x+','+z,rank=Math.max(Math.abs(dx),Math.abs(dz));
    if(!wanted.has(key)||wanted.get(key).rank>rank)wanted.set(key,{x,z,rank});
   }
  }
  const prioritized=[...wanted].sort((a,b)=>a[1].rank-b[1].rank||a[0].localeCompare(b[0])).slice(0,REGION_LIMIT),active=new Set(prioritized.map(([k])=>k));
  for(const [k,r] of regions){
   if(active.has(k))r.at=now;
   else if(now-r.at>HOLD_MS||regions.size>=REGION_LIMIT&&prioritized.some(([id])=>!regions.has(id))){regions.delete(k);drop(k);}
  }
  let added=0;
  for(const [k,t] of prioritized){
   if(regions.has(k)||regions.size>=REGION_LIMIT||added>=4)continue;
   regions.set(k,{at:now});add(k,{...t,lod:0});added++;
  }
 }
 function populate(players){
  if(!players.length||!assets.length||cars.length>=AMBIENT_MAX_CARS)return;
  const candidates=[];
  for(const s of strips.values()){
   if(s.length<90)continue;
   for(const dir of [1,-1]){
    const end=nodes.get(dir===1?s.b:s.a);if(!end||end.links.length<2)continue;
    const n=Math.max(1,Math.floor(s.length/330));
    for(let i=0;i<n;i++){
     const r=hash(i+dir*17,Math.round(s.points[0].x+s.points[0].z),world.seed+1910),d=(i+.3+.4*r)*s.length/n;
     if(d<24||s.length-d<24)continue;
     const p=sample(s,d,dir);let range=Infinity;
     for(const v of players)range=Math.min(range,Math.hypot(v.x-p.x,v.z-p.z));
     if(range>SEND_RADIUS+1200)continue;
     if(cars.some(c=>!c.retire&&c.s.id===s.id&&c.dir===dir&&Math.abs(c.d-d)<210))continue;
     const pool=assets.filter(a=>r>.82?a.kind==='truck':r>.68?a.kind==='van':a.kind==='car'),list=pool.length?pool:assets;
     candidates.push({s,d,dir,r,p,range,asset:list[Math.min(list.length-1,Math.floor((r*997%1)*list.length))]});
    }
   }
  }
  const initial=cars.length===0;
  candidates.sort((a,b)=>initial?a.range-b.range:b.range-a.range);
  const limit=Math.min(AMBIENT_MAX_CARS,Math.max(36,regions.size*5));let added=0;
  for(const v of candidates){
   if(cars.length>=limit||added>=(initial?36:12))break;
   // Render fade handles entry into the visible scene; fill newly active areas
   // even when a different area already has its own cars.
   if(cars.some(c=>!c.retire&&c.s.id===v.s.id&&c.dir===v.dir&&Math.abs(c.d-v.d)<210))continue;
   cars.push({id:++serial,s:v.s,d:v.d,dir:v.dir,asset:v.asset,speed:10+v.r*7,cruise:10+v.r*7,hops:0,wait:0,retire:false,yaw:Math.atan2(v.p.dx,v.p.dz),pos:v.p});added++;
  }
 }
 function advance(players,now){
  if(world.generator!=='fictional-rolling-v1'||!assets.length)return;
  const dt=lastTick===null?0:clamp((now-lastTick)/1000,0,.2);lastTick=now;
  if(now-lastRegions>=500){lastRegions=now;regionUpdate(players,now);}
  if(dirty)rebuild();
  for(let i=cars.length-1;i>=0;i--)if(cars[i].retire)cars.splice(i,1);
  if(now-lastFill>=1000){lastFill=now;populate(players);}
  const laneGroups=new Map();
  for(const c of cars)if(!c.retire){const k=c.s.id+':'+c.dir;const list=laneGroups.get(k)||[];list.push(c);laneGroups.set(k,list);}
  for(const list of laneGroups.values())list.sort((a,b)=>a.d-b.d);
  const plans=new Map(),approaches=new Map(),clearing=new Map();
  // Only the first car in a lane may request a junction. A car still
  // clearing the junction holds it; waiting cars never hold each other.
  for(const list of laneGroups.values()){
   const front=list.at(-1);
   for(const c of list){
    const startNode=nodes.get(c.dir===1?c.s.a:c.s.b);
    if(startNode?.links.length>2&&c.d<14){
     const occupants=clearing.get(startNode)||[];occupants.push(c);clearing.set(startNode,occupants);
    }
    const remaining=c.s.length-c.d,endNode=nodes.get(c.dir===1?c.s.b:c.s.a),next=choice(c);
    plans.set(c,next);
    if(c!==front||endNode?.links.length<=2||!endNode||remaining>20||!next)continue;
    const outgoing=laneGroups.get(next.s.id+':'+next.dir)||[];
    const exitClear=!outgoing.some(v=>v.d<24);
    c.wait+=dt;
    const requests=approaches.get(endNode)||[];
    requests.push({car:c,exitClear,wait:c.wait,distance:remaining});approaches.set(endNode,requests);
   }
  }
  for(const n of nodes.values())n.owner=visualJunctionOwner(n.owner,clearing.get(n)||[],approaches.get(n)||[]);
  for(const list of laneGroups.values())for(let i=list.length-1;i>=0;i--){
   const c=list[i];if(c.retire)continue;
   const n=nodes.get(c.dir===1?c.s.b:c.s.a),remaining=c.s.length-c.d,lead=list[i+1];
   let desired=c.cruise;
   if(c.s.type!==0)desired*=.75;
   if(lead){const gap=lead.d-c.d;desired=Math.min(desired,Math.max(0,(gap-9)*.65));}
   const next=plans.get(c),junction=n?.links.length>2;
   if(junction){
    if(remaining<34)desired=Math.min(desired,4.5+remaining*.15);
    if(remaining<12){
     if(n.owner!==c)desired=Math.min(desired,Math.max(0,(remaining-7)*.8));
    }
   }
   if(!next&&remaining<28)desired=Math.min(desired,Math.max(0,(remaining-3)*.6));
   c.speed+=clamp(desired-c.speed,-4*dt,2.2*dt);
   let travel=Math.max(0,c.speed*dt);
   if(lead)travel=Math.min(travel,Math.max(0,lead.d-c.d-8));
   if(junction&&n.owner!==c)travel=Math.min(travel,Math.max(0,remaining-7));
   c.d+=travel;
   if(c.d>=c.s.length-.02&&next&&(!junction||n.owner===c)){
    c.d=Math.max(0,c.d-c.s.length);c.s=next.s;c.dir=next.dir;c.hops++;c.wait=0;
   }else if(!next&&remaining<5&&c.speed<.7){
    // At a genuine end of available scenery keep the car parked until it
    // is distant or behind the view; never teleport it to the strip start.
    c.speed=0;
   }
   c.pos=sample(c.s,c.d,c.dir);
   const yaw=Math.atan2(c.pos.dx,c.pos.dz),angle=Math.atan2(Math.sin(yaw-c.yaw),Math.cos(yaw-c.yaw));
   c.yaw+=clamp(angle,-dt*2.4,dt*2.4);
   if(!contains(world,c.pos.x,c.pos.z))c.retire=true;
  }

  if(now-lastPublish>=AMBIENT_SNAPSHOT_MS){
   previousCars=new Map(publication.cars.map(row=>[row[0],row]));
   duration=clamp(Math.round(now)-publication.time,100,500);
   lastPublish=now;publication={seq:++seq,time:Math.round(now),cars:cars.filter(c=>!c.retire).map(c=>[c.id,c.asset.id,Math.round(c.pos.x*10)/10,Math.round(c.pos.z*10)/10,Math.round(c.yaw*1000)/1000])};
  }
 }
 function snapshot(x,z,after=-1){
  if(after===publication.seq)return undefined;
  return {seq:publication.seq,time:publication.time,cars:publication.cars.filter(c=>(c[2]-x)**2+(c[3]-z)**2<=SEND_RADIUS**2)};
 }
 // Follow the same delayed interpolation as ambient-traffic.mjs. Match by
 // stable car ID so a replacement never sweeps across the old car's route.
 function contactCars(from,to,begin,end){
  const out=[];
  for(const row of publication.cars){
   const [id,model,x,z,yaw]=row;
   if(x<Math.min(from.x,to.x)-25||x>Math.max(from.x,to.x)+25||
      z<Math.min(from.z,to.z)-25||z>Math.max(from.z,to.z)+25)continue;
   const prev=previousCars.get(id)??row;
   const turn=Math.atan2(Math.sin(yaw-prev[4]),Math.cos(yaw-prev[4]));
   const at=now=>{
    const t=clamp((now-publication.time)/duration,0,1);
    return [mix(prev[2],x,t),mix(prev[3],z,t),prev[4]+turn*t];
   };
   out.push([model,...at(begin),...at(end)]);
  }
  return out;
 }
 return {advance,snapshot,contactCars,stats:()=>({regions:regions.size,vehicles:cars.length,sequence:seq})};
}
