// Destructible buildings (client). The server decides what a blast breaks and what then loses its support
// (structure.mjs: the same result for every player); this module shows it and moves the pieces with a
// rigid-body engine (Rapier).
//
// A damaged building stands in for its instances: its own model, split along storey and bay lines and
// assigned triangle by triangle to the structural elements, plus what the model never had (wall cores with
// their window openings, floors, ceilings, inner walls), plus what is fixed to it (murals, fire ladders and
// escape stairs, gas risers and meters, air conditioners, window boxes, carved trims, drainpipes, notices ...).
// When an element breaks, exactly those parts of the building break with it: the element is fractured into
// convex pieces (fracture.mjs) that carry its facade, paint, frames and broken core, thrown by the blast.
// Elements left without support fall whole and break up when they hit something hard. Glass shatters first.
//
// Performance: the standing building shares its geometry with every building of the same type (only its
// triangle list changes as parts go), pieces are drawn from a few merged buffers per building, every shader
// program is made at start, and the expensive work (preparing a building type, fracturing) runs in slices
// within a time budget per frame.
import * as THREE from '/vendor/three.module.js';
import {buildStructure,unpackState,newState,TYPE,hash01,structureBoxes} from './structure.mjs';
import {KIT_ROLES} from './village-visual.mjs';
import {blastCharge} from './crash-sim.mjs';
import {buildingPaint,HIDDEN_FIXTURES} from './countryside-props.mjs';
import {fracture,makeSoup,pushVertex} from './fracture.mjs';
import {fracturePieces} from './fracture-worker.mjs';

const STEP=1/60,MAX_BODIES=64,MAX_CHIPS=1600,PIECE_CAP=900,FAR=160,MAX_SHARDS=3000,BUDGET_MS=5,IDLE_MS=1.2;
const CORE={panel:0x8e8a83,brick:0x8f5a47,house:0x77706a,wood:0x5e4b38};
const LINGER=3.5,SINK=2.2;// seconds a piece lies still before it sinks away, and how long that takes
const tmpM=new THREE.Matrix4(),tmpQ=new THREE.Quaternion(),tmpV=new THREE.Vector3(),tmpV2=new THREE.Vector3(),tmpE=new THREE.Euler(),tmpBox=new THREE.Box3(),UP=new THREE.Vector3(0,1,0);

// ------------------------------------------------------------------ element lookup (building frame)
// strict: geometry that is merely near the building (footings, pipes from the street) belongs to nothing (-1).
export function locate(S,x,y,z,strict){
 const m=S.main,hx=m.w/2,hz=m.d/2,dx=x-m.x,dz=z-m.z,ox=Math.abs(dx)-hx,oz=Math.abs(dz)-hz;
 if(ox>.05||oz>.05)for(const e of S.annexes)if(Math.abs(x-e.c[0])<e.h[0]+.6&&Math.abs(z-e.c[2])<e.h[2]+.6&&y<e.c[1]+e.h[1]+1.5)return e.id;
 const reach=strict?2.3:2.6;
 if(ox<reach&&oz<reach&&y>-1&&!(strict&&y<.3&&(ox>.15||oz>.15))){
  const at=k=>S.index.get(k)??-1;
  const ci=Math.max(0,Math.min(S.nx-1,Math.floor((x-S.x0)/S.sx))),cj=Math.max(0,Math.min(S.nz-1,Math.floor((z-S.z0)/S.sz)));
  const edge=Math.max(ox,oz);
  // the side: the one it is outside of, else the closest
  let s;if(edge>0)s=ox>oz?(dx>0?1:3):(dz>0?2:0);else{const d=[z-(m.z-hz),(m.x+hx)-x,(m.z+hz)-z,x-(m.x-hx)];s=0;for(let i=1;i<4;i++)if(d[i]<d[s])s=i;}
  const wall=k=>at(`w:${s}:${s===0||s===2?ci:cj}:${k}`);
  if(y>=S.eave-.02){
   if(strict&&y>S.top+3)return -1;
   if(!S.flat){const r=at(`r:${ci}:${cj}`);if(r>=0)return r;}
   if(edge>-1&&y<S.eave+1.7)return wall(S.nf-1);
   return at(`s:${ci}:${cj}:${S.nf}`);
  }
  const k=Math.max(0,Math.min(S.nf-1,Math.floor((y-S.y0)/S.fh)));
  if(edge>-1)return wall(k);
  const yf=S.y0+k*S.fh,yc=yf+S.fh;
  if(k>=1&&y-yf<.35)return at(`s:${ci}:${cj}:${k}`);
  if(yc-y<.35)return at(`s:${ci}:${cj}:${k+1}`);
  for(const b of S.cross)if(Math.abs(x-(S.x0+b*S.sx))<.6)return at(`x:${b}:${cj}:${k}`);
  if(S.spine>0&&Math.abs(z-(S.z0+S.spine*S.sz))<.6)return at(`z:${ci}:${S.spine}:${k}`);
  return k>=1?at(`s:${ci}:${cj}:${k}`):wall(k);
 }
 if(strict)return -1;
 let best=0,bd=Infinity;
 for(const e of S.els){const ex=Math.max(Math.abs(x-e.c[0])-e.h[0],0),ey=Math.max(Math.abs(y-e.c[1])-e.h[1],0),ez=Math.max(Math.abs(z-e.c[2])-e.h[2],0),d=ex*ex+ey*ey+ez*ez;if(d<bd){bd=d;best=e.id;}}
 return best;
}

// ------------------------------------------------------------------ layers
// A layer: one material's triangles of a building (model part, interior, attached street life) in the
// building frame, split along storey and bay lines, every triangle assigned to an element (-1: none).
export function layoutOf(geometry){
 const layout=[],names=['position','normal',...Object.keys(geometry.attributes).filter(n=>n!=='position'&&n!=='normal')];
 for(const name of names){const a=geometry.attributes[name];if(a&&!a.isInterleavedBufferAttribute)layout.push({name,size:a.itemSize});}
 return {layout,stride:layout.reduce((s,l)=>s+l.size,0)};
}
function Grow(stride){let data=new Float32Array(stride*1024),n=0;
 return {push(v){if((n+1)*stride>data.length){const d=new Float32Array(data.length*2);d.set(data);data=d;}data.set(v,n*stride);return n++;},get n(){return n;},get data(){return data;},at(i){return data.subarray(i*stride,(i+1)*stride);}};}
function splitPlanes(S){
 const x=[],z=[],y=[];for(let i=1;i<S.nx;i++)x.push(S.x0+i*S.sx);for(let j=1;j<S.nz;j++)z.push(S.z0+j*S.sz);for(let k=1;k<S.nf;k++)y.push(S.y0+k*S.fh);y.push(S.eave);
 return [x,y,z];
}
// Generator: a layer from source vertices (vertexAt(i): interleaved floats) and triangles (triAt(t): 3 ids).
export function* buildLayer(S,{layout,stride},count,vertexAt,triCount,triAt,{strict=false,glassOf=null,transform=null}={}){
 const V=Grow(stride),remap=new Int32Array(count).fill(-1),planes=splitPlanes(S),m=S.main;
 const tris=[],els=[],glass=[];
 const vert=i=>{if(remap[i]<0){const v=Float32Array.from(vertexAt(i));if(transform)transform(v);remap[i]=V.push(v);}return remap[i];};
 const P=id=>V.at(id);
 const interp=(a,b,t)=>{const A=P(a),B=P(b),o=new Float32Array(stride);for(let i=0;i<stride;i++)o[i]=A[i]+(B[i]-A[i])*t;const l=Math.hypot(o[3],o[4],o[5])||1;o[3]/=l;o[4]/=l;o[5]/=l;return V.push(o);};
 for(let t=0;t<triCount;t++){
  const [i0,i1,i2]=triAt(t);let polys=[[vert(i0),vert(i1),vert(i2)]];
  const a=P(polys[0][0]),b=P(polys[0][1]),c=P(polys[0][2]);
  const lo=[Math.min(a[0],b[0],c[0]),Math.min(a[1],b[1],c[1]),Math.min(a[2],b[2],c[2])],hi=[Math.max(a[0],b[0],c[0]),Math.max(a[1],b[1],c[1]),Math.max(a[2],b[2],c[2])];
  if(hi[0]>m.x-m.w/2-2.6&&lo[0]<m.x+m.w/2+2.6&&hi[2]>m.z-m.d/2-2.6&&lo[2]<m.z+m.d/2+2.6)
   for(let axis=0;axis<3;axis++)for(const v of planes[axis]){if(!(lo[axis]<v-1e-3&&hi[axis]>v+1e-3))continue;
    const next=[];for(const poly of polys){const d=poly.map(id=>P(id)[axis]-v),f=[],bk=[];
     for(let q=0;q<poly.length;q++){const r=(q+1)%poly.length,da=d[q],db=d[r];
      if(da>=-1e-6)f.push(poly[q]);if(da<=1e-6)bk.push(poly[q]);
      if(da>1e-6&&db<-1e-6||da<-1e-6&&db>1e-6){const mid=interp(poly[q],poly[r],da/(da-db));f.push(mid);bk.push(mid);}}
     if(f.length>=3)next.push(f);if(bk.length>=3)next.push(bk);}
    polys=next;}
  const g=glassOf?glassOf(i0):0;
  for(const poly of polys)for(let q=1;q<poly.length-1;q++){const A=P(poly[0]),B=P(poly[q]),C=P(poly[q+1]);
   tris.push(poly[0],poly[q],poly[q+1]);els.push(locate(S,(A[0]+B[0]+C[0])/3,(A[1]+B[1]+C[1])/3,(A[2]+B[2]+C[2])/3,strict));glass.push(g);}
  if((t&127)===127)yield;
 }
 // triangles sorted by element, the glass of an element after its solid triangles (counting sort): ranges per element
 const n=els.length,order=new Uint32Array(n);let maxEl=0;for(const e of els)if(e>maxEl)maxEl=e;
 {const slot=t=>(els[t]+1)*2+glass[t],count=new Uint32Array((maxEl+2)*2+1);for(let t=0;t<n;t++)count[slot(t)+1]++;for(let i=1;i<count.length;i++)count[i]+=count[i-1];for(let t=0;t<n;t++)order[count[slot(t)]++]=t;}
 yield;
 const ranges=new Map();// el -> [first, first glass, end] in order
 for(let i=0;i<n;i++){const t=order[i],e=els[t];let r=ranges.get(e);if(!r){r=[i,i,i];ranges.set(e,r);}if(!glass[t])r[1]=i+1;r[2]=i+1;}
 const attrs={};let off=0;const data=V.data,nv=V.n;
 for(const l of layout){const arr=new Float32Array(nv*l.size);for(let v=0;v<nv;v++)for(let k=0;k<l.size;k++)arr[v*l.size+k]=data[v*stride+off+k];attrs[l.name]=new THREE.BufferAttribute(arr,l.size);off+=l.size;yield;}
 const g=new THREE.BufferGeometry();g.setAttribute('position',attrs.position);g.computeBoundingSphere();
 return withSorted({layout,stride,attrs,sphere:g.boundingSphere,tris:Uint32Array.from(tris),els:Int32Array.from(els),glass:Uint8Array.from(glass),order,ranges});
}
// The triangles in element order, so a standing triangle list is a few block copies.
function withSorted(L){const n=L.order.length,o=new Uint32Array(n*3);for(let i=0;i<n;i++){const t=L.order[i]*3;o[i*3]=L.tris[t];o[i*3+1]=L.tris[t+1];o[i*3+2]=L.tris[t+2];}L.sorted=o;return L;}
// An element's triangles of a layer as a soup (for fracture): 'solid', 'glass' or 'all'.
function layerSoup(L,el,which='solid'){
 const r=L.ranges.get(el);if(!r)return null;const [a,b]=which==='solid'?[r[0],r[1]]:which==='glass'?[r[1],r[2]]:[r[0],r[2]];if(b<=a)return null;
 const s=makeSoup(L.layout,L.stride,(b-a)*3),v=new Float32Array(L.stride);
 for(let i=a;i<b;i++){const t=L.order[i];for(let c=0;c<3;c++){const id=L.tris[t*3+c];let o=0;for(const l of L.layout){const A=L.attrs[l.name].array;for(let k=0;k<l.size;k++)v[o+k]=A[id*l.size+k];o+=l.size;}pushVertex(s,v);}}
 return s;
}

