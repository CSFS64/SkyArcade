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
export function roofPanels(b){
 const panels=[],mid=(b.z0+b.z1)*.5;
 for(let side=0;side<2;side++)for(let lane=0;lane<3;lane++){
  const x0=lerp(b.x0-.21,b.x1+.21,lane/3),x1=lerp(b.x0-.21,b.x1+.21,(lane+1)/3);
  const z0=side?mid:b.z0-.21,z1=side?b.z1+.21:mid;
  const low=b.eave-.11,high=b.h-.08;
  panels.push({id:side*3+lane,side,x0,x1,z0,z1,center:[(x0+x1)*.5,(low+high)*.5,(z0+z1)*.5],
   tilt:Math.atan2(side?high-low:low-high,z1-z0),half:[(x1-x0)*.5-.035,.11,Math.hypot((z1-z0)*.5,(high-low)*.5)-.035]});
 }
 return panels;
}
function supportScore(b,p,cuts){
 let failed=0;const side=p.side?2:0;
 const front=cuts.filter(c=>c.side===side);
 for(let i=0;i<11;i++){
  const x=lerp(p.x0,p.x1,(i+.5)/11);
  if(front.some(c=>c.uv.some(q=>q[0]<x)&&c.uv.some(q=>q[0]>x)))failed++;
 }
 // A coarse gameplay joint, not a load-bearing calculation.
 return failed/11;
}
function choosePanels(b,cuts,point,already){
 const all=roofPanels(b),ids=new Set();
 for(const p of all)if(!already.has(p.id)&&supportScore(b,p,cuts)>.57)ids.add(p.id);
 const [x,y,z]=point;
 if(y>b.eave-.12){
  const near=all.filter(p=>x>=p.x0-.19&&x<=p.x1+.19&&z>=p.z0-.19&&z<=p.z1+.19&&!already.has(p.id));
  for(const p of near)ids.add(p.id);
 }
 return [...ids];
}
export function makeFracture(b,cuts){
 const cutSets=cuts.map(c=>cutPlanes(b,c)),roofY=b.eave-.27,panels=roofPanels(b);
 return function divide(tri,staticTri,roofTri){
  const lo=Math.min(...tri.map(p=>p[1])),hi=Math.max(...tri.map(p=>p[1]));
  const above=p=>p[1]-roofY,emit=(p,f)=>{for(let i=1;i<p.length-1;i++)f(p[0],p[i],p[i+1]);};
  // Fracture the upper shell spatially while retaining all original vertex attributes.
  if(hi>roofY){
   const shell=lo>=roofY?tri:clipPolygon(tri,above,mix);
   const mid=(b.z0+b.z1)*.5;
   for(const p of panels){
    const lane=p.id%3;
    let part=clipPolygon(shell,v=>p.side?v[2]-mid:mid-v[2],mix);
    if(lane>0)part=clipPolygon(part,v=>v[0]-p.x0,mix);
    if(lane<2)part=clipPolygon(part,v=>p.x1-v[0],mix);
    emit(part,(...verts)=>roofTri(...verts,p.id));
   }
  }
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
// The server supplies engine-calculated position/quaternion frames. Moving
// geometry is always relative to the original panel centroid.
export function roofPanelPose(d,id,now){
 const r=d.roof,frames=r?.tracks?.[id];if(!frames?.length)return null;
 const i=clip((now-r.at)/r.frameMs,0,frames.length-1),k=Math.floor(i),a=frames[k],b=frames[Math.min(k+1,frames.length-1)];
 const alpha=i-k,sgn=a[3]*b[3]+a[4]*b[4]+a[5]*b[5]+a[6]*b[6]<0?-1:1;
 const q=a.slice(3).map((x,j)=>lerp(x,b[j+3]*sgn,alpha));
 const len=Math.hypot(...q)||1;
 return {center:a.slice(0,3).map((x,j)=>lerp(x,b[j],alpha)),q:q.map(x=>x/len)};
}
function rotate(v,q){const [x,y,z,w]=q,a=y*v[2]-z*v[1],b=z*v[0]-x*v[2],c=x*v[1]-y*v[0];return [v[0]+2*(w*a+y*c-z*b),v[1]+2*(w*b+z*a-x*c),v[2]+2*(w*c+x*b-y*a)];}
export function roofPanelBlocks(d,panel,point,r,now){
 const pose=roofPanelPose(d,panel.id,now);if(!pose)return false;
 const q=pose.q,v=rotate(point.map((n,i)=>n-pose.center[i]),[-q[0],-q[1],-q[2],q[3]]);
 const co=Math.cos(panel.tilt),si=Math.sin(panel.tilt),hy=co*v[1]+si*v[2],hz=-si*v[1]+co*v[2];
 return Math.abs(v[0])<panel.half[0]+r&&Math.abs(hy)<panel.half[1]+r&&Math.abs(hz)<panel.half[2]+r;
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
 if(b.roof)for(const panel of roofPanels(b))for(const dy of [.18,.72,1.27])if(roofPanelBlocks(b,panel,[lx,ly+dy,lz],r,now))return true;
 return false;
}
export function createBuildingDamage({now=Date.now,occupied=()=>false,cooldown=10*60*1000,simulateRoof=()=>null}={}){
 const entries=new Map();let seq=0;
 function hit(b,point){
  if(!b||!point?.every(Number.isFinite))return false;
  const old=entries.get(b.id);if(!old&&entries.size>=MAX_BUILDINGS)return false;
  const p=toLocal(b,...point);
  if(p[1]>b.h+.45||p[1]<-.25)return false;
  const sides=p[1]>b.eave+.22?[]:[0,1,2,3].filter(s=>{
   const [lo,hi]=extents(b,s),u=p[2-dim(s)];
   return distanceToFace(b,s,p)<.76&&u>=lo-.38&&u<=hi+.38;
  });
  const existing=old?.cuts||[];
  const newSides=sides.filter(side=>!existing.some(c=>c.side===side&&inCut(b,c,p))).slice(0,Math.max(0,CUT_LIMIT-existing.length));
  const at=now(),d={...b,cuts:[...existing,...newSides.map(s=>makeCut(b,s,p,seq))],restoreAt:at+cooldown,roof:old?.roof??null};
  const releases=choosePanels(d,d.cuts,p,new Set(Object.keys(d.roof?.tracks||{}).map(Number)));
  if(releases.length)d.roof=simulateRoof(d,at,releases,p)??d.roof;
  if(!newSides.length&&(d.roof===old?.roof||!d.roof))return false;
  d.version=seq+1;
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
  return [d.id,old?.version===d.version?old:d];
 }));
}
export function currentBuildingDamage(){return remoteEntries;}
export function buildingSequence(){return remoteSeq;}
export function buildingTime(){return remoteTime+(Date.now()-receivedAt);}
