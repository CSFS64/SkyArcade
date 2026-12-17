// Destructible buildings. The server decides what a blast breaks and what then loses its support
// (structure.mjs, identical for everyone); this module shows it and moves the pieces with a real rigid-body
// physics engine (Rapier):
//  - the damaged building's instances are hidden and it is rebuilt from its own model, every triangle
//    assigned to the structural element it belongs to, plus what the model never had: the thickness of
//    walls (with the window openings through it), floors, ceilings and inner walls, so a broken building
//    shows rooms and broken edges, not a hollow shell;
//  - glass goes first: panes shatter into shards that fly with the blast and settle on floors and ground;
//  - elements the blast breaks burst into fragments thrown away from the charge;
//  - elements left without support fall as whole bodies (wall panels tip, floors drop), collide with what
//    still stands, the ground and each other, and shatter into fragments when they hit hard, throwing dust;
//  - fragments come to rest as rubble that stays.
// A late client (or one that was far away) gets the final state and a rubble heap in place of the motion.
import * as THREE from '/vendor/three.module.js';
import {buildStructure,unpackState,newState,TYPE,hash01,overpressure} from './structure.mjs';
import {KIT_ROLES} from './village-visual.mjs';
import {blastCharge} from './crash-sim.mjs';

const MAX_BODIES=520,PIECE_RESERVE=140,MAX_FRAG=7000,MAX_SHARDS=6000,STEP=1/60;
const CORE={panel:0x8c8780,brick:0x94604b,house:0x9a7a62,wood:0x6f583f};

function chunkGeometry(seed){
 const g=new THREE.IcosahedronGeometry(.5,1).toNonIndexed(),p=g.attributes.position;
 for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=.62+.55*hash01(Math.round(x*97+seed*13),Math.round(y*89+z*71));p.setXYZ(i,x*k*1.15,y*k*.7,z*k);}
 g.computeVertexNormals();return g;
}
// Vertex index of each triangle corner (sequential for a non-indexed geometry).
const SEQ=new WeakMap();
function triIndex(g){if(g.index)return g.index.array;let a=SEQ.get(g);if(!a){a=new Uint32Array(g.attributes.position.count);for(let i=0;i<a.length;i++)a[i]=i;SEQ.set(g,a);}return a;}
// Copy the given triangles of a geometry into a new non-indexed one (every attribute).
function subset(g,tris){
 const out=new THREE.BufferGeometry(),idx=triIndex(g),n=tris.length*3;
 for(const [name,attr] of Object.entries(g.attributes)){
  const k=attr.itemSize,src=attr.array,dst=new src.constructor(n*k);
  let o=0;for(const t of tris)for(let c=0;c<3;c++){const v=idx[t*3+c];for(let j=0;j<k;j++)dst[o++]=src[v*k+j];}
  out.setAttribute(name,new THREE.BufferAttribute(dst,k,attr.normalized));
 }
 return out;
}
function concat(list){
 if(!list.length)return null;if(list.length===1)return list[0];
 const out=new THREE.BufferGeometry();
 for(const name of Object.keys(list[0].attributes)){
  const a0=list[0].attributes[name];let n=0;for(const g of list)n+=g.attributes[name]?.array.length??0;
  const dst=new a0.array.constructor(n);let o=0;for(const g of list){const s=g.attributes[name]?.array;if(s){dst.set(s,o);o+=s.length;}}
  out.setAttribute(name,new THREE.BufferAttribute(dst,a0.itemSize,a0.normalized));
 }
 return out;
}
// Simple geometry builder: quads with flat normals, per material bucket.
function Builder(){const b={};return {quad(key,a,bb,c,d,n){const q=b[key]??=([]);q.push(...a,...bb,...c,...a,...c,...d);(b[key+'#n']??=[]).push(...n,...n,...n,...n,...n,...n);},
 box(key,c,h,skip=''){const [x,y,z]=c,[a,e,f]=h,P=(i,j,k)=>[x+i*a,y+j*e,z+k*f];
  if(!skip.includes('-z'))this.quad(key,P(-1,-1,-1),P(-1,1,-1),P(1,1,-1),P(1,-1,-1),[0,0,-1]);if(!skip.includes('+z'))this.quad(key,P(1,-1,1),P(1,1,1),P(-1,1,1),P(-1,-1,1),[0,0,1]);
  if(!skip.includes('-x'))this.quad(key,P(-1,-1,1),P(-1,1,1),P(-1,1,-1),P(-1,-1,-1),[-1,0,0]);if(!skip.includes('+x'))this.quad(key,P(1,-1,-1),P(1,1,-1),P(1,1,1),P(1,-1,1),[1,0,0]);
  if(!skip.includes('+y'))this.quad(key,P(-1,1,-1),P(-1,1,1),P(1,1,1),P(1,1,-1),[0,1,0]);if(!skip.includes('-y'))this.quad(key,P(-1,-1,1),P(-1,-1,-1),P(1,-1,-1),P(1,-1,1),[0,-1,0]);},
 build(){const out={};for(const k of Object.keys(b))if(!k.endsWith('#n')){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(b[k],3));g.setAttribute('normal',new THREE.Float32BufferAttribute(b[k+'#n'],3));out[k]=g;}return out;}};}

