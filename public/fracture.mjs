// Breaking a building element into real pieces of itself (destruction.mjs).
//
// An element is a box in the building frame (a storey-high bay of wall, a floor panel ...). It is cut by
// random planes into convex cells (a BSP: the biggest cell is split again and again), the way a concrete
// panel cracks into slabs: on a thin element the cracks run through its thickness. Every triangle that
// belongs to the element (its facade, window frames, plaster, paint, whatever is fixed to it) is clipped
// into the cell it lies in, with all its vertex attributes; the cut faces of each cell are added as broken
// core. A piece is therefore exactly the part of the building that broke off, not a stand-in rock.
//
// Triangle soups: {layout:[{name,size}], stride, data:Float32Array (stride floats per vertex), count}.
// The layout must begin with position (3) and normal (3).

const EPS=1e-5;

export function soupLayout(attrs){
 const layout=[],seen=new Set();
 for(const name of ['position','normal',...Object.keys(attrs).filter(n=>n!=='position'&&n!=='normal')]){const a=attrs[name];if(!a||seen.has(name))continue;seen.add(name);
  layout.push({name,size:a.itemSize,normalized:!!a.normalized,ctor:a.array.constructor});}
 return {layout,stride:layout.reduce((s,l)=>s+l.size,0)};
}
export function makeSoup(layout,stride,capacity=256){return {layout,stride,data:new Float32Array(capacity*stride),count:0};}
function reserve(soup,n){if((soup.count+n)*soup.stride<=soup.data.length)return;const d=new Float32Array(Math.max(soup.data.length*2,(soup.count+n)*soup.stride));d.set(soup.data);soup.data=d;}
export function pushVertex(soup,v){reserve(soup,1);soup.data.set(v,soup.count*soup.stride);soup.count++;}
function lerpV(a,b,t,stride){const o=new Float32Array(stride);for(let i=0;i<stride;i++)o[i]=a[i]+(b[i]-a[i])*t;return o;}
const dist=(v,p)=>p[0]*v[0]+p[1]*v[1]+p[2]*v[2]-p[3];

// Split a convex polygon (vertices: Float32Array, position first) by plane p ([nx,ny,nz,d]); returns [front, back].
function splitPoly(poly,p,stride){
 const front=[],back=[];
 for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],da=dist(a,p),db=dist(b,p);
  if(da>=-EPS)front.push(a);if(da<=EPS)back.push(a);
  if(da>EPS&&db<-EPS||da<-EPS&&db>EPS){const m=lerpV(a,b,da/(da-db),stride);front.push(m);back.push(m);}}
 return [front.length>=3?front:null,back.length>=3?back:null];
}
// Polygon soup -> triangle soup (fan), renormalising interpolated normals.
function emit(soup,poly){
 for(let i=1;i<poly.length-1;i++)for(const v of [poly[0],poly[i],poly[i+1]]){const w=Float32Array.from(v),l=Math.hypot(w[3],w[4],w[5])||1;w[3]/=l;w[4]/=l;w[5]/=l;pushVertex(soup,w);}
}

// A small deterministic random sequence.
function rng(seed){let s=(seed>>>0)||1;return ()=>{s^=s<<13;s>>>=0;s^=s>>17;s^=s<<5;s>>>=0;return s/4294967296;};}

