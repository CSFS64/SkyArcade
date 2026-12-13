// Pure map display geometry for the fictional game. x east, z south.
export const FLIGHT_HORIZONTAL_FOV=Math.PI/2;
export const MAP_NAME_LIMIT=16;
export function mapName(value){
 const a=Array.from(String(value??'').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim()||'Pilot');
 return a.length>MAP_NAME_LIMIT?a.slice(0,MAP_NAME_LIMIT-1).join('')+'…':a.join('');
}
export function headingVector(heading){return {x:Math.sin(heading),y:-Math.cos(heading)};}
// Intersect a forward ray with the viewport, including an origin outside the view.
export function rayToEdge(p,d,width,height){
 if(![p.x,p.y,d.x,d.y,width,height].every(Number.isFinite)||width<=0||height<=0)return null;
 let enter=0,exit=Infinity;
 for(const [a,b,max] of [[p.x,d.x,width],[p.y,d.y,height]]){
  if(Math.abs(b)<1e-10){if(a<0||a>max)return null;continue;}
  const t1=-a/b,t2=(max-a)/b;enter=Math.max(enter,Math.min(t1,t2));exit=Math.min(exit,Math.max(t1,t2));
 }
 if(exit<enter||!Number.isFinite(exit)||exit<=0)return null;
 return {x:Math.max(0,Math.min(width,p.x+d.x*exit)),y:Math.max(0,Math.min(height,p.y+d.y*exit))};
}
// Project the two horizontal center-row camera rays onto the map plane.
export function cameraEdges(p,fov=FLIGHT_HORIZONTAL_FOV){
 const q=[p.qx,p.qy,p.qz,p.qw],n=Math.hypot(...q),half=fov/2;
 const fallback=()=>[-half,half].map(a=>headingVector((Number.isFinite(p.heading)?p.heading:0)+a));
 if(!q.every(Number.isFinite)||n<1e-8||!Number.isFinite(fov)||fov<=0||fov>=Math.PI)return fallback();
 const [qx,qy,qz,qw]=q.map(v=>v/n);
 return [-1,1].map((side,i)=>{
  const x=side*Math.tan(half),y=0,z=-1;
  // v' = v + 2*w*(q cross v) + 2*q cross (q cross v)
  const tx=2*(qy*z-qz*y),ty=2*(qz*x-qx*z),tz=2*(qx*y-qy*x);
  const dx=x+qw*tx+qy*tz-qz*ty,dz=z+qw*tz+qx*ty-qy*tx,l=Math.hypot(dx,dz);
  return l<1e-6?fallback()[i]:{x:dx/l,y:dz/l};
 });
}
export function slantDistance(p,s){return p&&s&&[p.x,p.y,p.z,s.x,s.y,s.z].every(Number.isFinite)?Math.hypot(p.x-s.x,p.y-s.y,p.z-s.z):null;}
export function distanceLabel(d){return !Number.isFinite(d)?'—':d>=1000?(d/1000).toFixed(2)+' km':Math.round(d)+' m';}
export function coordinateLabel(p){return 'X '+Math.round(p.x)+'  Z '+Math.round(p.z);}

// Follow a new flight exactly once; a temporary network failure must not undo a manual pan.
export function nextFlightFocus(previous,snapshot){
 if(!snapshot?.state)return {id:null,focus:false};
 if(snapshot.status==='ended'||snapshot.status==='held')return {id:previous,focus:false};
 const id=snapshot.trail?.id??snapshot.state.id;
 if(!id)return {id:previous,focus:false};
 return {id,focus:previous!==id};
}