export function makeDestruction(scene,{buildings,setHidden,groundAt,register=()=>{},crashFx=null}){
 let R=null,phys=null;const queue=[];
 import('/vendor/rapier.mjs').then(async m=>{const r=m.default&&m.default.init?m.default:m;await r.init();R=r;phys=new R.World({x:0,y:-9.81,z:0});phys.timestep=STEP;})
  .catch(e=>console.warn('Physics unavailable (debris will not move):',e.message));
 const mats={core:{},plaster:new THREE.MeshStandardMaterial({color:0xd3cbbb,roughness:.95}),floor:new THREE.MeshStandardMaterial({color:0x7a5f49,roughness:.8}),
  ceiling:new THREE.MeshStandardMaterial({color:0xdcd7cb,roughness:.97})};
 for(const [k,c] of Object.entries(CORE))mats.core[k]=new THREE.MeshStandardMaterial({color:c,roughness:.97});
 for(const m of [mats.plaster,mats.floor,mats.ceiling,...Object.values(mats.core)])m.userData.thermalClass=undefined;
 const fragMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.96});
 const fragGeo=chunkGeometry(3),frags=new THREE.InstancedMesh(fragGeo,fragMat,MAX_FRAG);frags.count=0;frags.frustumCulled=false;frags.castShadow=true;frags.receiveShadow=true;frags.name='destruction-fragments';
 frags.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(MAX_FRAG*3),3);frags.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(frags);
 const shardMat=new THREE.MeshStandardMaterial({color:0xc9d9dc,roughness:.06,metalness:.25,transparent:true,opacity:.62,side:THREE.DoubleSide,depthWrite:false});
 const shardGeo=new THREE.BufferGeometry();shardGeo.setAttribute('position',new THREE.Float32BufferAttribute([0,.5,0,-.4,-.45,0,.45,-.3,0],3));shardGeo.computeVertexNormals();
 const shards=new THREE.InstancedMesh(shardGeo,shardMat,MAX_SHARDS);shards.count=0;shards.frustumCulled=false;shards.name='destruction-glass';scene.add(shards);
 const fragList=[],shardList=[],bodies=[],passing=new Map();let shattered=0;
 const hooks={filterContactPair(c1,c2){const p=passing.get(c1)??passing.get(c2),o=passing.has(c1)?c2:c1;
   return p&&p.age<1.2&&p.through.has(o)?R.SolverFlags.EMPTY:R.SolverFlags.COMPUTE_IMPULSE;},filterIntersectionPair:()=>true};
 const built=new Map(),pending=new Map();
 const dummy=new THREE.Object3D(),col=new THREE.Color(),v3=new THREE.Vector3(),q4=new THREE.Quaternion();

 // ------------------------------------------------------------ building rebuild
 function assign(S,x,y,z){
  const m=S.main,ex=Math.abs(x-m.x)-m.w/2,ez=Math.abs(z-m.z)-m.d/2;
  if(ex<1.8&&ez<1.8){
   const ci=Math.max(0,Math.min(S.nx-1,Math.floor((x-S.x0)/S.sx))),cj=Math.max(0,Math.min(S.nz-1,Math.floor((z-S.z0)/S.sz)));
   if(y>=S.eave-.05){const id=S.flat?S.index.get(`s:${ci}:${cj}:${S.nf}`):S.index.get(`r:${ci}:${cj}`);if(id!==undefined)return id;}
   const k=Math.max(0,Math.min(S.nf-1,Math.floor((y-S.y0)/S.fh)));
   // the nearest side of the main block
   const d=[z-(m.z-m.d/2),(m.x+m.w/2)-x,(m.z+m.d/2)-z,x-(m.x-m.w/2)];
   let s=0;for(let i=1;i<4;i++)if(Math.abs(d[i])<Math.abs(d[s]))s=i;
   if(Math.abs(d[s])<2.2||ex>-.4||ez>-.4){
    const i=s===0||s===2?ci:cj;const id=S.index.get(`w:${s}:${i}:${k}`);if(id!==undefined)return id;}
  }
  let best=0,bd=Infinity;
  for(const e of S.els){const dx=Math.max(Math.abs(x-e.c[0])-e.h[0],0),dy=Math.max(Math.abs(y-e.c[1])-e.h[1],0),dz=Math.max(Math.abs(z-e.c[2])-e.h[2],0),dd=dx*dx+dy*dy+dz*dz;if(dd<bd){bd=dd;best=e.id;}}
  return best;
 }
 function setup(bid,assetKey){
  const reg=buildings.get(bid);if(!reg)return null;
  const a=reg.asset,S=buildStructure({asset:assetKey.startsWith('sk-')?assetKey.slice(3):assetKey,rects:reg.home.rects?.length?reg.home.rects:[[0,0,a.size.x,a.size.z]],
   eave:a.anchors?.front?.eave??a.size.y*.7,top:a.size.y});
  if(!S)return null;
  const root=new THREE.Group();root.position.set(reg.x,reg.y,reg.z);root.rotation.y=reg.angle;root.scale.setScalar(reg.scale);root.name='destructible-'+bid;root.updateMatrixWorld();scene.add(root);
  // Triangles of the model per element and part (glass apart).
  const per=S.els.map(()=>a.parts.map(()=>({solid:[],glass:[]})));
  const glassRole=KIT_ROLES.indexOf('glass');
  a.parts.forEach((part,pi)=>{const g=part.geometry,p=g.attributes.position.array,idx=triIndex(g),role=g.attributes.kitRole?.array,isGlass=!!part.material.userData.interior;
   for(let t=0;t<idx.length/3;t++){const i0=idx[t*3],i1=idx[t*3+1],i2=idx[t*3+2];
    const x=(p[i0*3]+p[i1*3]+p[i2*3])/3,y=(p[i0*3+1]+p[i1*3+1]+p[i2*3+1])/3,z=(p[i0*3+2]+p[i1*3+2]+p[i2*3+2])/3;
    const el=assign(S,x,y,z),glass=isGlass||role&&role[i0]===glassRole;(glass?per[el][pi].glass:per[el][pi].solid).push(t);}});
  // Window openings through the wall cores, from the panes' extents (wall-local u along the side, y up).
  const holes=S.els.map(()=>[]);
  a.parts.forEach((part,pi)=>{const g=part.geometry,p=g.attributes.position.array,idx=triIndex(g);
   S.els.forEach(e=>{if(e.type!==TYPE.wall)return;const list=per[e.id][pi].glass;if(!list.length)return;
    const horiz=e.s===0||e.s===2,box=[];
    for(const t of list){let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
     for(let c=0;c<3;c++){const v=idx[t*3+c],u=horiz?p[v*3]:p[v*3+2],y=p[v*3+1];u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,y);v1=Math.max(v1,y);}
     const hit=box.find(b=>u0<=b[1]+.05&&u1>=b[0]-.05&&v0<=b[3]+.05&&v1>=b[2]-.05);
     if(hit){hit[0]=Math.min(hit[0],u0);hit[1]=Math.max(hit[1],u1);hit[2]=Math.min(hit[2],v0);hit[3]=Math.max(hit[3],v1);}else box.push([u0,u1,v0,v1]);}
    for(const b of box)if(b[1]-b[0]>.3&&b[3]-b[2]>.3)holes[e.id].push([b[0]-.04,b[1]+.04,b[2]-.04,b[3]+.04]);});});
  const D={bid,reg,S,root,per,holes,state:newState(S),meshes:[],asset:assetKey,material:S.material,fixed:null,colliders:new Map(),ground:null,packed:null,busy:0};
  setHidden(bid,true);built.set(bid,D);rebuild(D);return D;
 }
 // Core, floors and inner walls of an element (the parts the model never had).
 function interior(D,e,B){
  const S=D.S,t=e.type;
  if(t===TYPE.wall){
   // wall core behind the facade, with the window openings through it
   const horiz=e.s===0||e.s===2,n=e.n,th=e.h[horiz?2:0]*2,u0=(horiz?e.c[0]:e.c[2])-(horiz?e.h[0]:e.h[2]),u1=u0+2*(horiz?e.h[0]:e.h[2]);
   const y0=e.c[1]-e.h[1],y1=e.c[1]+e.h[1],plane=horiz?e.c[2]+n[1]*e.h[2]:e.c[0]+n[0]*e.h[0];
   const hs=D.holes[e.id].map(h=>[Math.max(u0,h[0]),Math.min(u1,h[1]),Math.max(y0,h[2]),Math.min(y1,h[3])]).filter(h=>h[1]>h[0]&&h[3]>h[2]);
   const us=[...new Set([u0,u1,...hs.flatMap(h=>[h[0],h[1]])])].sort((a,b)=>a-b),vs=[...new Set([y0,y1,...hs.flatMap(h=>[h[2],h[3]])])].sort((a,b)=>a-b);
   const nn=horiz?[0,0,n[1]]:[n[0],0,0],out=-.025,inn=-th;
   const P=(u,y,d)=>horiz?[u,y,plane+n[1]*d]:[plane+n[0]*d,y,u];
   const flip=(horiz?n[1]:-n[0])>0;
   for(let i=0;i<us.length-1;i++)for(let j=0;j<vs.length-1;j++){const cu=(us[i]+us[i+1])/2,cv=(vs[j]+vs[j+1])/2;if(hs.some(h=>h[0]<cu&&cu<h[1]&&h[2]<cv&&cv<h[3]))continue;
    const a=P(us[i],vs[j],inn),b=P(us[i+1],vs[j],inn),c=P(us[i+1],vs[j+1],inn),d=P(us[i],vs[j+1],inn);
    if(flip)B.quad('plaster',a,d,c,b,nn.map(x=>-x));else B.quad('plaster',a,b,c,d,nn.map(x=>-x));}
   for(const h of hs){const a=P(h[0],h[2],out),b=P(h[1],h[2],out),c=P(h[1],h[3],out),d=P(h[0],h[3],out),a2=P(h[0],h[2],inn),b2=P(h[1],h[2],inn),c2=P(h[1],h[3],inn),d2=P(h[0],h[3],inn);
    B.quad('core',a,a2,d2,d,[0,0,0]);B.quad('core',b,c,c2,b2,[0,0,0]);B.quad('core',d,d2,c2,c,[0,-1,0]);B.quad('core',a,b,b2,a2,[0,1,0]);}
   // broken edges (only seen where a neighbour is gone)
   const E=(u,y)=>[P(u,y,out),P(u,y,inn)];
   const [p0,q0]=E(u0,y0),[p1,q1]=E(u1,y0),[p2,q2]=E(u1,y1),[p3,q3]=E(u0,y1);
   B.quad('core',p0,q0,q3,p3,[0,0,0]);B.quad('core',p1,p2,q2,q1,[0,0,0]);B.quad('core',p3,q3,q2,p2,[0,1,0]);B.quad('core',p0,p1,q1,q0,[0,-1,0]);
  }else if(t===TYPE.slab){B.box('core',e.c,[e.h[0]-.01,e.h[1],e.h[2]-.01],'+y-y');
   B.quad('floor',[e.c[0]-e.h[0],e.c[1]+e.h[1],e.c[2]-e.h[2]],[e.c[0]-e.h[0],e.c[1]+e.h[1],e.c[2]+e.h[2]],[e.c[0]+e.h[0],e.c[1]+e.h[1],e.c[2]+e.h[2]],[e.c[0]+e.h[0],e.c[1]+e.h[1],e.c[2]-e.h[2]],[0,1,0]);
   B.quad('ceiling',[e.c[0]-e.h[0],e.c[1]-e.h[1],e.c[2]+e.h[2]],[e.c[0]-e.h[0],e.c[1]-e.h[1],e.c[2]-e.h[2]],[e.c[0]+e.h[0],e.c[1]-e.h[1],e.c[2]-e.h[2]],[e.c[0]+e.h[0],e.c[1]-e.h[1],e.c[2]+e.h[2]],[0,-1,0]);}
  else if(t===TYPE.iwall)B.box('plaster',e.c,e.h);
 }
 function elementGeometry(D,ids,includeGlass){
  // Model triangles of these elements per part, plus their interior, in the building frame.
  const parts=D.reg.asset.parts.map((part,pi)=>{const tris=[];for(const id of ids){tris.push(...D.per[id][pi].solid);if(includeGlass(id))tris.push(...D.per[id][pi].glass);}
   return tris.length?{geometry:subset(part.geometry,tris),material:part.material}:null;}).filter(Boolean);
  const B=Builder();for(const id of ids)interior(D,D.S.els[id],B);
  for(const [k,g] of Object.entries(B.build()))parts.push({geometry:g,material:k==='core'?mats.core[D.material]:mats[k]});
  return parts;
 }
 function rebuild(D){
  for(const m of D.meshes){D.root.remove(m);m.geometry.dispose();}D.meshes=[];
  const alive=D.S.els.filter(e=>D.state.alive[e.id]).map(e=>e.id);
  for(const {geometry,material} of elementGeometry(D,alive,id=>D.state.glass[id])){const m=new THREE.Mesh(geometry,material);m.castShadow=true;m.receiveShadow=true;D.root.add(m);D.meshes.push(m);}
  D.root.updateMatrixWorld(true);register();
  if(phys)syncColliders(D);
 }
 // ------------------------------------------------------------ physics
 function syncColliders(D){
  if(!D.fixed){
   D.fixed=phys.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(D.reg.x,D.reg.y,D.reg.z).setRotation(q4.setFromAxisAngle(v3.set(0,1,0),D.reg.angle)));
   // ground under and around the building
   const m=D.S.main,r=Math.max(m.w,m.d)/2+45,n=40,verts=[],idx=[];
   for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){const lx=m.x-r+2*r*i/n,lz=m.z-r+2*r*j/n,c=Math.cos(D.reg.angle),s=Math.sin(D.reg.angle);
    const wx=D.reg.x+c*lx+s*lz,wz=D.reg.z-s*lx+c*lz;verts.push(wx,groundAt(wx,wz),wz);}
   for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;idx.push(a,c,b,b,c,d);}
   D.ground=phys.createCollider(R.ColliderDesc.trimesh(new Float32Array(verts),new Uint32Array(idx)).setFriction(.9));
  }
  for(const e of D.S.els){const has=D.colliders.get(e.id);
   if(D.state.alive[e.id]&&!has)D.colliders.set(e.id,phys.createCollider(R.ColliderDesc.cuboid(e.h[0],e.h[1],e.h[2]).setTranslation(e.c[0],e.c[1],e.c[2]).setFriction(.8),D.fixed));
   else if(!D.state.alive[e.id]&&has){phys.removeCollider(has,false);D.colliders.delete(e.id);}}
 }
 const toWorld=(D,x,y,z)=>{v3.set(x,y,z).applyMatrix4(D.root.matrixWorld);return [v3.x,v3.y,v3.z];};
 const dirWorld=(D,x,z)=>{const c=Math.cos(D.reg.angle),s=Math.sin(D.reg.angle);return [c*x+s*z,-s*x+c*z];};
 function colorOf(D,e){const c=CORE[D.material];return [((c>>16)&255)/255*.9,((c>>8)&255)/255*.9,(c&255)/255*.9];}
 // Fragments of a broken element: physical chunks (to a budget) carrying the blast's push, plus small
 // chips; dust where it breaks.
 function burst(D,e,vel,spread,evId,count=null,scale=1){
  const vol=8*e.h[0]*e.h[1]*e.h[2],n=count??Math.max(2,Math.round(Math.min(16,vol*1.6+2)*scale)),base=colorOf(D,e),seed=e.id*31+(D.seedN=(D.seedN||0)+1);
  const dust=[];
  for(let k=0;k<n;k++){
   const r=(a)=>hash01(seed*17+k*7+a,e.id+a*13);
   const lx=e.c[0]+(r(1)*2-1)*e.h[0],ly=e.c[1]+(r(2)*2-1)*e.h[1],lz=e.c[2]+(r(3)*2-1)*e.h[2];
   const [x,y,z]=toWorld(D,lx,ly,lz),big=k<n*.45,size=big?.45+r(4)*.7:.12+r(4)*.3;
   const v=[vel[0]+(r(5)-.5)*spread,vel[1]+(r(6)-.3)*spread,vel[2]+(r(7)-.5)*spread];
   const tint=.8+.35*r(8),c=[base[0]*tint,base[1]*tint,base[2]*tint];
   addFragment(x,y,z,v,size,c,big);
   if(k%3===0)dust.push({x,y,z,size:2.5+vol*.15,vx:v[0]*.15,vy:1+v[1]*.1,vz:v[2]*.15,amount:.8});
  }
  for(let k=0;k<n*2;k++){const r=a=>hash01(seed*29+k*5+a,e.id*7+a);const [x,y,z]=toWorld(D,e.c[0]+(r(1)*2-1)*e.h[0],e.c[1]+(r(2)*2-1)*e.h[1],e.c[2]+(r(3)*2-1)*e.h[2]);
   addFragment(x,y,z,[vel[0]*1.2+(r(4)-.5)*spread*1.5,vel[1]+(r(5)-.2)*spread,vel[2]*1.2+(r(6)-.5)*spread*1.5],.05+r(7)*.1,base,false);}
  if(evId&&crashFx)crashFx.dust(evId,dust);
 }
 function addFragment(x,y,z,v,size,c,physical){
  if(fragList.length>=MAX_FRAG){let cut=0;const keep=[];for(const f of fragList){if(!f.body&&cut<MAX_FRAG/10){cut++;continue;}keep.push(f);}if(!cut)return;fragList.length=0;fragList.push(...keep);}
  const f={x,y,z,v:[...v],size,c,rot:new THREE.Quaternion().setFromEuler(new THREE.Euler(x*7%6,y*3%6,z*5%6)),spin:[(Math.sin(x*12)*8),(Math.cos(z*9)*8),Math.sin(y*5)*8],body:null,rest:false,age:0};
  if(physical&&phys&&bodies.length<MAX_BODIES-PIECE_RESERVE){
   const b=phys.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x,y,z).setLinvel(...v).setAngvel({x:f.spin[0],y:f.spin[1],z:f.spin[2]}).setCcdEnabled(size>.3).setLinearDamping(.05).setAngularDamping(.3));
   phys.createCollider(R.ColliderDesc.cuboid(size*.55,size*.32,size*.48).setDensity(2200).setFriction(.85).setRestitution(.15),b);
   f.body=b;bodies.push(f);
  }
  fragList.push(f);
 }
 // A whole element falling free: a rigid body carrying its own geometry; it shatters when it hits hard.
 function drop(D,e,evId){
  if(!phys||bodies.length>=MAX_BODIES){burst(D,e,[0,-2,0],3,evId);return;}
  const parts=elementGeometry(D,[e.id],()=>false),g=new THREE.Group();
  for(const p of parts){p.geometry.translate(-e.c[0],-e.c[1],-e.c[2]);const m=new THREE.Mesh(p.geometry,p.material);m.castShadow=true;m.receiveShadow=true;g.add(m);}
  const [x,y,z]=toWorld(D,...e.c);scene.add(g);register();
  const q=new THREE.Quaternion().setFromAxisAngle(v3.set(0,1,0),D.reg.angle);
  let av={x:0,y:0,z:0},lv={x:0,y:0,z:0};
  if(e.type===TYPE.wall){
   // a wall panel tips outward about its base
   const [nx,nz]=dirWorld(D,e.n[0],e.n[1]),k=.35+.5*hash01(e.id,7);av={x:nz*k,y:0,z:-nx*k};lv={x:nx*.8,y:0,z:nz*.8};
  }else{const k=.25;av={x:(hash01(e.id,3)-.5)*k,y:(hash01(e.id,4)-.5)*k*.5,z:(hash01(e.id,5)-.5)*k};}
  const b=phys.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x,y,z).setRotation(q).setLinvel(lv.x,lv.y,lv.z).setAngvel(av).setCcdEnabled(true).setAngularDamping(.1).setCanSleep(false));
  // the boxes of neighbouring elements interlock at the joints (a floor runs under the walls on it): the
  // falling piece's box is kept clear of them, or it would hang on the seams
  const hh=e.h.map((h,ax)=>Math.max(h*.55,h-(ax===1?Math.min(.06,h*.1):Math.min(.32,h*.3))));
  const col=phys.createCollider(R.ColliderDesc.cuboid(hh[0],hh[1],hh[2]).setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS).setDensity(Math.max(300,e.mass/(8*e.h[0]*e.h[1]*e.h[2]))).setFriction(.7).setRestitution(.05),b);
  // What it was resting on or pinned by when it lost its support (the server found that not enough to hold
  // it: a floor only cantilevered from its neighbour, a wall it was only touching) does not hold it here
  // either: it breaks through those for the first moment, then collides normally.
  const through=new Set();
  for(const o of D.S.els){if(o===e||!D.state.alive[o.id])continue;const c=D.colliders.get(o.id);if(!c)continue;
   if(Math.abs(o.c[0]-e.c[0])<o.h[0]+e.h[0]+.05&&Math.abs(o.c[1]-e.c[1])<o.h[1]+e.h[1]+.05&&Math.abs(o.c[2]-e.c[2])<o.h[2]+e.h[2]+.05)through.add(c.handle);}
  const p={piece:true,body:b,group:g,D,e,evId,speed:0,age:0,through};passing.set(col.handle,p);
  bodies.push(p);
 }
 function shatter(p){
  const t=p.body.translation(),r=p.body.rotation(),lv=p.body.linvel();
  scene.remove(p.group);for(const m of p.group.children)m.geometry.dispose();
  for(const [h,q] of passing)if(q===p)passing.delete(h);
  phys.removeRigidBody(p.body);bodies.splice(bodies.indexOf(p),1);shattered++;
  // Fragments where the piece lies now, in its orientation: burst() places them through the building's
  // matrix, so stand the piece's own matrix in for it, with the element centred on it.
  const D=p.D,e=p.e,saved=D.root.matrixWorld.clone();
  D.root.matrixWorld.compose(new THREE.Vector3(t.x,t.y,t.z),new THREE.Quaternion(r.x,r.y,r.z,r.w),new THREE.Vector3(1,1,1));
  burst(D,{...e,c:[0,0,0]},[lv.x*.35,Math.max(1,-lv.y*.15),lv.z*.35],5,p.evId,Math.max(6,Math.min(22,Math.round(e.mass/900))));
  D.root.matrixWorld.copy(saved);
 }

 // ------------------------------------------------------------ glass
 function breakGlass(D,id,blast){
  const e=D.S.els[id];if(!D.state.glass[id])return;D.state.glass[id]=0;
  const pos=[];D.reg.asset.parts.forEach((part,pi)=>{const g=part.geometry,p=g.attributes.position.array,idx=triIndex(g);for(const t of D.per[id][pi].glass){
   const a=idx[t*3],b=idx[t*3+1],c=idx[t*3+2],area=new THREE.Vector3(p[b*3]-p[a*3],p[b*3+1]-p[a*3+1],p[b*3+2]-p[a*3+2]).cross(new THREE.Vector3(p[c*3]-p[a*3],p[c*3+1]-p[a*3+1],p[c*3+2]-p[a*3+2])).length()/2;
   const n=Math.min(14,Math.round(area*9));for(let k=0;k<n;k++){let u=hash01(t*13+k,id),w=hash01(t*7+k,id+3);if(u+w>1){u=1-u;w=1-w;}
    pos.push([p[a*3]+(p[b*3]-p[a*3])*u+(p[c*3]-p[a*3])*w,p[a*3+1]+(p[b*3+1]-p[a*3+1])*u+(p[c*3+1]-p[a*3+1])*w,p[a*3+2]+(p[b*3+2]-p[a*3+2])*u+(p[c*3+2]-p[a*3+2])*w]);}}});
  for(const [x,y,z] of pos.slice(0,90)){
   const dx=x-blast.x,dy=y-blast.y,dz=z-blast.z,l=Math.hypot(dx,dy,dz)||1,sp=Math.min(45,4+240/(l+4));
   const [wx,wy,wz]=toWorld(D,x,y,z),[vx,vz]=dirWorld(D,dx/l*sp,dz/l*sp);
   if(shardList.length>=MAX_SHARDS)shardList.shift();
   shardList.push({x:wx,y:wy,z:wz,v:[vx+(Math.random()-.5)*3,dy/l*sp+Math.random()*2,vz+(Math.random()-.5)*3],r:[Math.random()*6,Math.random()*6,Math.random()*6],s:.06+Math.random()*.16,rest:false,D});
  }
 }

 // ------------------------------------------------------------ damage records
 function stateOf(D){return D.S.els.map(e=>D.state.alive[e.id]?(D.state.glass[e.id]?3:1):0).join('');}
 // Final state without motion: hide what is gone, heap rubble where it would have come down.
 function applyFinal(D,packed){
  if(D.packed===packed)return;
  const next=unpackState(D.S,packed);let gone=[];
  for(const e of D.S.els){if(D.state.alive[e.id]&&!next.alive[e.id])gone.push(e);}
  D.state.alive.set(next.alive);D.state.glass.set(next.glass);D.packed=packed;
  for(const e of gone)heap(D,e);
  rebuild(D);
 }
 function heap(D,e){
  const vol=8*e.h[0]*e.h[1]*e.h[2],n=Math.max(2,Math.min(14,Math.round(vol*1.2))),base=colorOf(D,e);
  for(let k=0;k<n;k++){const r=a=>hash01(e.id*41+k*3+a,a*5+7);
   const out=e.type===TYPE.wall?1+r(9)*3:0,lx=e.c[0]+(r(1)*2-1)*e.h[0]*1.3+(e.n?.[0]??0)*out,lz=e.c[2]+(r(3)*2-1)*e.h[2]*1.3+(e.n?.[1]??0)*out;
   const [x,,z]=toWorld(D,lx,0,lz),size=.3+r(4)*.9,tint=.8+.3*r(5);
   fragList.push({x,y:groundAt(x,z)+size*.3*(.5+r(6)),z,v:[0,0,0],size,c:base.map(c=>c*tint),rot:new THREE.Quaternion().setFromEuler(new THREE.Euler(r(7)*6,r(8)*6,r(2)*6)),spin:[0,0,0],body:null,rest:true,age:99});
  }
  if(fragList.length>MAX_FRAG)fragList.splice(0,fragList.length-MAX_FRAG);
 }
 function ensure(bid,asset){
  const D=built.get(bid)||setup(bid,asset);
  if(!D)pending.set(bid,{asset,...(pending.get(bid)||{})});
  return D;
 }
 // Crash records: play each building's damage on its timeline (or jump to the end if it is long over).
 const seen=new Set();
 function crashes(list,now=performance.now()){
  for(const ev of list||[]){
   if(seen.has(ev.id)||!ev.damage?.length)continue;seen.add(ev.id);
   const start=now-(ev.age||0),W=blastCharge(ev);
   for(const d of ev.damage){
    const D=ensure(d.bid,d.asset);if(!D){pending.set(d.bid,{asset:d.asset,state:d.state});continue;}
    const last=Math.max(.3,...d.stages.map(s=>s[0]))+3;
    if((ev.age||0)/1000>last||!phys){applyFinal(D,d.state);continue;}
    // the charge in the building frame
    const c=Math.cos(D.reg.angle),s=Math.sin(D.reg.angle),dx=ev.x-D.reg.x,dz=ev.z-D.reg.z;
    const blast={x:c*dx-s*dz,y:ev.y+.8-D.reg.y,z:s*dx+c*dz,W};
    D.busy++;
    const at=(t,fn)=>queue.push({time:start+t*1000,fn});
    // a blast that breaks a great deal shares the fragment budget out thinner
    const share=Math.min(1,70/Math.max(1,d.failed.length));
    const arrive=id=>{const e=D.S.els[id];return Math.hypot(e.c[0]-blast.x,e.c[1]-blast.y,e.c[2]-blast.z)/420;};
    for(const id of d.glass)at(arrive(id),()=>{breakGlass(D,id,blast);D.dirty=true;});
    for(const [id,ratio] of d.failed)at(arrive(id)+.01,()=>{
     if(!D.state.alive[id])return;const e=D.S.els[id];D.state.alive[id]=0;D.state.glass[id]=0;
     const dx=e.c[0]-blast.x,dy=e.c[1]-blast.y,dz=e.c[2]-blast.z,l=Math.hypot(dx,dy,dz)||1,sp=Math.min(48,7+17*Math.sqrt(Math.max(0,ratio-1)));
     const [vx,vz]=dirWorld(D,dx/l*sp,dz/l*sp);burst(D,e,[vx,dy/l*sp+3,vz],sp*.45,ev.id,null,share);D.dirty=true;});
    for(const [t,ids] of d.stages)at(t,()=>{for(const id of ids){if(!D.state.alive[id])continue;D.state.alive[id]=0;D.state.glass[id]=0;drop(D,D.S.els[id],ev.id);}D.dirty=true;});
    at(last,()=>{D.busy--;D.packed=d.state;});
   }
  }
 }
 // Damage snapshots: buildings damaged earlier or out of sight: final state.
 function snapshot(list){
  for(const d of list||[]){const D=built.get(d.bid);
   if(D){if(!D.busy)applyFinal(D,d.state);continue;}
   pending.set(d.bid,{asset:d.asset,state:d.state});
  }
 }
 // ------------------------------------------------------------ per frame
 let acc=0,last=performance.now(),retry=0,events=null; // (contact hooks only run when stepping with an event queue)
 function update(now=performance.now()){
  const dt=Math.min(.1,(now-last)/1000);last=now;
  // records for buildings whose tile was not loaded yet
  if(pending.size&&now>retry){retry=now+500;for(const [bid,p] of pending){if(!buildings.get(bid))continue;pending.delete(bid);const D=ensure(bid,p.asset);if(D&&p.state)applyFinal(D,p.state);}}
  queue.sort((a,b)=>a.time-b.time);
  while(queue.length&&queue[0].time<=now)queue.shift().fn();
  for(const D of built.values()){if(D.dirty){D.dirty=false;rebuild(D);}else if(phys&&!D.fixed)syncColliders(D);}
  if(phys){
   acc+=dt;let n=0;
   while(acc>=STEP&&n<4){phys.step(events??=new R.EventQueue(true),hooks);events.clear();acc-=STEP;n++;
    for(const p of [...bodies])if(p.piece){
     const v=p.body.linvel(),sp=Math.hypot(v.x,v.y,v.z);p.age+=STEP;
     // a hard landing: the speed it lost in one step
     if(p.age>.15&&p.speed-sp>4.5)shatter(p);else p.speed=sp;
     if(p.age>14||p.age>3&&sp<.05)shatter(p);
    }}
   if(n===4)acc=0;
  }
  // bodies → meshes
  for(const p of bodies)if(p.piece){const t=p.body.translation(),r=p.body.rotation();p.group.position.set(t.x,t.y,t.z);p.group.quaternion.set(r.x,r.y,r.z,r.w);}
  let m=0;
  for(let i=fragList.length-1;i>=0;i--){const f=fragList[i];
   if(f.body){const t=f.body.translation(),r=f.body.rotation();f.x=t.x;f.y=t.y;f.z=t.z;f.rot.set(r.x,r.y,r.z,r.w);f.age+=dt;
    if(f.body.isSleeping()||f.age>20){phys.removeRigidBody(f.body);bodies.splice(bodies.indexOf(f),1);f.body=null;f.rest=true;}}
   else if(!f.rest){f.age+=dt;f.v[1]-=9.81*dt;f.x+=f.v[0]*dt;f.y+=f.v[1]*dt;f.z+=f.v[2]*dt;const g=groundAt(f.x,f.z)+f.size*.25;
    if(f.y<g){f.y=g;if(Math.abs(f.v[1])<2){f.rest=true;}else{f.v[1]*=-.25;f.v[0]*=.5;f.v[2]*=.5;}}}
  }
  for(const f of fragList){if(m>=MAX_FRAG)break;dummy.position.set(f.x,f.y,f.z);dummy.quaternion.copy(f.rot);dummy.scale.set(f.size,f.size,f.size);dummy.updateMatrix();frags.setMatrixAt(m,dummy.matrix);col.setRGB(f.c[0],f.c[1],f.c[2]);frags.setColorAt(m,col);m++;}
  frags.count=m;frags.instanceMatrix.needsUpdate=true;if(frags.instanceColor)frags.instanceColor.needsUpdate=true;frags.visible=m>0;
  let s=0;
  for(const g of shardList){
   if(!g.rest){g.v[1]-=9.81*dt;const drag=Math.exp(-.6*dt);g.v[0]*=drag;g.v[2]*=drag;g.x+=g.v[0]*dt;g.y+=g.v[1]*dt;g.z+=g.v[2]*dt;g.r[0]+=dt*9;g.r[1]+=dt*7;
    const floor=floorUnder(g);if(g.y<floor){g.y=floor+.01;g.rest=true;g.r[0]=Math.PI/2+(g.r[0]%.4);}}
   dummy.position.set(g.x,g.y,g.z);dummy.rotation.set(g.r[0],g.r[1],g.r[2]);dummy.scale.setScalar(g.s);dummy.updateMatrix();shards.setMatrixAt(s++,dummy.matrix);
  }
  shards.count=s;shards.instanceMatrix.needsUpdate=true;shards.visible=s>0;
 }
 // Floor under a shard: an intact floor of its building if it is inside, else the ground.
 function floorUnder(g){
  const D=g.D,gr=groundAt(g.x,g.z);if(!D)return gr;
  v3.set(g.x,g.y,g.z);D.root.worldToLocal(v3);const S=D.S,m=S.main;
  if(Math.abs(v3.x-m.x)>m.w/2||Math.abs(v3.z-m.z)>m.d/2)return gr;
  const i=Math.floor((v3.x-S.x0)/S.sx),j=Math.floor((v3.z-S.z0)/S.sz);
  for(let k=Math.min(S.nf,Math.floor((v3.y-S.y0)/S.fh));k>=1;k--){const id=S.index.get(`s:${i}:${j}:${k}`);if(id!==undefined&&D.state.alive[id])return D.reg.y+S.y0+k*S.fh;}
  return Math.max(gr,D.reg.y+S.y0);
 }
 return {crashes,snapshot,update,get count(){return built.size;},debug:()=>({pieces:bodies.filter(b=>b.piece).length,shattered,buildings:built.size,bodies:bodies.length,fragments:fragList.length,shards:shardList.length,pending:pending.size,physics:!!phys})};
}