// Convex polytope as faces (arrays of [x,y,z]); start from a box.
function boxFaces(c,h){
 const P=(i,j,k)=>[c[0]+i*h[0],c[1]+j*h[1],c[2]+k*h[2]];
 return [[P(-1,-1,-1),P(-1,1,-1),P(1,1,-1),P(1,-1,-1)],[P(1,-1,1),P(1,1,1),P(-1,1,1),P(-1,-1,1)],
  [P(-1,-1,1),P(-1,1,1),P(-1,1,-1),P(-1,-1,-1)],[P(1,-1,-1),P(1,1,-1),P(1,1,1),P(1,-1,1)],
  [P(-1,1,-1),P(-1,1,1),P(1,1,1),P(1,1,-1)],[P(-1,-1,1),P(-1,-1,-1),P(1,-1,-1),P(1,-1,1)]];
}
function cutFaces(faces,p){
 const front=[],back=[],pts=[];
 for(const f of faces){const fa=[],ba=[];
  for(let i=0;i<f.length;i++){const a=f[i],b=f[(i+1)%f.length],da=dist(a,p),db=dist(b,p);
   if(da>=-EPS)fa.push(a);if(da<=EPS)ba.push(a);if(Math.abs(da)<=EPS)pts.push(a);
   if(da>EPS&&db<-EPS||da<-EPS&&db>EPS){const t=da/(da-db),m=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];fa.push(m);ba.push(m);pts.push(m);}}
  if(fa.length>=3)front.push(fa);if(ba.length>=3)back.push(ba);}
 // the cut face: the crossing points in order round the plane normal
 if(pts.length>=3){
  const c=[0,0,0];for(const q of pts){c[0]+=q[0]/pts.length;c[1]+=q[1]/pts.length;c[2]+=q[2]/pts.length;}
  const n=p,u=Math.abs(n[0])<.9?[0,n[2],-n[1]]:[-n[2],0,n[0]],ul=Math.hypot(...u);u[0]/=ul;u[1]/=ul;u[2]/=ul;
  const w=[n[1]*u[2]-n[2]*u[1],n[2]*u[0]-n[0]*u[2],n[0]*u[1]-n[1]*u[0]];
  const ang=q=>{const d=[q[0]-c[0],q[1]-c[1],q[2]-c[2]];return Math.atan2(d[0]*w[0]+d[1]*w[1]+d[2]*w[2],d[0]*u[0]+d[1]*u[1]+d[2]*u[2]);};
  const ring=[];for(const q of pts.sort((a,b)=>ang(a)-ang(b)))if(!ring.length||Math.hypot(q[0]-ring.at(-1)[0],q[1]-ring.at(-1)[1],q[2]-ring.at(-1)[2])>1e-4)ring.push(q);
  if(ring.length>2&&Math.hypot(ring[0][0]-ring.at(-1)[0],ring[0][1]-ring.at(-1)[1],ring[0][2]-ring.at(-1)[2])<1e-4)ring.pop();
  if(ring.length>=3){
   // back cell (n·x<d) faces +n; front cell faces -n (winding counter-clockwise seen from outside)
   const ccwPlus=ring,ccwMinus=[...ring].reverse();
   back.push(Object.assign(ccwPlus,{cut:true}));front.push(Object.assign(ccwMinus,{cut:true}));
  }
 }
 return [front,back];
}
const verts=faces=>{const out=[];for(const f of faces)for(const q of f)if(!out.some(o=>Math.abs(o[0]-q[0])+Math.abs(o[1]-q[1])+Math.abs(o[2]-q[2])<1e-4))out.push(q);return out;};
function extent(vs){const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(const q of vs)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],q[i]);hi[i]=Math.max(hi[i],q[i]);}return {lo,hi};}

