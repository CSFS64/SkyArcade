// Shared, fictional building geometry. All damage dimensions are gameplay art values.
const TAU=Math.PI*2,EPS=1e-6,CUT_LIMIT=24,MAX_BUILDINGS=36;
const lerp=(a,b,t)=>a+(b-a)*t,clip=(n,a,b)=>Math.max(a,Math.min(b,n));
// GLB baseRects starts with the main body, followed by trim/door landings.
export function supportsVillageFracture(spec,body){
 return Boolean(spec&&!spec.compound&&!spec.wing&&!spec.veranda&&body);
}
export const buildingKey=(x,z)=>Math.round(x*1000)+':'+Math.round(z*1000);
function random(n){n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return ((n^(n>>>16))>>>0)/4294967296;}
export function toLocal(b,x,y,z){
 const c=Math.cos(b.yaw),s=Math.sin(b.yaw),dx=x-b.x,dz=z-b.z;return [c*dx-s*dz,y-b.y,s*dx+c*dz];
}
export function toWorld(b,x,y,z){
 const c=Math.cos(b.yaw),s=Math.sin(b.yaw);return [b.x+c*x+s*z,b.y+y,b.z-s*x+c*z];
}
const plane=(b,side)=>[b.z0,b.x1,b.z1,b.x0][side];
const dim=(side)=>side%2?0:2;
const extents=(b,side)=>side%2?[b.z0,b.z1]:[b.x0,b.x1];
const distanceToFace=(b,s,p)=>Math.abs(p[dim(s)]-plane(b,s));
function makeCut(b,side,p,seq){
 const j=dim(side),k=2-j,[lo,hi]=extents(b,side);
 const u=clip(p[k],lo,hi),v=clip(p[1],0,b.eave+.12);
 const seed=(Math.imul(seq+1,8597)+Math.round(u*211+v*371)+side*991)>>>0;
 const ru=1.32+random(seed+11)*.32,rv=1.48+random(seed+12)*.37;
 const uv=Array.from({length:8},(_,i)=>{
  const a=(i+random(seed+20)*.77)*TAU/8,r=.92+random(seed+101+i)*.08;
  return [u+ru*r*Math.cos(a),v+rv*r*Math.sin(a)];
 });
 return {side,uv};
}
function clipPolygon(poly,side,mix){
 if(!poly.length)return [];
 const out=[];
 let a=poly[poly.length-1],da=side(a);
 for(const b of poly){
  const db=side(b);
  if((db>=0)!==(da>=0))out.push(mix(a,b,da/(da-db)));
  if(db>=0)out.push(b);
  a=b;da=db;
 }
 return out;
}
function cutPlanes(b,cut){
 const j=dim(cut.side),k=2-j,d=plane(b,cut.side);
 const out=[p=>p[j]-d+.63,p=>d+.63-p[j]];
 for(let i=0;i<cut.uv.length;i++){
  const a=cut.uv[i],e=cut.uv[(i+1)%cut.uv.length],du=e[0]-a[0],dv=e[1]-a[1];
  out.push(p=>du*(p[1]-a[1])-dv*(p[k]-a[0]));
 }
 return out;
}
function mix(a,b,t){return a.map((x,i)=>lerp(x,b[i],t));}
function subtract(poly,planes,removed){
 // Successively peel away the half outside each plane. What remains lies
 // inside the cut and is not emitted. This retains crossing faces and UVs.
 for(const f of planes){
  const out=clipPolygon(poly,p=>-f(p)-EPS,mix);
  if(out.length>=3)removed.push(out);
  poly=clipPolygon(poly,f,mix);
  if(poly.length<3)break;
 }
}
function inCut(b,cut,p){return cutPlanes(b,cut).every(f=>f(p)>=-EPS);}
function bearing(b,cuts,s){
 // An eave remains connected only where some continuous wall strips reach the base.
 const [lo,hi]=extents(b,s);
 let surviving=0;
 for(let i=0;i<24;i++){
  const x=lerp(lo,hi,(i+.5)/24),z=plane(b,s);
  if(!cuts.some(c=>c.side===s&&c.uv.some(q=>q[0]<x)&&c.uv.some(q=>q[0]>x)))surviving++;
 }
 return surviving>=6;
}
export function makeFracture(b,cuts){
 const cutSets=cuts.map(c=>cutPlanes(b,c)),roofY=b.eave-.27;
 return function divide(tri,staticTri,roofTri){
  const lo=Math.min(...tri.map(p=>p[1])),hi=Math.max(...tri.map(p=>p[1]));
  const above=p=>p[1]-roofY,emit=(p,f)=>{for(let i=1;i<p.length-1;i++)f(p[0],p[i],p[i+1]);};
  // The upper shell (roof, gable cap and eaves) stays one rigid body.
  if(hi>roofY)emit(lo>=roofY?tri:clipPolygon(tri,above,mix),roofTri);
  if(lo>=roofY)return;
  let faces=[hi<=roofY?tri:clipPolygon(tri,p=>-above(p),mix)];
  for(const planes of cutSets){
   const next=[];
   for(const face of faces){
    if(planes.some(p=>face.every(v=>p(v)<-EPS)))next.push(face);
    else subtract(face,planes,next);
   }
   faces=next;
  }
  for(const face of faces)emit(face,staticTri);
 };
}
// A deterministic rigid roof in its cross section: suspension about the last
// eave, then free rotation/translation and inelastic ground contact impulses.
// Positions are game-world units, not a solver for real structures.
export function roofTrajectory(b,hinge,initial){
 const dt=1/90,frames=[],h=b.h-b.eave,d=b.z1-b.z0;
 const pivot=[b.eave,hinge<0?b.z0:b.z1],cy=b.eave+h*.36,cz=(b.z0+b.z1)*.5;
 const hull=[[b.eave-.25,b.z0-.38],[b.eave-.25,b.z1+.38],[b.h,cz]].map(([y,z])=>[y-cy,z-cz]);
 const inertia=(h*h+d*d)/12;
 let y=initial?.[0]??cy,z=initial?.[1]??cz,a=initial?.[2]??0,vy=0,vz=0,w=initial?.[3]??0;
 let pinned=hinge!==0&&!initial;
 const rot=(y,z)=>[Math.cos(a)*y-Math.sin(a)*z,Math.sin(a)*y+Math.cos(a)*z];
 let groundHits=0;
 for(let i=0;i<=540;i++){
  if(i%6===0)frames.push([y,z,a,w].map(v=>Math.round(v*10000)/10000));
  if(pinned){
   const [dy,dz]=rot(cy-pivot[0],cz-pivot[1]);
   // Torque from the weight about the remaining connection.
   w+=9.81*dz/(inertia+dy*dy+dz*dz)*dt; // positive angle lowers +z
   a+=w*dt;const [my,mz]=rot(cy-pivot[0],cz-pivot[1]);
   y=pivot[0]+my;z=pivot[1]+mz;vy=-mz*w;vz=my*w;
   if(Math.abs(a)>.64)pinned=false;
   continue;
  }
  vy-=9.81*dt;y+=vy*dt;z+=vz*dt;a+=w*dt;
  let min=Infinity,lever=0;
  for(const corner of hull){const [dy,dz]=rot(...corner);if(y+dy<min){min=y+dy;lever=-dz;}}
  if(min<(b.floor??0)){
   y+=(b.floor??0)-min;const normal=vy+lever*w;
   if(normal<0){const impulse=-1.08*normal/(1+lever*lever/inertia);vy+=impulse;w+=lever*impulse/inertia;}
   vz*=.90;w*=.93;groundHits++;
   if(groundHits>28&&Math.hypot(vy,vz,w)<.16){frames.push([y,z,a,0].map(v=>Math.round(v*10000)/10000));break;}
  }
 }
 return frames;
}
export function roofPose(d,now){
 const r=d.roof;if(!r)return null;
 const i=clip((now-r.at)*.015,0,r.frames.length-1),j=Math.floor(i),a=r.frames[j],b=r.frames[Math.min(j+1,r.frames.length-1)];
 const [y,z,angle]=a.map((v,k)=>lerp(v,b[k],i-j));
 const cy=d.eave+(d.h-d.eave)*.36,cz=(d.z0+d.z1)*.5,c=Math.cos(angle),s=Math.sin(angle);
 return {y:y-c*cy+s*cz,z:z-s*cy-c*cz,angle,centerY:y,centerZ:z,spin:lerp(a[3],b[3],i-j)};
}
export function wallBlocks(b,x,y,z,r,now){
 const p=toLocal(b,x,y,z),[lx,ly,lz]=p;
 const extra=b.roof?8:.8;
 if(lx<b.x0-r||lx>b.x1+r||lz<b.z0-r-extra||lz>b.z1+r+extra)return false;
 for(let side=0;side<4;side++){
  const j=dim(side),k=2-j,[lo,hi]=extents(b,side);
  if(distanceToFace(b,side,p)>r+.10||p[k]<lo-r||p[k]>hi+r)continue;
  const base=Math.max(.05,ly+.17);
  let clear=true;
  for(const dy of [0,.75,1.37])for(const du of [-r,0,r]){
   const q=p.slice();q[k]+=du;q[1]=base+dy;q[j]=plane(b,side);
   if(!b.cuts.some(c=>c.side===side&&inCut(b,c,q)))clear=false;
  }
  if(!clear)return true;
 }
 const pose=roofPose(b,now);
 if(pose){
  const cz=(b.z0+b.z1)*.5;
  const c=Math.cos(pose.angle),s=Math.sin(pose.angle);
  for(const dy of [.25,.85,1.45]){
   const Y=(ly+dy)-pose.y,Z=lz-pose.z,oy=c*Y+s*Z,oz=-s*Y+c*Z;
   const h=b.eave+(b.h-b.eave)*(1-clip(Math.abs(oz-cz)/((b.z1-b.z0)*.5+.42),0,1));
   if(oz>=b.z0-.5&&oz<=b.z1+.5&&oy>h-.34&&oy<h+.30)return true;
  }
 }
 return false;
}
export function createBuildingDamage({now=Date.now,occupied=()=>false,cooldown=10*60*1000}={}){
 const entries=new Map();let seq=0;
 function hit(b,point){
  if(!b||!point?.every(Number.isFinite))return false;
  const old=entries.get(b.id);if(!old&&entries.size>=MAX_BUILDINGS)return false;
  const p=toLocal(b,...point);
  if(p[1]>b.eave+.4)return false;
  const sides=[0,1,2,3].filter(s=>{
   const [lo,hi]=extents(b,s),u=p[2-dim(s)];
   return distanceToFace(b,s,p)<.76&&u>=lo-.38&&u<=hi+.38;
  });
  if(!sides.length||old?.cuts.length>CUT_LIMIT-sides.length)return false;
  if(old&&sides.every(s=>old.cuts.some(c=>c.side===s&&inCut(b,c,p))))return false;
  const at=now(),d={...b,cuts:[...old?.cuts||[],...sides.map(s=>makeCut(b,s,p,seq))],restoreAt:at+cooldown,roof:old?.roof??null};
  const front=bearing(d,d.cuts,0),rear=bearing(d,d.cuts,2);
  if(!d.roof&&(!front||!rear)){
   const hinge=front?-1:rear?1:0;
   d.roof={at,hinge,frames:roofTrajectory(d,hinge)};
  }else if(d.roof?.hinge&&!front&&!rear&&at-d.roof.at<1350){
   const p=roofPose(d,at);d.roof={at,hinge:0,frames:roofTrajectory(d,0,[p.centerY,p.centerZ,p.angle,p.spin])};
  }
  entries.set(b.id,d);seq++;return true;
 }
 function prune(){let changed=false;const t=now();for(const [id,d] of entries)if(t>=d.restoreAt&&!occupied(d)){entries.delete(id);changed=true;}if(changed)seq++;return changed;}
 const snapshot=(known)=>known===seq?{}:{buildingDamage:{seq,now:now(),entries:[...entries.values()]}};
 return {hit,prune,snapshot,list:()=>[...entries.values()]};
}

// Client page-local state. Server clock is paired with the client's receipt
// time; late joiners play a roof at its current phase, never from the start.
let remoteSeq=-1,remoteTime=0,receivedAt=0,remoteEntries=new Map();
export function acceptBuildingDamage(s){
 if(!s||!Number.isSafeInteger(s.seq)||!Number.isFinite(s.now)||!Array.isArray(s.entries))return;
 const at=Date.now();if(s.now<remoteTime||(s.seq<remoteSeq&&s.now-remoteTime<1500))return;
 remoteTime=s.now;receivedAt=at;remoteSeq=s.seq;
 const prev=remoteEntries;remoteEntries=new Map(s.entries.map(d=>{
  const old=prev.get(d.id);
  return [d.id,old?.restoreAt===d.restoreAt&&old?.cuts.length===d.cuts.length?old:d];
 }));
}
export function currentBuildingDamage(){return remoteEntries;}
export function buildingSequence(){return remoteSeq;}
export function buildingTime(){return remoteTime+(Date.now()-receivedAt);}