// ------------------------------------------------------------------ interior (what the model never had)
export function* buildInterior(S,holesOf){
 const t=S.matT,out={core:[],plaster:[],floor:[],ceiling:[]};
 const quad=(key,el,pts,hint)=>{// four corners, facing along hint
  const [a,b,c]=pts,u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],v=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];let n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  const l=Math.hypot(...n);if(l<1e-9)return;n=n.map(x=>x/l);if(n[0]*hint[0]+n[1]*hint[1]+n[2]*hint[2]<0){pts=[pts[0],pts[3],pts[2],pts[1]];n=n.map(x=>-x);}
  out[key].push([el,pts,n]);};
 for(const e of S.els){
  if(e.type===TYPE.wall){
   const horiz=e.s===0||e.s===2,n=e.n,len=horiz?e.h[0]:e.h[2],cu=horiz?e.c[0]:e.c[2],segs=horiz?S.nx:S.nz;
   // at the building's corners the wall core stops short of the other wall (no faces in its facade plane)
   const u0=cu-len+(e.i===0?t:0),u1=cu+len-(e.i===segs-1?t:0),y0=e.c[1]-e.h[1],y1=e.c[1]+e.h[1];
   const outer=horiz?S.main.z+n[1]*S.main.d/2:S.main.x+n[0]*S.main.w/2;
   const P=(u,y,depth)=>horiz?[u,y,outer-n[1]*depth]:[outer-n[0]*depth,y,u];
   const inward=horiz?[0,0,-n[1]]:[-n[0],0,0],along=horiz?[1,0,0]:[0,0,1];
   const dOut=.03,dIn=t;
   const hs=(holesOf(e.id)||[]).map(h=>[Math.max(u0,h[0]),Math.min(u1,h[1]),Math.max(y0,h[2]),Math.min(y1,h[3])]).filter(h=>h[1]-h[0]>.2&&h[3]-h[2]>.2);
   const us=[...new Set([u0,u1,...hs.flatMap(h=>[h[0],h[1]])])].sort((a,b)=>a-b),ys=[...new Set([y0,y1,...hs.flatMap(h=>[h[2],h[3]])])].sort((a,b)=>a-b);
   for(let i=0;i<us.length-1;i++)for(let j=0;j<ys.length-1;j++){const mu=(us[i]+us[i+1])/2,my=(ys[j]+ys[j+1])/2;if(hs.some(h=>h[0]<mu&&mu<h[1]&&h[2]<my&&my<h[3]))continue;
    quad('plaster',e.id,[P(us[i],ys[j],dIn),P(us[i+1],ys[j],dIn),P(us[i+1],ys[j+1],dIn),P(us[i],ys[j+1],dIn)],inward);}
   // window reveals: the core seen in each opening, facing into it
   for(const [a,b,c,d] of hs){
    quad('core',e.id,[P(a,c,dOut),P(a,c,dIn),P(a,d,dIn),P(a,d,dOut)],along);
    quad('core',e.id,[P(b,c,dOut),P(b,c,dIn),P(b,d,dIn),P(b,d,dOut)],along.map(x=>-x));
    quad('core',e.id,[P(a,c,dOut),P(b,c,dOut),P(b,c,dIn),P(a,c,dIn)],[0,1,0]);
    quad('core',e.id,[P(a,d,dOut),P(b,d,dOut),P(b,d,dIn),P(a,d,dIn)],[0,-1,0]);}
   // broken edges (seen only where a neighbour has gone)
   if(e.i>0)quad('core',e.id,[P(u0,y0,dOut),P(u0,y0,dIn),P(u0,y1,dIn),P(u0,y1,dOut)],along.map(x=>-x));
   if(e.i<segs-1)quad('core',e.id,[P(u1,y0,dOut),P(u1,y0,dIn),P(u1,y1,dIn),P(u1,y1,dOut)],along);
   quad('core',e.id,[P(u0,y1,dOut),P(u1,y1,dOut),P(u1,y1,dIn),P(u0,y1,dIn)],[0,1,0]);
   if(e.k>0)quad('core',e.id,[P(u0,y0,dOut),P(u1,y0,dOut),P(u1,y0,dIn),P(u0,y0,dIn)],[0,-1,0]);
  }else if(e.type===TYPE.slab){
   const m=S.main,ins=.05,x0=Math.max(e.c[0]-e.h[0],m.x-m.w/2+ins),x1=Math.min(e.c[0]+e.h[0],m.x+m.w/2-ins),z0=Math.max(e.c[2]-e.h[2],m.z-m.d/2+ins),z1=Math.min(e.c[2]+e.h[2],m.z+m.d/2-ins);
   const ya=e.c[1]-e.h[1],yb=e.c[1]+e.h[1];
   if(e.k<S.nf||!S.flat)quad('floor',e.id,[[x0,yb,z0],[x1,yb,z0],[x1,yb,z1],[x0,yb,z1]],[0,1,0]);else quad('core',e.id,[[x0,yb-.02,z0],[x1,yb-.02,z0],[x1,yb-.02,z1],[x0,yb-.02,z1]],[0,1,0]);
   quad('ceiling',e.id,[[x0,ya,z0],[x1,ya,z0],[x1,ya,z1],[x0,ya,z1]],[0,-1,0]);
   quad('core',e.id,[[x0,ya,z0],[x1,ya,z0],[x1,yb,z0],[x0,yb,z0]],[0,0,-1]);quad('core',e.id,[[x0,ya,z1],[x1,ya,z1],[x1,yb,z1],[x0,yb,z1]],[0,0,1]);
   quad('core',e.id,[[x0,ya,z0],[x0,ya,z1],[x0,yb,z1],[x0,yb,z0]],[-1,0,0]);quad('core',e.id,[[x1,ya,z0],[x1,ya,z1],[x1,yb,z1],[x1,yb,z0]],[1,0,0]);
  }else if(e.type===TYPE.iwall){
   const m=S.main,c=e.c,h=e.h,lo=[c[0]-h[0],c[1]-h[1],c[2]-h[2]],hi=[c[0]+h[0],c[1]+h[1],c[2]+h[2]];
   // ends stop inside the outer walls
   lo[0]=Math.max(lo[0],m.x-m.w/2+t);hi[0]=Math.min(hi[0],m.x+m.w/2-t);lo[2]=Math.max(lo[2],m.z-m.d/2+t);hi[2]=Math.min(hi[2],m.z+m.d/2-t);
   const [x0,y0,z0]=lo,[x1,y1,z1]=hi;
   quad('plaster',e.id,[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0]],[0,0,-1]);quad('plaster',e.id,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);
   quad('plaster',e.id,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);quad('plaster',e.id,[[x1,y0,z0],[x1,y0,z1],[x1,y1,z1],[x1,y1,z0]],[1,0,0]);
   quad('core',e.id,[[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]],[0,1,0]);
  }
  if((e.id&15)===15)yield;
 }
 const layers={};
 for(const [key,list] of Object.entries(out)){if(!list.length)continue;
  list.sort((a,b)=>a[0]-b[0]);
  const pos=new Float32Array(list.length*18),nrm=new Float32Array(list.length*18),n=list.length*2,els=new Int32Array(n);
  list.forEach(([el,p,nn],q)=>{[p[0],p[1],p[2],p[0],p[2],p[3]].forEach((v,k)=>{pos.set(v,q*18+k*3);nrm.set(nn,q*18+k*3);});els[q*2]=els[q*2+1]=el;});
  const attrs={position:new THREE.BufferAttribute(pos,3),normal:new THREE.BufferAttribute(nrm,3)};
  const g=new THREE.BufferGeometry();g.setAttribute('position',attrs.position);g.computeBoundingSphere();
  const order=new Uint32Array(n),tris=new Uint32Array(n*3),ranges=new Map();
  for(let i=0;i<n;i++){order[i]=i;tris[i*3]=i*3;tris[i*3+1]=i*3+1;tris[i*3+2]=i*3+2;const r=ranges.get(els[i]);if(!r)ranges.set(els[i],[i,i+1,i+1]);else{r[1]=i+1;r[2]=i+1;}}
  layers[key]=withSorted({layout:[{name:'position',size:3},{name:'normal',size:3}],stride:6,attrs,sphere:g.boundingSphere,tris,els,glass:new Uint8Array(n),order,ranges});
 }
 return layers;
}

