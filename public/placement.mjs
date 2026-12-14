// Ground-plane occupancy for settlement detail: oriented rectangles and circles in world x/z, kept in a
// spatial hash. Street life registers fixed things first (roads, buildings, trunks, fences, gateways,
// poles, pipe supports, pavements) and places movable things (cars, benches, yard props, wells) only where
// they fit. Pure (no Three.js); shared by the worker, the main thread and the placement audit test.

// yaw like Object3D.rotation.y: local x → (cos yaw, −sin yaw), local z → (sin yaw, cos yaw).
export const rect=(x,z,w,d,yaw=0)=>({type:'rect',x,z,hw:w/2,hd:d/2,c:Math.cos(yaw),s:Math.sin(yaw)});
export const circle=(x,z,r)=>({type:'circle',x,z,r});
// Segment of a given thickness (fences, kerbs).
export function segment(ax,az,bx,bz,thick=.12){const len=Math.hypot(bx-ax,bz-az)||1e-3;return rect((ax+bx)/2,(az+bz)/2,len,thick,-Math.atan2(bz-az,bx-ax));}

function axes(r){return [[r.c,-r.s],[r.s,r.c]];}
function project(r,ax){const e=Math.abs(r.hw*(r.c*ax[0]-r.s*ax[1]))+Math.abs(r.hd*(r.s*ax[0]+r.c*ax[1])),m=r.x*ax[0]+r.z*ax[1];return [m-e,m+e];}
function rectRect(a,b){for(const ax of [...axes(a),...axes(b)]){const p=project(a,ax),q=project(b,ax);if(p[1]<=q[0]||q[1]<=p[0])return false;}return true;}
function circleRect(c,r){
 const dx=c.x-r.x,dz=c.z-r.z,lx=dx*r.c-dz*r.s,lz=dx*r.s+dz*r.c;
 const cx=Math.max(-r.hw,Math.min(r.hw,lx)),cz=Math.max(-r.hd,Math.min(r.hd,lz));
 return (lx-cx)**2+(lz-cz)**2<c.r*c.r;
}
export function overlaps(a,b){
 if(a.type==='circle'&&b.type==='circle')return (a.x-b.x)**2+(a.z-b.z)**2<(a.r+b.r)**2;
 if(a.type==='circle')return circleRect(a,b);if(b.type==='circle')return circleRect(b,a);
 return rectRect(a,b);
}
export function grow(s,m){return s.type==='circle'?{...s,r:s.r+m}:{...s,hw:s.hw+m,hd:s.hd+m};}
function extent(s){if(s.type==='circle')return s.r;return Math.abs(s.hw*s.c)+Math.abs(s.hd*s.s)+Math.abs(s.hw*s.s)+Math.abs(s.hd*s.c);}

// Kinds of claims. Movable things test against everything that is solid or must stay clear.
export const SOLID=Object.freeze(['road','building','trunk','fence','gateway','pole','pipe','pavement','prop','car','fixture','well','branch']);

export function makeClaims(cell=8){
 const grid=new Map(),all=[];
 const keys=s=>{const e=extent(s),x0=Math.floor((s.x-e)/cell),x1=Math.floor((s.x+e)/cell),z0=Math.floor((s.z-e)/cell),z1=Math.floor((s.z+e)/cell),out=[];for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++)out.push(i+','+j);return out;};
 return {
  all,
  add(kind,shape,tag=null){const c={kind,shape,tag};all.push(c);for(const k of keys(shape)){let l=grid.get(k);if(!l)grid.set(k,l=[]);l.push(c);}return c;},
  // First claim of one of `kinds` that overlaps `shape` (optionally grown by `margin`), skipping `except(claim)`.
  hit(shape,kinds=SOLID,{margin=0,except=null}={}){
   const s=margin?grow(shape,margin):shape,seen=new Set();
   for(const k of keys(s))for(const c of grid.get(k)||[]){if(seen.has(c))continue;seen.add(c);if(!kinds.includes(c.kind)||except?.(c))continue;if(overlaps(s,c.shape))return c;}
   return null;
  },
  free(shape,kinds=SOLID,opts){return !this.hit(shape,kinds,opts);}
 };
}