// Cells of an element: a BSP of `count` leaves. thin: index of the thin axis (cracks run through it), or -1.
export function cells(box,count,seed,thin=-1){
 const R=rng(seed*2654435761+17),root={faces:boxFaces(box.c,box.h)},leaves=[root];
 while(leaves.length<count){
  // split the biggest leaf (by its bounds, the thin axis left out so panels split evenly across)
  let best=0,bs=-1;
  for(let i=0;i<leaves.length;i++){const {lo,hi}=extent(verts(leaves[i].faces));let s=1;for(let k=0;k<3;k++)if(k!==thin)s*=hi[k]-lo[k];if(s>bs){bs=s;best=i;}}
  const leaf=leaves[best],vs=verts(leaf.faces),{lo,hi}=extent(vs),size=[hi[0]-lo[0],hi[1]-lo[1],hi[2]-lo[2]];
  // the crack crosses the leaf's longest in-plane extent, at a slant
  let long=0;for(let a=1;a<3;a++)if(a!==thin&&size[a]>size[long]||long===thin)long=a;
  const other=[0,1,2].find(a=>a!==long&&a!==thin)??(long+1)%3;
  const tilt=(R()-.5)*1.4,n=[0,0,0];n[long]=Math.cos(tilt);n[other]=Math.sin(tilt);
  if(thin<0){const t2=(R()-.5)*.8;const third=3-long-other;n[third]=Math.sin(t2);}
  if(thin>=0)n[thin]=(R()-.5)*.25;
  const nl=Math.hypot(...n);n[0]/=nl;n[1]/=nl;n[2]/=nl;
  const c=[(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,(lo[2]+hi[2])/2];c[long]+=(R()-.5)*.5*size[long];
  const p=[n[0],n[1],n[2],n[0]*c[0]+n[1]*c[1]+n[2]*c[2]];
  const [front,back]=cutFaces(leaf.faces,p);
  if(front.length<4||back.length<4)break;
  leaf.plane=p;leaf.front={faces:front};leaf.back={faces:back};delete leaf.faces;
  leaves.splice(best,1,leaf.front,leaf.back);
 }
 return {root,leaves};
}

// Clip source triangles down the BSP into the leaves. sources: Map(key -> soup). Returns, per leaf, Map(key -> soup).
function distribute(tree,sources){
 const out=new Map(tree.leaves.map(l=>[l,new Map()]));
 for(const [key,soup] of sources){
  const {stride,data}=soup;
  const target=(leaf,n)=>{const m=out.get(leaf);let s=m.get(key);if(!s){s=makeSoup(soup.layout,stride,Math.max(96,n));m.set(key,s);}return s;};
  const walk=(node,poly)=>{
   if(!node.plane){emit(target(node,poly.length*3),poly);return;}
   let allF=true,allB=true;for(const v of poly){const d=dist(v,node.plane);if(d<-EPS)allF=false;if(d>EPS)allB=false;}
   if(allF)return walk(node.front,poly);if(allB)return walk(node.back,poly);
   const [f,b]=splitPoly(poly,node.plane,stride);if(f)walk(node.front,f);if(b)walk(node.back,b);
  };
  for(let t=0;t<soup.count;t+=3){
   // fast path: whole triangle on one side of every crack down to its cell (no allocation)
   let node=tree.root,o=t*stride;
   while(node.plane){const p=node.plane;let f=true,b=true;
    for(let k=0;k<3;k++){const q=o+k*stride,d=data[q]*p[0]+data[q+1]*p[1]+data[q+2]*p[2]-p[3];if(d<-EPS)f=false;if(d>EPS)b=false;}
    if(f)node=node.front;else if(b)node=node.back;else break;}
   if(!node.plane){const s=target(node,3);reserve(s,3);s.data.set(data.subarray(o,o+3*stride),s.count*stride);s.count+=3;continue;}
   walk(node,[0,1,2].map(i=>data.subarray(o+i*stride,o+(i+1)*stride)));
  }
 }
 return out;
}

// Pieces of an element. box {c,h} (the solid, a little inside its surfaces), sources Map(key -> soup),
// count cells, seed, thin axis, coreKey (the material of broken faces; position+normal soup).
// Returns [{centroid, hull:[[x,y,z]...], volume, size:[sx,sy,sz], parts:Map(key -> soup)}].
export function fracture(box,sources,{count=6,seed=1,thin=-1,coreKey='core',core=true}={}){
 // core:false: a shell (a roof, a porch) breaks into pieces of its surface only, with no solid inside
 const tree=cells(box,Math.max(1,count),seed,thin),split=distribute(tree,sources),coreLayout=[{name:'position',size:3},{name:'normal',size:3}];
 const pieces=[];
 for(const leaf of tree.leaves){
  const parts=split.get(leaf),hull=verts(leaf.faces),{lo,hi}=extent(hull);
  const centroid=[0,0,0];for(const q of hull){centroid[0]+=q[0]/hull.length;centroid[1]+=q[1]/hull.length;centroid[2]+=q[2]/hull.length;}
  // broken faces: every face of the cell (its outer faces lie just inside the element's own surfaces)
  const coreSoup=makeSoup(coreLayout,6,leaf.faces.length*12);
  if(core)for(const f of leaf.faces){
   let nx=0,ny=0,nz=0;for(let i=0;i<f.length;i++){const a=f[i],b=f[(i+1)%f.length];nx+=(a[1]-b[1])*(a[2]+b[2]);ny+=(a[2]-b[2])*(a[0]+b[0]);nz+=(a[0]-b[0])*(a[1]+b[1]);}
   const l=Math.hypot(nx,ny,nz)||1;nx/=l;ny/=l;nz/=l;
   emit(coreSoup,f.map(q=>Float32Array.of(q[0],q[1],q[2],nx,ny,nz)));
  }
  const old=core&&parts.get(coreKey);if(!core){}else if(old){for(let i=0;i<coreSoup.count;i++)pushVertex(old,coreSoup.data.subarray(i*6,i*6+6));}else parts.set(coreKey,coreSoup);
  const size=[hi[0]-lo[0],hi[1]-lo[1],hi[2]-lo[2]];
  pieces.push({centroid,hull,size,volume:size[0]*size[1]*size[2]*.6,parts});
 }
 return pieces;
}