// ------------------------------------------------------------------ module
export function makeDestruction(scene,{buildings,setHidden,groundAt,register=()=>{},crashFx=null}){
 let R=null,phys=null,events=null;
 import('/vendor/rapier.mjs').then(async m=>{const r=m.default&&m.default.init?m.default:m;await r.init();R=r;phys=new R.World({x:0,y:-9.81,z:0});phys.timestep=STEP;events=new R.EventQueue(true);
  {const b=phys.createRigidBody(R.RigidBodyDesc.dynamic());phys.createCollider(R.ColliderDesc.convexHull(new Float32Array([0,0,0,1,0,0,0,1,0,0,0,1])),b);phys.createCollider(R.ColliderDesc.cuboid(5,.1,5).setTranslation(0,-1,0));
   for(let i=0;i<3;i++)phys.step(events,hooks);events.clear();phys.removeRigidBody(b);}// first steps compile (off the explosion's frames)
  for(const D of built.values())if(D.structural)D.dirty=true;})
  .catch(e=>console.warn('Physics unavailable (pieces fall without colliding):',e.message));
 const mats={plaster:new THREE.MeshStandardMaterial({color:0xd6cfc0,roughness:.95}),floor:new THREE.MeshStandardMaterial({color:0x76604d,roughness:.82}),
  ceiling:new THREE.MeshStandardMaterial({color:0xdedad0,roughness:.97}),core:{}};
 for(const [k,c] of Object.entries(CORE))mats.core[k]=new THREE.MeshStandardMaterial({color:c,roughness:.97});
 // Every program a destroyed building needs is made at start: the interior materials and the glass shards
 // are drawn once, degenerate, and registered with the lighting then.
 const warm=new THREE.BufferGeometry();warm.setAttribute('position',new THREE.Float32BufferAttribute([0,-1e4,0,0,-1e4,0,0,-1e4,0],3));warm.setAttribute('normal',new THREE.Float32BufferAttribute([0,1,0,0,1,0,0,1,0],3));
 for(const m of [mats.plaster,mats.floor,mats.ceiling,...Object.values(mats.core)]){const w=new THREE.Mesh(warm,m);w.frustumCulled=false;w.castShadow=true;w.name='destruction-warm';scene.add(w);}
 const shardMat=new THREE.MeshStandardMaterial({color:0xc9d9dc,roughness:.06,metalness:.25,transparent:true,opacity:.62,side:THREE.DoubleSide,depthWrite:false});
 const shardGeo=new THREE.BufferGeometry();shardGeo.setAttribute('position',new THREE.Float32BufferAttribute([0,.5,0,-.4,-.45,0,.45,-.3,0],3));shardGeo.computeVertexNormals();
 const shards=new THREE.InstancedMesh(shardGeo,shardMat,MAX_SHARDS);shards.count=1;shards.setMatrixAt(0,new THREE.Matrix4().makeScale(0,0,0));shards.frustumCulled=false;shards.name='destruction-glass';
 shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(shards);
 // Rubble chips: small stand-ins that go with real pieces (and stand in for them far away or when there are
 // already very many pieces).
 const chipGeo=new THREE.IcosahedronGeometry(.5,1);if(chipGeo.index)chipGeo.copy(chipGeo.toNonIndexed());
 {const q=chipGeo.attributes.position;for(let i=0;i<q.count;i++){const x=q.getX(i),y=q.getY(i),z=q.getZ(i),k=.62+.55*hash01(Math.round(x*97+13),Math.round(y*89+z*71));q.setXYZ(i,x*k*1.15,y*k*.7,z*k);}chipGeo.computeVertexNormals();}
 const chips=new THREE.InstancedMesh(chipGeo,new THREE.MeshStandardMaterial({color:0xffffff,roughness:.96}),MAX_CHIPS);
 chips.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHIPS*3),3);chips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
 chips.count=1;chips.setMatrixAt(0,new THREE.Matrix4().makeScale(0,0,0));chips.frustumCulled=false;chips.castShadow=true;chips.receiveShadow=true;chips.name='destruction-chips';scene.add(chips);
 const chipList=[];
 register();

 const stats={},resting=new Set(),live=new Set(),assets=new Map(),built=new Map(),states=new Map(),pieces=[],shardList=[],queue=[],tasks=[],work=[],pools=[],boxCache=new WeakMap();
 let bodies=0;

 // ---------------------------------------------------------------- time-sliced work
 function task(gen,front=false){const t={gen,then:[]};if(front)tasks.unshift(t);else tasks.push(t);return t;}
 function runTasks(until){
  while(tasks.length&&performance.now()<until){const t=tasks[0];let r;try{r=t.gen.next();}catch(e){console.warn('Destruction:',e.message);r={done:true,value:null};}
   if(r.done){tasks.shift();t.done=true;t.value=r.value;for(const f of t.then)f(r.value);}}
 }

 // ---------------------------------------------------------------- building types
 function signature(reg,key){const a=reg.asset,rects=reg.home.rects?.length?reg.home.rects:[[0,0,a.size.x,a.size.z]],eave=a.anchors?.front?.eave??a.size.y*.7;
  return {key:key+'|'+JSON.stringify(rects)+'|'+eave+'|'+a.size.y,rects,eave,top:a.size.y};}
 function* prepareAsset(reg,key,sig){
  const a=reg.asset,S=buildStructure({asset:key.startsWith('sk-')?key.slice(3):key,rects:sig.rects,eave:sig.eave,top:sig.top});
  if(!S)return null;
  S.annexes=S.els.filter(e=>e.type===TYPE.annex);S.matT=({panel:.3,brick:.38,house:.32,wood:.15})[S.material]||.3;
  const glassRole=KIT_ROLES.indexOf('glass'),parts=[];
  for(const part of a.parts){
   const g=part.geometry,L=layoutOf(g),pos=g.attributes.position,roleA=g.attributes.kitRole,isGlass=!!part.material.userData.interior;
   const v=new Float32Array(L.stride),idx=g.index;
   const vertexAt=i=>{let o=0;for(const l of L.layout){const A=g.attributes[l.name];for(let k=0;k<l.size;k++)v[o+k]=A.getComponent(i,k);o+=l.size;}return v;};
   const triAt=t=>idx?[idx.getX(t*3),idx.getX(t*3+1),idx.getX(t*3+2)]:[t*3,t*3+1,t*3+2];
   const layer=yield* buildLayer(S,L,pos.count,vertexAt,(idx?idx.count:pos.count)/3,triAt,{glassOf:i=>isGlass||roleA&&Math.round(roleA.getX(i))===glassRole?1:0});
   parts.push({...layer,material:part.material,matrix:part.matrix});
  }
  // window openings through the wall cores: the panes of each wall element, near its plane
  const holes=new Map();
  for(const L of parts)for(const [el,r] of L.ranges){const e=S.els[el];if(!e||e.type!==TYPE.wall||r[2]<=r[1])continue;
   const horiz=e.s===0||e.s===2,outer=horiz?S.main.z+e.n[1]*S.main.d/2:S.main.x+e.n[0]*S.main.w/2,P=L.attrs.position.array,list=holes.get(el)||[];
   for(let i=r[1];i<r[2];i++){if((i&1023)===1023)yield;const t=L.order[i];let u0=Infinity,u1=-Infinity,y0=Infinity,y1=-Infinity,off=0;
    for(let c=0;c<3;c++){const id=L.tris[t*3+c],x=P[id*3],y=P[id*3+1],z=P[id*3+2];u0=Math.min(u0,horiz?x:z);u1=Math.max(u1,horiz?x:z);y0=Math.min(y0,y);y1=Math.max(y1,y);off=Math.max(off,Math.abs((horiz?z:x)-outer));}
    if(off>.45)continue;
    const hit=list.find(b=>u0<=b[1]+.05&&u1>=b[0]-.05&&y0<=b[3]+.05&&y1>=b[2]-.05);
    if(hit){hit[0]=Math.min(hit[0],u0);hit[1]=Math.max(hit[1],u1);hit[2]=Math.min(hit[2],y0);hit[3]=Math.max(hit[3],y1);}else list.push([u0,u1,y0,y1]);}
   holes.set(el,list);}
  const interior=yield* buildInterior(S,el=>holes.get(el));
  return {S,parts,interior};
 }
 // The prepared type of a building; ready(data) runs when it is (data null: not destructible).
 function assetFor(reg,key,ready,front=false){
  const sig=signature(reg,key);let a=assets.get(sig.key);
  if(!a){a={job:task(prepareAsset(reg,key,sig),front)};assets.set(sig.key,a);a.job.then.push(v=>{a.data=v;});}
  else if(front&&!a.job.done){const i=tasks.indexOf(a.job);if(i>0){tasks.splice(i,1);tasks.unshift(a.job);}}
  if(a.job.done){ready(a.data);return;}
  a.job.then.push(v=>ready(v));
 }
 const keyOf=reg=>/^kit-|^sk-sa-/.test(reg.key||'')?reg.key:null;

 // ---------------------------------------------------------------- a damaged building
 function rootMatrix(reg){return new THREE.Matrix4().compose(new THREE.Vector3(reg.x,reg.y,reg.z),new THREE.Quaternion().setFromAxisAngle(UP,reg.angle),new THREE.Vector3(reg.scale,reg.scale,reg.scale));}
 function standingMesh(L,material,D,{instanced,color=null}){
  const g=new THREE.BufferGeometry();for(const [k,a] of Object.entries(L.attrs))g.setAttribute(k,a);
  const index=new THREE.BufferAttribute(new Uint32Array(L.tris.length),1);index.setUsage(THREE.DynamicDrawUsage);g.setIndex(index);g.boundingSphere=L.sphere.clone();g.setDrawRange(0,0);
  let mesh;
  if(instanced){mesh=new THREE.InstancedMesh(g,material,1);mesh.setMatrixAt(0,new THREE.Matrix4().multiplyMatrices(D.root,L.matrix||new THREE.Matrix4()));if(color)mesh.setColorAt(0,color);mesh.computeBoundingSphere();}
  else{mesh=new THREE.Mesh(g,material);mesh.matrixAutoUpdate=false;mesh.matrix.copy(D.root);mesh.matrixWorld.copy(D.root);}
  mesh.castShadow=true;mesh.receiveShadow=true;mesh.name='destructible-'+D.bid;scene.add(mesh);
  return {mesh,L};
 }
 function fixtureBox(asset){let b=boxCache.get(asset);if(!b){b=new THREE.Box3();for(const p of asset.parts){p.geometry.computeBoundingBox();b.union(tmpBox.copy(p.geometry.boundingBox).applyMatrix4(p.matrix));}boxCache.set(asset,b);}return b;}
 function fixtureMatrix(f,asset){const s=asset.scale*f.scale;return new THREE.Matrix4().compose(new THREE.Vector3(f.x,f.y,f.z),new THREE.Quaternion().setFromAxisAngle(UP,f.angle+(asset.yaw||0)),asset.id==='rainpipe'?new THREE.Vector3(1,f.scale,1):new THREE.Vector3(s,s,s));}
 function setup(bid,key,data,reg){
  const S=data.S;if(!states.has(bid))states.set(bid,newState(S));const st=states.get(bid);
  const D={bid,key,reg,S,st,data,breaking:new Set(),root:rootMatrix(reg),stand:[],attached:[],fixtures:[],fixed:null,ground:null,colliders:new Map(),structural:st.alive.some(a=>!a),dirty:true,busy:0,pools:new Map()};
  D.inv=D.root.clone().invert();D.rot=new THREE.Quaternion().setFromAxisAngle(UP,reg.angle);
  for(const L of data.parts)D.stand.push(standingMesh(L,L.material,D,{instanced:true,color:buildingPaint(reg,L.material,new THREE.Color())}));
  for(const [k,L] of Object.entries(data.interior)){const m=standingMesh(L,k==='core'?mats.core[S.material]:mats[k],D,{instanced:false});m.interior=true;D.stand.push(m);}
  // fixtures: each hangs on the elements its bounds touch
  for(const f of reg.fixtures||[]){const fa=reg.fixtureAsset?.(f.id);if(!fa)continue;
   const lb=tmpBox.copy(fixtureBox(fa.asset)).applyMatrix4(fixtureMatrix(f,fa.asset)).applyMatrix4(D.inv),c=lb.getCenter(new THREE.Vector3()),h=lb.getSize(new THREE.Vector3()).multiplyScalar(.5),on=[];
   for(const e of S.els)if(e.type!==TYPE.slab&&e.type!==TYPE.iwall&&Math.abs(e.c[0]-c.x)<e.h[0]+h.x+.25&&Math.abs(e.c[1]-c.y)<e.h[1]+h.y+.1&&Math.abs(e.c[2]-c.z)<e.h[2]+h.z+.25)on.push(e.id);
   if(on.length)D.fixtures.push({f,fa,on,gone:HIDDEN_FIXTURES.has(bid+'#'+f.i)});}
  D.standing=true;setHidden(bid,true);built.set(bid,D);
  if(D.structural)attachLife(D);
  return D;
 }
 // Street life fixed to it (murals, ladders, gas risers ...), taken out of the merged tile meshes into its own
 // (building frame) layers: only once something of it has broken (until then it needs nothing of the kind).
 function attachLife(D){
  if(D.lifeAttached)return;D.lifeAttached=true;const S=D.S,reg=D.reg;D.lifeBackup=[];
  // street life fixed to it, taken out of the merged tile meshes into its own (building frame) layers
  const byMesh=new Map();for(const r of reg.attached||[]){if(!byMesh.has(r.mesh))byMesh.set(r.mesh,[]);byMesh.get(r.mesh).push(r);}
  for(const [mesh,ranges] of byMesh){
   const g=mesh.geometry,L=layoutOf(g),v=new Float32Array(L.stride),list=[];for(const r of ranges)for(let i=r.start;i<r.start+r.count;i++)list.push(i);
   const nq=D.rot.clone().invert(),p=new THREE.Vector3(),n=new THREE.Vector3();
   const gen=buildLayer(S,L,list.length,i=>{let o=0;for(const l of L.layout){const A=g.attributes[l.name];for(let k=0;k<l.size;k++)v[o+k]=A.getComponent(list[i],k);o+=l.size;}return v;},
    list.length/3,t=>[t*3,t*3+1,t*3+2],{strict:true,transform:w=>{p.set(w[0],w[1],w[2]).applyMatrix4(D.inv);n.set(w[3],w[4],w[5]).applyQuaternion(nq);w[0]=p.x;w[1]=p.y;w[2]=p.z;w[3]=n.x;w[4]=n.y;w[5]=n.z;}});
   let r=gen.next();while(!r.done)r=gen.next();
   D.attached.push(standingMesh(r.value,mesh.material,D,{instanced:false}));
   const P=g.attributes.position;for(const q of ranges){D.lifeBackup.push({P,start:q.start,data:P.array.slice(q.start*3,(q.start+q.count)*3)});for(let i=q.start;i<q.start+q.count;i++)P.setXYZ(i,0,-1e4,0);P.addUpdateRange(q.start*3,q.count*3);}P.needsUpdate=true;
  }
 }
 // A building with something broken stays in its own meshes at any distance; with only its glass broken it is
 // drawn as one of the plain instances again when far.
 function makeStructural(D){D.structural=true;attachLife(D);if(!D.standing)setStanding(D,true);}
 function setStanding(D,on){
  if(D.standing===on)return;D.standing=on;
  for(const s of [...D.stand,...D.attached]){if(on)scene.add(s.mesh);else scene.remove(s.mesh);}
  setHidden(D.bid,on);if(on)D.dirty=true;
 }

 function dispose(D,restore=false){for(const s of [...D.stand,...D.attached])scene.remove(s.mesh);
  if(restore){for(const b of D.lifeBackup||[]){b.P.array.set(b.data,b.start*3);b.P.addUpdateRange(b.start*3,b.data.length);b.P.needsUpdate=true;}setHidden(D.bid,false);}
  for(const c of D.colliders.values())boxOf.delete(c.col.handle);
  if(phys){if(D.fixed)phys.removeRigidBody(D.fixed);if(D.ground)phys.removeCollider(D.ground,false);}
  D.colliders.clear();D.fixed=D.ground=null;built.delete(D.bid);}
 // The triangle lists of what still stands.
 function refresh(D){
  const {st}=D;
  for(const s of [...D.stand,...D.attached]){const L=s.L,idx=s.mesh.geometry.index,A=idx.array;let n=0;
   for(const [el,r] of L.ranges){if(el>=0&&!st.alive[el])continue;const end=el>=0&&!st.glass[el]?r[1]:r[2];if(end>r[0]){A.set(L.sorted.subarray(r[0]*3,end*3),n);n+=(end-r[0])*3;}}
   s.mesh.geometry.setDrawRange(0,n);idx.clearUpdateRanges();idx.addUpdateRange(0,Math.max(1,n));idx.needsUpdate=true;}
  const tc=performance.now();if(phys&&D.structural)syncColliders(D);stats.colliders=(stats.colliders||0)+performance.now()-tc;
  // the explosions round it take its new shape (their smoke and fire are never held by walls that are gone)
  if(crashFx?.building&&D.envVersion!==(D.version||0)&&D.st.alive.some(a=>!a)){D.envVersion=D.version||0;
   const c=Math.cos(D.reg.angle),s=Math.sin(D.reg.angle),sc=D.reg.scale;
   crashFx.building(D.bid,structureBoxes(D.S,D.st.alive).map(([lx,y0,lz,hx,h,hz])=>[D.reg.x+(c*lx+s*lz)*sc,D.reg.y+y0*sc,D.reg.z+(-s*lx+c*lz)*sc,hx*sc,h*sc,hz*sc,D.reg.angle]));}
 }
 function syncColliders(D){
  const S=D.S,sc=D.reg.scale;
  if(!D.fixed){
   D.fixed=phys.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(D.reg.x,D.reg.y,D.reg.z).setRotation(D.rot));
   // the ground round it, and the plinth its ground floor stands on
   const m=S.main,r=(Math.max(m.w,m.d)/2+30)*sc,n=16,verts=[],idx=[],c=Math.cos(D.reg.angle),s=Math.sin(D.reg.angle);
   for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){const lx=m.x*sc-r+2*r*i/n,lz=m.z*sc-r+2*r*j/n,wx=D.reg.x+c*lx+s*lz,wz=D.reg.z-s*lx+c*lz;verts.push(wx,groundAt(wx,wz),wz);}
   for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,cc=a+n+1,d=cc+1;idx.push(a,cc,b,b,cc,d);}
   D.ground=phys.createCollider(R.ColliderDesc.trimesh(new Float32Array(verts),new Uint32Array(idx)).setFriction(.9));
   D.plinth=phys.createCollider(R.ColliderDesc.cuboid(m.w/2*sc,(S.y0+1)/2*sc,m.d/2*sc).setTranslation(m.x*sc,(S.y0-1)/2*sc,m.z*sc).setFriction(.9),D.fixed);
  }
  // what stands, as few boxes as possible (rebuilt when something goes)
  if(D.colliderVersion===D.version)return;D.colliderVersion=D.version;
  for(const c of D.colliders.values()){boxOf.delete(c.col.handle);phys.removeCollider(c.col,false);}D.colliders.clear();
  const solid=Uint8Array.from(D.st.alive,(a,i)=>S.els[i].type===TYPE.roof?0:a);
  structureBoxes(S,solid).forEach(([cx,y0,cz,hx,h,hz],i)=>{const hy=h/2;
   const box=[cx,y0+hy,cz,hx,hy,hz],col=phys.createCollider(R.ColliderDesc.cuboid(hx*sc,hy*sc,hz*sc).setTranslation(cx*sc,(y0+hy)*sc,cz*sc).setFriction(.8),D.fixed);
   D.colliders.set(i,{col,box});boxOf.set(col.handle,{D,box});});
  // the plinth is the building's too
  boxOf.set(D.plinth.handle,{D,box:[S.main.x,(S.y0-1)/2,S.main.z,S.main.w/2,(S.y0+1)/2,S.main.d/2]});
 }
 // ---------------------------------------------------------------- piece buffers
 // One merged, growing triangle buffer per building and material; every piece owns a range in it.
 function pool(D,src,layout){
  const key=src.pool+'|'+layout.map(l=>l.name+l.size).join(',');let p=D.pools.get(key);if(p)return p;
  const g=new THREE.BufferGeometry(),cap=2048;
  p={layout,cap,used:0,live:0,free:[],g,lo:Infinity,hi:-1,arrays:{}};
  for(const l of layout){p.arrays[l.name]=new Float32Array(cap*l.size);const a=new THREE.BufferAttribute(p.arrays[l.name],l.size);a.setUsage(THREE.DynamicDrawUsage);g.setAttribute(l.name,a);}
  g.setDrawRange(0,0);
  let mesh;if(src.kind==='plain')mesh=new THREE.Mesh(g,src.material);else{mesh=new THREE.InstancedMesh(g,src.material,1);mesh.setMatrixAt(0,new THREE.Matrix4());if(src.color)mesh.setColorAt(0,src.color);}
  mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;mesh.name='destruction-pieces';scene.add(mesh);p.mesh=mesh;
  D.pools.set(key,p);pools.push(p);return p;
 }
 function alloc(p,n){
  p.live++;
  const i=p.free.findIndex(f=>f[1]>=n);if(i>=0){const f=p.free[i],off=f[0];if(f[1]===n)p.free.splice(i,1);else{f[0]+=n;f[1]-=n;}return off;}
  if(p.used+n>p.cap){let cap=p.cap;while(p.used+n>cap)cap*=2;
   for(const l of p.layout){const a=new Float32Array(cap*l.size);a.set(p.arrays[l.name]);p.arrays[l.name]=a;const b=new THREE.BufferAttribute(a,l.size);b.setUsage(THREE.DynamicDrawUsage);p.g.setAttribute(l.name,b);}
   p.cap=cap;p.lo=0;p.hi=p.used;}
  const off=p.used;p.used+=n;p.g.setDrawRange(0,p.used);return off;
 }
 function release(p,off,n){const P=p.arrays.position;for(let i=off;i<off+n;i++){P[i*3]=0;P[i*3+1]=-1e4;P[i*3+2]=0;}mark(p,off,n);p.free.push([off,n]);
  if(--p.live<=0){p.live=0;p.used=0;p.free.length=0;p.g.setDrawRange(0,0);}}
 function mark(p,off,n){if(off<p.lo)p.lo=off;if(off+n>p.hi)p.hi=off+n;}
 function flush(){for(const p of pools){if(p.hi<0)continue;
  for(const l of p.layout){const a=p.g.attributes[l.name];a.clearUpdateRanges();a.addUpdateRange(p.lo*l.size,(p.hi-p.lo)*l.size);a.needsUpdate=true;}p.lo=Infinity;p.hi=-1;}}
 // What a piece's soup key draws with: model part, interior, attached street life, fixture part.
 function sourceOf(D,key){
  const [kind,a,b]=key.split(':');
  if(kind==='m'){const L=D.data.parts[+a];return {material:L.material,kind:'instanced',color:buildingPaint(D.reg,L.material,new THREE.Color()),pool:key};}
  if(kind==='i')return {material:a==='core'?mats.core[D.S.material]:mats[a],kind:'plain',pool:key};
  if(kind==='a'){const A=D.attached[+a];return A&&{material:A.mesh.material,kind:'plain',pool:'a:'+A.mesh.material.uuid};}
  if(kind==='f'){const part=D.fixtures[+a]?.fa.asset.parts[+b];return part&&{material:part.material,kind:'instanced',pool:'f:'+part.material.uuid};}
  return null;
 }

 // ---------------------------------------------------------------- pieces
 // A piece: what broke off, rigid. Its vertices are kept relative to its centre (world axes as it was made)
 // and moved each frame while it moves.
 function makePiece(D,parts,{origin,quat=null,vel=[0,0,0],spin=[0,0,0],hull=null,size,thin=null,mass=1,kind='frag',e=null,evId=null}){
  const chunks=[];
  for(const [key,layout,st,data,n] of parts){if(!n)continue;const src=sourceOf(D,key);if(!src)continue;
   const p=pool(D,src,layout),off=alloc(p,n);
   let o=6;for(let li=2;li<layout.length;li++){const l=layout[li],A=p.arrays[l.name];for(let i=0;i<n;i++)for(let k=0;k<l.size;k++)A[(off+i)*l.size+k]=data[i*st+o+k];o+=l.size;}
   chunks.push({key,p,off,n,data,st});}
  if(!chunks.length)return null;
  const piece={D,chunks,pos:Float64Array.from(origin),quat:quat?quat.clone():new THREE.Quaternion(),vel,spin,hull,size,thin,mass,kind,e,evId,body:null,rest:false,age:0,slow:0,speed:0};
  write(piece);pieces.push(piece);live.add(piece);return piece;
 }
 const rotM=new THREE.Matrix3();
 function write(piece){
  rotM.setFromMatrix4(tmpM.makeRotationFromQuaternion(piece.quat));const r=rotM.elements,px=piece.pos[0],py=piece.pos[1],pz=piece.pos[2];
  const r0=r[0],r1=r[1],r2=r[2],r3=r[3],r4=r[4],r5=r[5],r6=r[6],r7=r[7],r8=r[8];
  for(const c of piece.chunks){const P=c.p.arrays.position,N=c.p.arrays.normal,D=c.data,st=c.st,n=c.n;let o=c.off*3;
   for(let i=0,v=0;i<n;i++,v+=st,o+=3){const x=D[v],y=D[v+1],z=D[v+2],a=D[v+3],b=D[v+4],d=D[v+5];
    P[o]=r0*x+r3*y+r6*z+px;P[o+1]=r1*x+r4*y+r7*z+py;P[o+2]=r2*x+r5*y+r8*z+pz;N[o]=r0*a+r3*b+r6*d;N[o+1]=r1*a+r4*b+r7*d;N[o+2]=r2*a+r5*b+r8*d;}
   mark(c.p,c.off,c.n);}
 }
 const passMap=new Map();
 // A whole element that lost its support passes, for a moment, through the boxes of its own building that
 // touch where it stood (what it rested on or was pinned by did not hold it: the server found so).
 const boxOf=new Map();
 const hooks={filterContactPair(c1,c2){const p=passMap.get(c1)??passMap.get(c2);if(!p||p.age>=1.2)return R.SolverFlags.COMPUTE_IMPULSE;
  const o=boxOf.get(passMap.has(c1)?c2:c1);if(!o||o.D!==p.D)return R.SolverFlags.COMPUTE_IMPULSE;const b=o.box,e=p.e;
  return Math.abs(b[0]-e.c[0])<b[3]+e.h[0]+.05&&Math.abs(b[1]-e.c[1])<b[4]+e.h[1]+.05&&Math.abs(b[2]-e.c[2])<b[5]+e.h[2]+.05?R.SolverFlags.EMPTY:R.SolverFlags.COMPUTE_IMPULSE;},filterIntersectionPair:()=>true};
 function dropBody(p){if(!p.body)return;for(const [h,q] of passMap)if(q===p)passMap.delete(h);phys.removeRigidBody(p.body);bodies--;p.body=null;}
 function removePiece(p){for(const c of p.chunks)release(c.p,c.off,c.n);dropBody(p);live.delete(p);resting.delete(p);const i=pieces.indexOf(p);if(i>=0)pieces.splice(i,1);}
 function giveBody(p,{box=null,through=null}={}){
  if(!phys||bodies>=MAX_BODIES)return;
  const b=phys.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...p.pos).setRotation(p.quat).setLinvel(...p.vel).setAngvel({x:p.spin[0],y:p.spin[1],z:p.spin[2]})
   .setCcdEnabled(Math.max(...p.size)>1.2).setLinearDamping(.04).setAngularDamping(.25));
  let desc=!box&&p.hull?.length>=4?R.ColliderDesc.convexHull(Float32Array.from(p.hull.flat(),v=>v*.9)):null;
  if(!desc)desc=R.ColliderDesc.cuboid(...(box||p.size.map(s=>Math.max(.03,s/2*.9))));
  const vol=Math.max(.002,p.size[0]*p.size[1]*p.size[2]*.6);
  desc.setDensity(Math.max(150,Math.min(2600,p.mass/vol))).setFriction(.85).setRestitution(.08);
  if(through)desc.setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS);
  const col=phys.createCollider(desc,b);p.body=b;bodies++;
  if(through)passMap.set(col.handle,p);
 }

 // Every layer's triangles of an element (building frame), as [key, layout, stride, data, count].
 function elementSources(D,el,{glass=false}={}){
  const out=[],add=(key,s)=>{if(s)out.push([key,s.layout,s.stride,s.data.slice(0,s.count*s.stride),s.count]);};
  D.data.parts.forEach((L,i)=>add('m:'+i,layerSoup(L,el,glass?'all':'solid')));
  for(const [k,L] of Object.entries(D.data.interior))add('i:'+k,layerSoup(L,el,'all'));
  D.attached.forEach((A,i)=>add('a:'+i,layerSoup(A.L,el,'all')));
  return out;
 }
 // Fracturing runs in workers (inline where there are none): pieces centred, building axes, scaled.
 const workers=[],waitingFor=new Map(),ready=[];let jobId=0,nextWorker=0;
 try{if(typeof Worker!=='undefined')for(let i=0;i<2;i++){const w=new Worker(new URL('./fracture-worker.mjs',import.meta.url),{type:'module'});
  w.onmessage=({data})=>{const cb=waitingFor.get(data.id);waitingFor.delete(data.id);cb?.(data.pieces);};w.onerror=e=>console.warn('Fracture worker:',e.message);workers.push(w);}}catch(e){console.warn('Fracture workers unavailable:',e.message);}
 function fractureLater(D,box,sources,opts,done){
  const msg={box,sources,opts,scale:D.reg.scale};
  if(!workers.length){done(fracturePieces(msg).pieces);return;}
  const id=++jobId;waitingFor.set(id,pieces=>ready.push(()=>done(pieces)));msg.id=id;workers[nextWorker++%workers.length].postMessage(msg,sources.map(q=>q[3].buffer));
 }
 function frameToWorld(D,c){tmpV.set(c[0],c[1],c[2]).applyMatrix4(D.root);return [tmpV.x,tmpV.y,tmpV.z];}
 // Pieces (from fracturePieces) into the world. pose(centroid): {pos (world), quat (building axes -> world)}.
 function spawn(D,frags,pose,motion,e,evId,{bodiesFor=true}={}){
  const out=[],ti=e?thinOf(e):-1;
  for(const f of frags){const ps=pose(f.centroid),mv=motion(f);
   const piece=makePiece(D,f.parts,{origin:ps.pos,quat:ps.quat,vel:mv.vel,spin:mv.spin,hull:f.hull,size:f.size,thin:ti>=0?new THREE.Vector3(ti===0?1:0,ti===1?1:0,ti===2?1:0):null,mass:f.volume*2000,e,evId});
   if(piece)out.push(piece);}
  if(bodiesFor){// the bigger pieces collide; the small ones fly free and settle
   out.sort((a,b)=>b.size[0]*b.size[1]*b.size[2]-a.size[0]*a.size[1]*a.size[2]);
   for(const p of out)if(p.size[0]*p.size[1]*p.size[2]>.06)giveBody(p);}
  return out;
 }
 // A roof bay or a porch is a shell, not a solid: it breaks into pieces of its own surface.
 const shellOf=e=>e.type===TYPE.roof||e.type===TYPE.annex;
 const thinOf=e=>e.h[0]<=e.h[1]&&e.h[0]<=e.h[2]?0:e.h[1]<=e.h[2]?1:2;
 const solidBox=e=>{const t=thinOf(e),h=[...e.h];h[t]=Math.max(.02,h[t]-.035);for(let a=0;a<3;a++)if(a!==t)h[a]=Math.max(.05,h[a]-.01);return {c:e.c,h};};
 function cellsFor(e,D){
  const a=[2*e.h[0],2*e.h[1],2*e.h[2]].sort((x,y)=>y-x),area=a[0]*a[1];
  let n=area/(e.type===TYPE.slab?2.4:1.7);
  if(cam){const w=frameToWorld(D,e.c),d=Math.hypot(w[0]-cam.x,w[1]-cam.y,w[2]-cam.z);if(d>140)n*=.45;else if(d>70)n*=.7;}
  if(shellOf(e))n=8*e.h[0]*e.h[1]*e.h[2]/1.5;// shells: pieces of a metre or two across
  return Math.max(2,Math.min(shellOf(e)?48:9,Math.round(n)));
 }
 const atBuilding=D=>c=>({pos:frameToWorld(D,c),quat:D.rot});
 const alive=D=>built.get(D.bid)===D;

 // n chips from an element (building frame), thrown with velocity vel (world) and the given spread.
 function addChips(D,e,n,vel,spread,big=false){
  const c=CORE[D.S.material],base=[((c>>16)&255)/255,((c>>8)&255)/255,(c&255)/255];
  for(let k=0;k<n;k++){const r=a=>hash01(e.id*131+k*17+a,(D.seq||0)+a*7);
   const [x,y,z]=frameToWorld(D,[e.c[0]+(r(1)*2-1)*e.h[0],e.c[1]+(r(2)*2-1)*e.h[1],e.c[2]+(r(3)*2-1)*e.h[2]]),tint=.75+.4*r(8);
   if(chipList.length>=MAX_CHIPS)chipList.shift();
   chipList.push({x,y,z,v:[vel[0]+(r(4)-.5)*spread,vel[1]+(r(5)-.3)*spread,vel[2]+(r(6)-.5)*spread],q:new THREE.Quaternion().setFromEuler(tmpE.set(r(9)*6,r(10)*6,r(11)*6)),
    w:[(r(12)-.5)*14,(r(13)-.5)*14,(r(14)-.5)*14],s:big?.2+r(7)*.35:.05+r(7)*.17,c:base.map(v=>v*tint),D,rest:false,restT:0});}
  chipsMoved=true;
 }
 // Far away, or when very many pieces are about already: the element goes as chips only.
 const standIn=(D,e)=>pieces.length>PIECE_CAP||cam&&(()=>{const w=frameToWorld(D,e.c);return Math.hypot(w[0]-cam.x,w[1]-cam.y,w[2]-cam.z)>FAR;})();
 // An element breaks up where it stands, thrown by the blast.
 function burst(D,e,blast,ratio,evId){
  if(D.st.glass[e.id])breakGlass(D,e.id,blast);
  if(D.breaking.has(e.id))return;D.breaking.add(e.id);
  const sources=elementSources(D,e.id);
  const dx=e.c[0]-blast.x,dy=e.c[1]-blast.y,dz=e.c[2]-blast.z,l=Math.hypot(dx,dy,dz)||1,sp=Math.min(42,5+16*Math.sqrt(Math.max(0,ratio-1)));
  const dir=new THREE.Vector3(dx/l,dy/l,dz/l).applyQuaternion(D.rot);
  dust(evId,frameToWorld(D,e.c),[dir.x*sp*.12,1+dir.y*sp*.08,dir.z*sp*.12],2.2+Math.max(...e.h)*.8);
  const v0=[dir.x*sp*.8,dir.y*sp*.8+2,dir.z*sp*.8];
  if(standIn(D,e)){D.breaking.delete(e.id);leave(D,e);addChips(D,e,Math.min(14,4+Math.round(8*e.h[0]*e.h[1]*e.h[2])),v0,sp*.5,true);return;}
  addChips(D,e,2+Math.round(hash01(e.id,77)*2),v0,sp*.6);
  fractureLater(D,solidBox(e),sources,{count:cellsFor(e,D),seed:e.id*7919+(D.seq=(D.seq||0)+1),thin:thinOf(e),coreKey:'i:core',core:!shellOf(e)},frags=>{
   D.breaking.delete(e.id);if(!D.st.alive[e.id]||!alive(D))return;leave(D,e);
   spawn(D,frags,atBuilding(D),f=>{const k=.6+.8*hash01(e.id,Math.round(f.centroid[0]*7+f.centroid[1]*13+f.centroid[2]*17));
    const out=tmpV2.set(f.centroid[0]-e.c[0],f.centroid[1]-e.c[1],f.centroid[2]-e.c[2]).applyQuaternion(D.rot).multiplyScalar(sp*.15);
    return {vel:[dir.x*sp*k+out.x,dir.y*sp*k+out.y+2,dir.z*sp*k+out.z],spin:[(hash01(e.id,1+f.hull.length)-.5)*sp*.5,(hash01(e.id,2)-.5)*sp*.3,(hash01(e.id,3+f.hull.length)-.5)*sp*.5]};},e,evId);});
 }
 // An element without support falls whole, and breaks up when it lands hard.
 function drop(D,e,evId){
  if(D.st.glass[e.id])breakGlass(D,e.id,null);
  if(standIn(D,e)){leave(D,e);addChips(D,e,Math.min(14,4+Math.round(8*e.h[0]*e.h[1]*e.h[2])),[0,-1,0],2,true);return;}
  const sources=elementSources(D,e.id);leave(D,e);
  const sb=solidBox(e),sc=D.reg.scale;
  // its broken faces: its solid box
  if(!shellOf(e)){const core=fracture(sb,new Map(),{count:1,coreKey:'i:core'})[0].parts.get('i:core');
   sources.push(['i:core',core.layout,core.stride,core.data.slice(0,core.count*core.stride),core.count]);}
  for(const q of sources){const [,,st,data,n]=q;for(let i=0;i<n;i++){const o=i*st;data[o]=(data[o]-e.c[0])*sc;data[o+1]=(data[o+1]-e.c[1])*sc;data[o+2]=(data[o+2]-e.c[2])*sc;}}
  let spin=[0,0,0],vel=[0,0,0];
  if(e.type===TYPE.wall){// a wall panel tips outward about its foot
   const n=new THREE.Vector3(e.n[0],0,e.n[1]).applyQuaternion(D.rot),k=.35+.5*hash01(e.id,7);spin=[n.z*k,0,-n.x*k];vel=[n.x*.8,0,n.z*.8];}
  else spin=[(hash01(e.id,3)-.5)*.25,(hash01(e.id,4)-.5)*.12,(hash01(e.id,5)-.5)*.25];
  const hull=[];for(const sx of [-1,1])for(const sy of [-1,1])for(const sz of [-1,1])hull.push([sx*sb.h[0]*sc,sy*sb.h[1]*sc,sz*sb.h[2]*sc]);
  const [p]=spawn(D,[{centroid:e.c,hull,size:e.h.map(x=>2*x*sc),volume:8*e.h[0]*e.h[1]*e.h[2]*sc**3,parts:sources}],atBuilding(D),()=>({vel,spin}),e,evId,{bodiesFor:false});
  if(!p)return;
  p.kind='whole';
  // its box is kept clear of the joints where neighbouring elements interlock
  giveBody(p,{box:shellOf(e)?e.h.map(h=>sc*h*.5):e.h.map((h,a)=>sc*Math.max(h*.55,h-(a===1?Math.min(.06,h*.1):Math.min(.32,h*.3)))),through:true});
 }
 // The whole piece breaks up where it lies (its pose then), keeping its motion.
 function shatter(p){
  if(p.shattering)return;p.shattering=true;
  const D=p.D,e=p.e;
  fractureLater(D,solidBox(e),elementSources(D,e.id),{count:Math.max(3,cellsFor(e,D)),seed:e.id*104729+3,thin:thinOf(e),coreKey:'i:core',core:!shellOf(e)},frags=>{
   if(!pieces.includes(p))return;
   const v=p.body?p.body.linvel():{x:p.vel[0],y:p.vel[1],z:p.vel[2]};
   if(p.body){const t=p.body.translation(),r=p.body.rotation();p.pos[0]=t.x;p.pos[1]=t.y;p.pos[2]=t.z;p.quat.set(r.x,r.y,r.z,r.w);}
   const q=p.quat.clone(),pos=[...p.pos],sc=D.reg.scale;
   removePiece(p);
   spawn(D,frags,c=>{tmpV.set((c[0]-e.c[0])*sc,(c[1]-e.c[1])*sc,(c[2]-e.c[2])*sc).applyQuaternion(q);return {pos:[pos[0]+tmpV.x,pos[1]+tmpV.y,pos[2]+tmpV.z],quat:q};},
    f=>({vel:[v.x*.35+(hash01(e.id,f.hull.length)-.5)*3,Math.max(.5,-v.y*.12)+hash01(e.id,9)*1.5,v.z*.35+(hash01(e.id,f.hull.length+5)-.5)*3],spin:[(hash01(e.id,11)-.5)*4,(hash01(e.id,12)-.5)*2,(hash01(e.id,13)-.5)*4]}),e,p.evId);
   dust(p.evId,pos,[v.x*.1,1.2,v.z*.1],2.5+Math.max(...e.h));
   if(!shellOf(e)){const n=chipList.length;addChips(D,e,3,[v.x*.3,2,v.z*.3],4);for(let i=n;i<chipList.length;i++){const g=chipList[i];g.x=pos[0]+(g.x-frameToWorld(D,e.c)[0]);g.y=pos[1]+.3;g.z=pos[2]+(g.z-frameToWorld(D,e.c)[2]);}}});
 }
 // The element is gone from the building; whatever hangs on it comes off with it.
 function leave(D,e){
  D.st.alive[e.id]=0;D.st.glass[e.id]=0;D.dirty=true;D.version=(D.version||0)+1;
  D.fixtures.forEach((F,fi)=>{if(F.gone||!F.on.includes(e.id))return;F.gone=true;
   HIDDEN_FIXTURES.add(D.bid+'#'+F.f.i);D.reg.refreshFixtures?.();
   const m=fixtureMatrix(F.f,F.fa.asset),parts=[],center=new THREE.Vector3(),bb=tmpBox.copy(fixtureBox(F.fa.asset)).applyMatrix4(m);
   bb.getCenter(center);const size=bb.getSize(new THREE.Vector3());
   F.fa.asset.parts.forEach((part,pi)=>{const g=part.geometry,L=layoutOf(g),s=makeSoup(L.layout,L.stride),v=new Float32Array(L.stride),pm=new THREE.Matrix4().multiplyMatrices(m,part.matrix),nm=new THREE.Matrix3().getNormalMatrix(pm),idx=g.index;
    const n=idx?idx.count:g.attributes.position.count;
    for(let k=0;k<n;k++){const i=idx?idx.getX(k):k;let o=0;for(const l of L.layout){const A=g.attributes[l.name];for(let c=0;c<l.size;c++)v[o+c]=A.getComponent(i,c);o+=l.size;}
     tmpV.set(v[0],v[1],v[2]).applyMatrix4(pm).sub(center);v[0]=tmpV.x;v[1]=tmpV.y;v[2]=tmpV.z;tmpV.set(v[3],v[4],v[5]).applyMatrix3(nm).normalize();v[3]=tmpV.x;v[4]=tmpV.y;v[5]=tmpV.z;pushVertex(s,v);}
    parts.push(['f:'+fi+':'+pi,s.layout,s.stride,s.data,s.count]);});
   const out=new THREE.Vector3(e.n?e.n[0]:0,0,e.n?e.n[1]:0).applyQuaternion(D.rot),k=1+hash01(fi,e.id)*2;
   const piece=makePiece(D,parts,{origin:[center.x,center.y,center.z],vel:[out.x*k,.5,out.z*k],spin:[(hash01(fi,1)-.5)*3,(hash01(fi,2)-.5)*3,(hash01(fi,3)-.5)*3],
    size:[size.x,size.y,size.z],mass:size.x*size.y*size.z*300,kind:'fixture'});
   if(piece&&size.x*size.y*size.z>.01)giveBody(piece);
  });
 }
 const dustCount=new Map();
 function dust(evId,[x,y,z],[vx,vy,vz],size){
  if(!evId||!crashFx)return;const n=dustCount.get(evId)||0;if(n>48)return;dustCount.set(evId,n+1);
  crashFx.dust(evId,[{x,y,z,size,vx,vy,vz,amount:.75}]);
 }

 // ---------------------------------------------------------------- glass
 function breakGlass(D,el,blast){
  if(!D.st.glass[el])return;D.st.glass[el]=0;D.dirty=true;
  let made=0;
  for(const L of D.data.parts){const r=L.ranges.get(el);if(!r)continue;const P=L.attrs.position.array;
   for(let i=r[1];i<r[2]&&made<36;i++){const t=L.order[i],a=L.tris[t*3],b=L.tris[t*3+1],c=L.tris[t*3+2];
    for(let k=0;k<3&&made<36;k++){let u=hash01(t*13+k,el),w=hash01(t*7+k,el+3);if(u+w>1){u=1-u;w=1-w;}
     const x=P[a*3]+(P[b*3]-P[a*3])*u+(P[c*3]-P[a*3])*w,y=P[a*3+1]+(P[b*3+1]-P[a*3+1])*u+(P[c*3+1]-P[a*3+1])*w,z=P[a*3+2]+(P[b*3+2]-P[a*3+2])*u+(P[c*3+2]-P[a*3+2])*w;
     let vx=0,vy=0,vz=0;if(blast){const dx=x-blast.x,dy=y-blast.y,dz=z-blast.z,l=Math.hypot(dx,dy,dz)||1,sp=Math.min(40,3+220/(l+4));vx=dx/l*sp;vy=dy/l*sp+1.5;vz=dz/l*sp;}
     tmpV.set(x,y,z).applyMatrix4(D.root);const wx=tmpV.x,wy=tmpV.y,wz=tmpV.z;tmpV.set(vx,vy,vz).applyQuaternion(D.rot);
     if(shardList.length>=MAX_SHARDS){shardList.shift();shardsMoved=true;}
     shardList.push({x:wx,y:wy,z:wz,v:[tmpV.x+(Math.random()-.5)*2.5,tmpV.y+Math.random()*1.5,tmpV.z+(Math.random()-.5)*2.5],r:[Math.random()*6,Math.random()*6,Math.random()*6],s:.05+Math.random()*.14,rest:false,D});made++;}}}
 }

 // ---------------------------------------------------------------- rubble at rest
 function floorAt(D,x,z,y){
  const g=groundAt(x,z);if(!D)return g;
  tmpV.set(x,y??1e4,z).applyMatrix4(D.inv);const S=D.S,m=S.main;
  if(Math.abs(tmpV.x-m.x)>m.w/2||Math.abs(tmpV.z-m.z)>m.d/2)return g;
  const i=Math.floor((tmpV.x-S.x0)/S.sx),j=Math.floor((tmpV.z-S.z0)/S.sz);
  for(let k=Math.min(S.nf,Math.floor((tmpV.y-S.y0)/S.fh));k>=1;k--){const id=S.index.get(`s:${i}:${j}:${k}`);if(id!==undefined&&D.st.alive[id])return D.reg.y+(S.y0+k*S.fh)*D.reg.scale;}
  return Math.max(g,D.reg.y+S.y0*D.reg.scale);
 }
 // A piece at rest lies still a moment, then sinks away (pieces are each player's own: they do not stay).
 function settle(p){
  p.rest=true;p.vel=[0,0,0];p.restT=0;
  if(p.body){const t=p.body.translation(),r=p.body.rotation();p.pos[0]=t.x;p.pos[1]=t.y;p.pos[2]=t.z;p.quat.set(r.x,r.y,r.z,r.w);dropBody(p);}
  write(p);live.delete(p);resting.add(p);
 }
 // Final state without the motion (a late arrival, or long over): what is gone is simply gone.
 function applyFinal(D,packed){
  if(D.packed===packed)return;
  const next=unpackState(D.S,packed);
  for(const e of D.S.els){if(!next.glass[e.id])D.st.glass[e.id]=0;if(D.st.alive[e.id]&&!next.alive[e.id]&&!D.breaking.has(e.id)){makeStructural(D);leave(D,e);}}
  D.packed=packed;D.dirty=true;D.version=(D.version||0)+1;
 }
 // ---------------------------------------------------------------- damage records
 const pendingBuild=new Map(),waiting=new Map(),seen=new Set();
 function withBuilding(bid,key,fn,front=false){
  const reg=buildings.get(bid),D=built.get(bid);
  if(D&&D.reg===reg){fn(D);return;}
  if(pendingBuild.has(bid)){pendingBuild.get(bid).push(fn);if(front&&reg)assetFor(reg,key,()=>{},true);return;}
  pendingBuild.set(bid,[fn]);
  if(!reg){waiting.set(bid,key);return;}
  assetFor(reg,key,data=>{const list=pendingBuild.get(bid)||[];pendingBuild.delete(bid);
   if(!data)return;if(buildings.get(bid)!==reg){pendingBuild.set(bid,list);waiting.set(bid,key);return;}
   const old=built.get(bid);if(old)dispose(old);const N=setup(bid,key,data,reg);for(const f of list)f(N);},front);
 }
 function crashes(list,now=performance.now()){
  for(const ev of list||[]){
   if(seen.has(ev.id)||!ev.damage?.length)continue;seen.add(ev.id);
   const start=now-(ev.age||0),W=blastCharge(ev);
   for(const d of ev.damage){
    const last=Math.max(.3,...d.stages.map(s=>s[0]))+2,structural=d.failed.length>0||d.stages.length>0;
    withBuilding(d.bid,d.asset,D=>{
     if(structural)makeStructural(D);
     if(performance.now()-start>last*1000){applyFinal(D,d.state);return;}
     const c=Math.cos(D.reg.angle),s=Math.sin(D.reg.angle),dx=(ev.x-D.reg.x)/D.reg.scale,dz=(ev.z-D.reg.z)/D.reg.scale;
     const blast={x:c*dx-s*dz,y:(ev.y+.8-D.reg.y)/D.reg.scale,z:s*dx+c*dz,W};
     D.busy++;
     const at=(t,fn)=>queue.push({time:start+t*1000,fn});
     const arrive=id=>{const e=D.S.els[id];return Math.hypot(e.c[0]-blast.x,e.c[1]-blast.y,e.c[2]-blast.z)/420;};
     for(const id of d.glass)at(arrive(id),()=>breakGlass(D,id,blast));
     for(const [id,ratio] of d.failed)at(arrive(id)+.01,()=>work.push(()=>{if(D.st.alive[id]&&!D.breaking.has(id)&&built.get(D.bid)===D)burst(D,D.S.els[id],blast,ratio,ev.id);}));
     for(const [t,ids] of d.stages)at(t,()=>{for(const id of ids)work.push(()=>{if(D.st.alive[id]&&!D.breaking.has(id)&&built.get(D.bid)===D)drop(D,D.S.els[id],ev.id);});});
     at(last,()=>{D.busy--;applyFinal(D,d.state);});
    },structural);
   }
  }
 }
 // Damage snapshots: buildings damaged earlier or out of sight.
 function snapshot(list){for(const d of list||[])withBuilding(d.bid,d.asset,D=>{if(!D.busy)applyFinal(D,d.state);});}

 // ---------------------------------------------------------------- per frame
 let acc=0,last=performance.now(),cam=null,lastIdle=0,lastLod=0,lastCam=null,speed=0;const lap=(k,t)=>{const n=performance.now();stats[k]=(stats[k]||0)+n-t;return n;};
 const shardM=new THREE.Matrix4(),shardS=new THREE.Vector3();let shardsMoved=false,shardsDirty=false,chipsMoved=false;
 const tmpC=new THREE.Color();
 function update(now=performance.now(),camera=null){
  const dt=Math.min(.1,(now-last)/1000);last=now;if(camera)cam=camera.position;
  const t0=performance.now();
  // buildings whose tile was not loaded; buildings whose tile was reloaded (or dropped)
  if(waiting.size)for(const [bid,key] of [...waiting])if(buildings.get(bid)){waiting.delete(bid);const list=pendingBuild.get(bid)||[];pendingBuild.delete(bid);for(const f of list)withBuilding(bid,key,f,true);}
  for(const D of [...built.values()]){const reg=buildings.get(D.bid);if(reg===D.reg)continue;dispose(D);withBuilding(D.bid,D.key,N=>{if(D.structural)makeStructural(N);});}
  for(const k in stats)stats[k]=0;let tl=performance.now();
  queue.sort((a,b)=>a.time-b.time);
  while(queue.length&&queue[0].time<=now)queue.shift().fn();
  tl=lap('events',tl);
  // breaking work first, then preparing building types, within the frame budget
  while(work.length&&performance.now()-t0<BUDGET_MS)work.shift()();
  while(ready.length&&performance.now()-t0<BUDGET_MS+1)ready.shift()();
  tl=lap('work',tl);runTasks(t0+BUDGET_MS);tl=lap('tasks',tl);
  for(const D of built.values())if(D.dirty){D.dirty=false;refresh(D);}
  tl=lap('refresh',tl);
  // idle: prepare the building types round the camera before anything happens to them
  // distance: buildings with only glass broken go back to their instances when far; far damaged ones drop
  // their shadows and their insides (unseen from there)
  if(cam&&now-lastLod>300){lastLod=now;
   for(const D of built.values()){const d=Math.hypot(D.reg.x-cam.x,D.reg.y-cam.y,D.reg.z-cam.z);
    if(!D.structural&&!D.busy)setStanding(D,d<(D.standing?160:120));
    if(D.standing)for(const s of D.stand){s.mesh.castShadow=d<250;if(s.interior)s.mesh.visible=d<300;}}}
  if(cam){if(lastCam){const v=Math.hypot(cam.x-lastCam.x,cam.y-lastCam.y,cam.z-lastCam.z)/Math.max(dt,1e-3);speed=speed*.9+v*.1;}lastCam=cam.clone?cam.clone():{...cam};}
  if(!tasks.length&&!work.length&&cam&&speed<20&&now-lastIdle>300){lastIdle=now;let best=null,bd=200*200;
   for(const reg of buildings.values()){const k=keyOf(reg);if(!k)continue;const d=(reg.x-cam.x)**2+(reg.z-cam.z)**2;if(d>=bd||assets.has(signature(reg,k).key))continue;bd=d;best=[reg,k];}
   if(best)assetFor(best[0],best[1],()=>{});}
  else if(tasks.length&&!work.length)runTasks(Math.max(performance.now(),t0+IDLE_MS));
  tl=lap('idle',tl);
  // physics
  if(phys&&bodies>0){acc+=dt;let n=0;
   while(acc>=STEP&&n<2){phys.step(events,hooks);events.clear();acc-=STEP;n++;
    for(const p of [...live]){if(!p.body)continue;p.age+=STEP;const v=p.body.linvel(),sp=Math.hypot(v.x,v.y,v.z);
     if(p.kind==='whole'&&p.age>.15&&p.speed-sp>4.5){shatter(p);continue;}
     // thrown past the ground the physics knows: it comes to rest on the ground there
     const t=p.body.translation(),g=groundAt(t.x,t.z),hs=Math.min(...p.size)/2;
     if(t.y<g-hs){p.body.setTranslation({x:t.x,y:g+hs,z:t.z},false);p.pos[0]=t.x;p.pos[1]=g+hs;p.pos[2]=t.z;p.body.setLinvel({x:0,y:0,z:0},false);settle(p);continue;}
     p.speed=sp;p.slow=sp<.2?p.slow+STEP:0;
     if(p.body.isSleeping()||p.slow>.5||p.age>10){if(p.kind==='whole')shatter(p);else settle(p);}}}
   if(n===2)acc=0;}else acc=0;
  tl=lap('physics',tl);
  // move what moves
  for(const p of [...live]){if(p.rest){live.delete(p);continue;}
   if(p.body){const t=p.body.translation(),r=p.body.rotation();p.pos[0]=t.x;p.pos[1]=t.y;p.pos[2]=t.z;p.quat.set(r.x,r.y,r.z,r.w);write(p);continue;}
   p.age+=dt;p.vel[1]-=9.81*dt;const drag=Math.exp(-.08*dt);p.vel[0]*=drag;p.vel[2]*=drag;
   p.pos[0]+=p.vel[0]*dt;p.pos[1]+=p.vel[1]*dt;p.pos[2]+=p.vel[2]*dt;
   const w=Math.hypot(...p.spin);if(w>1e-4){tmpQ.setFromAxisAngle(tmpV.set(p.spin[0]/w,p.spin[1]/w,p.spin[2]/w),w*dt);p.quat.premultiply(tmpQ);}
   const half=Math.min(...p.size)/2,floor=floorAt(p.D,p.pos[0],p.pos[2],p.pos[1]);
   if(p.pos[1]-half<floor){
    if(p.kind==='whole'){shatter(p);continue;}
    if(Math.abs(p.vel[1])>3){p.vel[1]*=-.2;p.vel[0]*=.45;p.vel[2]*=.45;p.spin=p.spin.map(s=>s*.4);p.pos[1]=floor+half;}
    else{// it lies down on its flat side
     if(p.thin){tmpV.copy(p.thin).applyQuaternion(p.quat);tmpQ.setFromUnitVectors(tmpV,tmpV.y<0?tmpV2.set(0,-1,0):UP);p.quat.premultiply(tmpQ);}
     p.pos[1]=floor+half;settle(p);continue;}
   }
   write(p);}
  for(const p of resting){p.restT+=dt;if(p.restT<LINGER)continue;
   const k=(p.restT-LINGER)/SINK;if(k>=1){removePiece(p);continue;}
   p.pos[1]-=dt*Math.max(.25,Math.max(...p.size))/SINK;write(p);}
  flush();
  tl=lap('move',tl);
  // glass shards (a resting shard keeps its matrix)
  if(shardsMoved){shardsMoved=false;for(const g of shardList)g.dirty=true;}
  shardList.forEach((g,i)=>{
   if(!g.rest){g.v[1]-=9.81*dt;const dr=Math.exp(-.7*dt);g.v[0]*=dr;g.v[2]*=dr;g.x+=g.v[0]*dt;g.y+=g.v[1]*dt;g.z+=g.v[2]*dt;g.r[0]+=dt*9;g.r[1]+=dt*7;
    if(g.fy===undefined||Math.abs(g.x-g.fx)+Math.abs(g.z-g.fz)>1){g.fx=g.x;g.fz=g.z;g.fy=floorAt(g.D,g.x,g.z,g.y);}const f=g.fy;if(g.y<f+.01){g.y=f+.01;g.rest=true;g.restT=0;g.r[0]=Math.PI/2+(g.r[0]%.4);}g.dirty=true;}
   else if((g.restT+=dt)>LINGER){g.y-=dt*.05;g.dirty=true;if(g.restT>LINGER+SINK)g.gone=true;}
   if(g.dirty){g.dirty=false;tmpQ.setFromEuler(tmpE.set(g.r[0],g.r[1],g.r[2]));shardM.compose(tmpV.set(g.x,g.y,g.z),tmpQ,shardS.setScalar(g.s));shards.setMatrixAt(i,shardM);shardsDirty=true;}});
  // gone shards: the last takes the place of each
  for(let i=shardList.length-1;i>=0;i--)if(shardList[i].gone){const last=shardList.pop();if(i<shardList.length){shardList[i]=last;last.dirty=true;}}
  for(let i=0;i<shardList.length;i++){const g=shardList[i];if(g.dirty){g.dirty=false;tmpQ.setFromEuler(tmpE.set(g.r[0],g.r[1],g.r[2]));shardM.compose(tmpV.set(g.x,g.y,g.z),tmpQ,shardS.setScalar(g.s));shards.setMatrixAt(i,shardM);shardsDirty=true;}}
  if(!shardList.length&&shards.count!==1){shards.setMatrixAt(0,shardM.makeScale(0,0,0));shards.count=1;shardsDirty=true;}
  else if(shardList.length)shards.count=shardList.length;
  if(shardsDirty){shardsDirty=false;shards.instanceMatrix.needsUpdate=true;}
  // chips: tumble, land, lie a moment, sink away
  for(let i=chipList.length-1;i>=0;i--){const g=chipList[i];
   if(!g.rest){g.v[1]-=9.81*dt;g.x+=g.v[0]*dt;g.y+=g.v[1]*dt;g.z+=g.v[2]*dt;const w=Math.hypot(...g.w);if(w>0){g.q.premultiply(tmpQ.setFromAxisAngle(tmpV.set(g.w[0]/w,g.w[1]/w,g.w[2]/w),w*dt));}
    const f=floorAt(g.D,g.x,g.z,g.y)+g.s*.3;
    if(g.y<f){g.y=f;if(Math.abs(g.v[1])>2.5){g.v[1]*=-.3;g.v[0]*=.5;g.v[2]*=.5;g.w=g.w.map(x=>x*.5);}else{g.rest=true;g.restT=0;}}g.dirty=true;}
   else if((g.restT+=dt)>LINGER){g.y-=dt*g.s/SINK;g.dirty=true;if(g.restT>LINGER+SINK){chipList.splice(i,1);chipsMoved=true;}}}
  if(chipsMoved){chipsMoved=false;for(const g of chipList)g.dirty=true;}
  let anyChip=false;
  chipList.forEach((g,i)=>{if(!g.dirty)return;g.dirty=false;anyChip=true;shardM.compose(tmpV.set(g.x,g.y,g.z),g.q,shardS.setScalar(g.s));chips.setMatrixAt(i,shardM);chips.setColorAt(i,tmpC.setRGB(g.c[0],g.c[1],g.c[2]));});
  if(chipList.length)chips.count=chipList.length;else if(chips.count!==1){chips.count=1;chips.setMatrixAt(0,shardM.makeScale(0,0,0));anyChip=true;}
  if(anyChip){chips.instanceMatrix.needsUpdate=true;chips.instanceColor.needsUpdate=true;}
  lap('shards',tl);
 }
 // Everything back as it was (the server's hourly restoration).
 function reset(){
  for(const D of [...built.values()])dispose(D,true);
  for(const p of [...pieces])removePiece(p);
  for(const p of pools){scene.remove(p.mesh);p.g.dispose();}pools.length=0;
  HIDDEN_FIXTURES.clear();for(const reg of buildings.values())reg.refreshFixtures?.();
  states.clear();queue.length=0;work.length=0;ready.length=0;pendingBuild.clear();waiting.clear();shardList.length=0;chipList.length=0;chipsMoved=shardsMoved=true;
 }
 return {crashes,snapshot,update,reset,get count(){return built.size;},
  stats,debug:()=>({whole:pieces.filter(p=>p.kind==='whole').length,buildings:built.size,pieces:pieces.length,moving:live.size,bodies,resting:resting.size,chips:chipList.length,shards:shardList.length,tasks:tasks.length,work:work.length,assets:[...assets.values()].filter(a=>a.job.done).length,physics:!!phys})};
}
