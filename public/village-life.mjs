import {approach} from './street-art.mjs';
// Street-level detail of a settlement for near tiles: fences and gates, concrete utility poles with
// sagging wires and service drops, street lamps, yellow above-ground gas pipes with arches over the
// gates and risers to each house, wells and woodpiles, plus placements for small props.
// Pure geometry data (no Three.js): batches of positions/normals/uvs/colours by material key.
// Generic, fictional; follows the common post-war pattern of villages in Ukraine and its neighbours.
import {nearGroundHeight,footingHeights,hash,apartmentFront} from './countryside-layout.mjs';
import {isHomestead,SETTLEMENT_BY_ID} from './settlement-catalog.mjs';
import {BUILDING_ASSETS} from './building-assets.mjs';
import {makeClaims,rect,circle,segment,SOLID} from './placement.mjs';

const linear=hex=>[(hex>>16)&255,(hex>>8)&255,hex&255].map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;});
export const LIFE_MATERIALS=Object.freeze(['picket','sheet','chain','metal','concrete','wood','wire','lamp','slab','paver','pv-paver','pv-asphalt','pv-concrete','pv-sand','pv-litter','pv-dirt','pv-road','mural']);
// Ground patches (pv-*): the vertex colour is [tint, signed distance to a soft edge packed as d/3+.5, seed].
// pv-road takes the street surface of its tile (countryside-props), so drives and spurs continue the street.
export const PATCH_MATERIALS=Object.freeze(['pv-paver','pv-asphalt','pv-concrete','pv-sand','pv-litter','pv-dirt','pv-road']);
// Street furniture modelled in Blender (scripts/blender/street-props.py → village-kit/props.glb), placed as props.
export const PROP_KINDS=Object.freeze(['bench','bench-plain','urn','bins','swing','slide','carousel','climber','sandbox','bars','garage-a','garage-b','garage-c','busstop','memorial','well','lamp-arm','lamppost','branch-a','branch-b','stump','mailbox-a','mailbox-b','mailbox-c','kiosk','goal','hoop','domino']);
// Texture tile sizes in metres (u along, v up) used by the materials' maps.
export const LIFE_TILES=Object.freeze({mural:[1,1],'pv-dirt':[2.5,2.5],'pv-road':[3,3],'pv-paver':[3,3],'pv-asphalt':[4,4],'pv-concrete':[2,2],'pv-sand':[2.5,2.5],'pv-litter':[3,3],slab:[2.2,2.2],paver:[3,3],picket:[1,1.5],sheet:[1.15,2],chain:[.5,.5],wood:[2,1.5],concrete:[2,2],metal:[1,1],wire:[1,1]});
const PICKET_PAINT=[0x4f7a45,0x3f6a96,0x8a5a36,0xb9b3a4,0x9a4535,0xe0dccd,0x5c8f8a,0xc2b07a];
const SHEET_PAINT=[0x6e4330,0x35603f,0x35577f,0x7c3128,0xa3a8a6,0x5b5d5f];
const GAS=0xd8b21e;

// Geometry kit shared by the worker (street life) and the main thread (house connections).
// areas (optional): receives [x,z,w,d,yaw,kind] of every ground patch, for the walking grass.
const sub3=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],add3=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],scale3=(a,s)=>[a[0]*s,a[1]*s,a[2]*s],dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm3=a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l];};
export function makeKit(world,areas=null){
 const B={},ground=(x,z)=>nearGroundHeight(world,x,z,0);
 // Growable typed arrays per material (plain array pushes were the main cost).
 const batch=k=>B[k]??={n:0,cap:0,position:null,normal:null,uv:null,color:null};
 function reserve(t,add){if(t.n+add<=t.cap)return;const cap=Math.max(1024,(t.n+add)*2),grow=(a,w)=>{const b=new Float32Array(cap*w);if(a)b.set(a.subarray(0,t.n*w));return b;};t.position=grow(t.position,3);t.normal=grow(t.normal,3);t.uv=grow(t.uv,2);t.color=grow(t.color,3);t.cap=cap;}
 function tri(k,a,b,c,n,ua,ub,uc,col,cols=null){
  // On opposite sides of a street the winding of a ribbon reverses. Match the declared normal (single-sided
  // materials show only front faces).
  {
   const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
   if((y*w-z*v)*n[0]+(z*u-x*w)*n[1]+(x*v-y*u)*n[2]<0){
    [b,c]=[c,b];[ub,uc]=[uc,ub];if(cols)cols=[cols[0],cols[2],cols[1]];
   }
  }
  const t=batch(k);reserve(t,3);const i=t.n,P=t.position,N=t.normal,U=t.uv,C=t.color;t.n+=3;
  let o=i*3;P[o]=a[0];P[o+1]=a[1];P[o+2]=a[2];P[o+3]=b[0];P[o+4]=b[1];P[o+5]=b[2];P[o+6]=c[0];P[o+7]=c[1];P[o+8]=c[2];
  for(let j=0;j<9;j+=3){const q=cols?cols[j/3]:col;N[o+j]=n[0];N[o+j+1]=n[1];N[o+j+2]=n[2];C[o+j]=q[0];C[o+j+1]=q[1];C[o+j+2]=q[2];}
  o=i*2;U[o]=ua[0];U[o+1]=ua[1];U[o+2]=ub[0];U[o+3]=ub[1];U[o+4]=uc[0];U[o+5]=uc[1];
 }
 function quad(k,a,b,c,d,n,ua,ub,uc,ud,col){tri(k,a,b,c,n,ua,ub,uc,col);tri(k,a,c,d,n,ua,uc,ud,col);}
 // Triangle with a normal per vertex (smooth tubes); winding follows their mean.
 function triN(k,a,b,c,na,nb,nc,ua,ub,uc,col){
  const m=[na[0]+nb[0]+nc[0],na[1]+nb[1]+nc[1],na[2]+nb[2]+nc[2]],x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
  if((y*w-z*v)*m[0]+(z*u-x*w)*m[1]+(x*v-y*u)*m[2]<0){[b,c]=[c,b];[nb,nc]=[nc,nb];[ub,uc]=[uc,ub];}
  const t=batch(k);reserve(t,3);const i=t.n,P=t.position,N=t.normal,U=t.uv,C=t.color;t.n+=3;
  let o=i*3;for(const [p,n] of [[a,na],[b,nb],[c,nc]]){P[o]=p[0];P[o+1]=p[1];P[o+2]=p[2];N[o]=n[0];N[o+1]=n[1];N[o+2]=n[2];C[o]=col[0];C[o+1]=col[1];C[o+2]=col[2];o+=3;}
  o=i*2;U[o]=ua[0];U[o+1]=ua[1];U[o+2]=ub[0];U[o+3]=ub[1];U[o+4]=uc[0];U[o+5]=uc[1];
 }
 // Swept tube along a polyline. R>0 rounds every corner into a bend of that radius (pipe elbows); frames
 // are carried along (parallel transport) so rings never twist; smooth normals; caps optional.
 function sweep(k,pts,r,hex,sides=10,{R=0,seg=6,caps=false,uvScale=1}={}){
  let path=pts;
  if(R>0&&pts.length>2){path=[pts[0]];
   for(let i=1;i<pts.length-1;i++){const A=pts[i-1],Bq=pts[i],C=pts[i+1],d1=norm3(sub3(Bq,A)),d2=norm3(sub3(C,Bq)),cs=Math.max(-1,Math.min(1,dot3(d1,d2))),th=Math.acos(cs);
    if(th<.03){path.push(Bq);continue;}
    const t=Math.min(R*Math.tan(th/2),Math.hypot(...sub3(Bq,A))*.48,Math.hypot(...sub3(C,Bq))*.48),P1=add3(Bq,scale3(d1,-t)),P2=add3(Bq,scale3(d2,t)),n=Math.max(2,Math.ceil(seg*th/1.57));
    for(let j=0;j<=n;j++){const q=j/n,w0=(1-q)*(1-q),w1=2*q*(1-q),w2=q*q;path.push([P1[0]*w0+Bq[0]*w1+P2[0]*w2,P1[1]*w0+Bq[1]*w1+P2[1]*w2,P1[2]*w0+Bq[2]*w1+P2[2]*w2]);}}
   path.push(pts[pts.length-1]);}
  const n=path.length;if(n<2)return;const col=linear(hex),T=[];
  for(let i=0;i<n;i++){const a=path[Math.max(0,i-1)],b=path[Math.min(n-1,i+1)];T.push(norm3(sub3(b,a)));}
  let nrm=Math.abs(T[0][1])<.9?norm3(cross3(T[0],[0,1,0])):norm3(cross3(T[0],[1,0,0]));
  const rings=[];let dist=0;
  for(let i=0;i<n;i++){if(i>0){nrm=norm3(sub3(nrm,scale3(T[i],dot3(T[i],nrm))));dist+=Math.hypot(...sub3(path[i],path[i-1]));}
   const bn=cross3(T[i],nrm),ring=[];for(let j=0;j<=sides;j++){const a=j/sides*Math.PI*2,d=add3(scale3(nrm,Math.cos(a)),scale3(bn,Math.sin(a)));ring.push([add3(path[i],scale3(d,r)),d]);}rings.push([ring,dist]);}
  for(let i=0;i<n-1;i++){const [ra,va]=rings[i],[rb,vb]=rings[i+1];
   for(let j=0;j<sides;j++){const u0=j/sides*uvScale,u1=(j+1)/sides*uvScale;
    triN(k,ra[j][0],ra[j+1][0],rb[j+1][0],ra[j][1],ra[j+1][1],rb[j+1][1],[u0,va],[u1,va],[u1,vb],col);
    triN(k,ra[j][0],rb[j+1][0],rb[j][0],ra[j][1],rb[j+1][1],rb[j][1],[u0,va],[u1,vb],[u0,vb],col);}}
  if(caps)for(const [i,sg] of [[0,-1],[n-1,1]]){const c=path[i],ring=rings[i][0],nn=scale3(T[i],sg);for(let j=0;j<sides;j++)tri(k,c,ring[j][0],ring[j+1][0],nn,[.5,.5],[.5,.5],[.5,.5],col);}
 }
 const tile=k=>LIFE_TILES[k]||[1,1];
 // Box with yaw (rotation about y, like Object3D.rotation.y), base at y; metric UVs.
 function box(k,x,y,z,w,h,d,yaw,hex){
  const c=Math.cos(yaw),s=Math.sin(yaw),col=linear(hex),[tu,tv]=tile(k);
  const P=(lx,ly,lz)=>[x+c*lx+s*lz,y+ly,z-s*lx+c*lz],N=(nx,ny,nz)=>[c*nx+s*nz,ny,-s*nx+c*nz];
  const X=w/2,Z=d/2;
  const faces=[[[-X,0,Z],[X,0,Z],[X,h,Z],[-X,h,Z],[0,0,1],w,h],[[X,0,-Z],[-X,0,-Z],[-X,h,-Z],[X,h,-Z],[0,0,-1],w,h],
   [[X,0,Z],[X,0,-Z],[X,h,-Z],[X,h,Z],[1,0,0],d,h],[[-X,0,-Z],[-X,0,Z],[-X,h,Z],[-X,h,-Z],[-1,0,0],d,h],
   [[-X,h,Z],[X,h,Z],[X,h,-Z],[-X,h,-Z],[0,1,0],w,d],[[-X,0,-Z],[X,0,-Z],[X,0,Z],[-X,0,Z],[0,-1,0],w,d]];
  for(const [a,b,cc,dd,n,fw,fh] of faces)quad(k,P(...a),P(...b),P(...cc),P(...dd),N(...n),[0,0],[fw/tu,0],[fw/tu,fh/tv],[0,fh/tv],col);
 }
 // Open tube between two points (pipes, wires, poles).
 function tube(k,p,q,r,hex,sides=6,r2=r,caps=false){
  const d=[q[0]-p[0],q[1]-p[1],q[2]-p[2]],len=Math.hypot(...d);if(len<1e-4)return;const a=d.map(x=>x/len);
  const ref=Math.abs(a[1])<.9?[0,1,0]:[1,0,0];
  let u=[a[1]*ref[2]-a[2]*ref[1],a[2]*ref[0]-a[0]*ref[2],a[0]*ref[1]-a[1]*ref[0]];const ul=Math.hypot(...u);u=u.map(x=>x/ul);
  const w=[a[1]*u[2]-a[2]*u[1],a[2]*u[0]-a[0]*u[2],a[0]*u[1]-a[1]*u[0]],col=linear(hex);
  for(let i=0;i<sides;i++){
   const t0=i/sides*Math.PI*2,t1=(i+1)/sides*Math.PI*2,n0=u.map((x,j)=>Math.cos(t0)*x+Math.sin(t0)*w[j]),n1=u.map((x,j)=>Math.cos(t1)*x+Math.sin(t1)*w[j]);
   const A=p.map((x,j)=>x+n0[j]*r),Bp=p.map((x,j)=>x+n1[j]*r),C=q.map((x,j)=>x+n1[j]*r2),D=q.map((x,j)=>x+n0[j]*r2),nm=n0.map((x,j)=>(x+n1[j])/2);
   if(sides>=6){triN(k,A,Bp,C,n0,n1,n1,[i/sides,0],[(i+1)/sides,0],[(i+1)/sides,len],col);triN(k,A,C,D,n0,n1,n0,[i/sides,0],[(i+1)/sides,len],[i/sides,len],col);}
   else quad(k,A,Bp,C,D,nm,[i/sides,0],[(i+1)/sides,0],[(i+1)/sides,len],[i/sides,len],col);void nm;
   if(caps){const na=a.map(x=>-x);tri(k,p,Bp,A,na,[.5,.5],[.5,.5],[.5,.5],col);tri(k,q,D,C,a,[.5,.5],[.5,.5],[.5,.5],col);}
  }
 }
 // Ground patch on a ~1 m grid that follows the terrain; local -z is the front edge. soft: which edges
 // [front, +x, back, -x] break up into soil (the grid runs `margin` beyond them; the shader cuts the edge).
 function patch(k,cx,cz,w,d,yaw,{soft=[1,1,1,1],margin=.7,lift=.03,tint=1,seed=0,step=1.1,round=false,ring=null,mound=0,wear=0}={}){
  const c=Math.cos(yaw),s=Math.sin(yaw),t=batch(k),[tu,tv]=tile(k);
  const x0=-w/2-(soft[3]?margin:0),x1=w/2+(soft[1]?margin:0),z0=-d/2-(soft[0]?margin:0),z1=d/2+(soft[2]?margin:0);
  const nx=Math.max(1,Math.ceil((x1-x0)/step)),nz=Math.max(1,Math.ceil((z1-z0)/step)),cols=nx+1,V=[];
  // ring: {w,d} of an inner rectangle the patch surrounds (building aprons): the soft edge is `ring.wide` out.
  const edge=round?(lx,lz)=>Math.min(w,d)/2-Math.hypot(lx,lz):ring?(lx,lz)=>ring.wide-Math.hypot(Math.max(0,Math.abs(lx)-ring.w/2),Math.max(0,Math.abs(lz)-ring.d/2)):(lx,lz)=>Math.min(soft[0]?lz+d/2:3,soft[2]?d/2-lz:3,soft[3]?lx+w/2:3,soft[1]?w/2-lx:3);
  if(areas)areas.push(cx,cz,w,d,yaw,round?(k==='pv-litter'?1:2):0);
  // A small root flare and the raised lips of worn footpaths. Displacements
  // vanish before the footprint ends. Keep the main terrain and roads intact.
  const relief=(x,z)=>{
   if(mound)return mound*Math.max(0,1-(x*x+z*z)/((w*.46)**2))**3;
   const u=Math.abs(x)*2/w,v=Math.abs(z)*2/d;
   return wear*Math.max(0,1-((u-.75)/.51)**2)*Math.max(0,1-v**4);
  };
  const hidden=ring?(lx,lz)=>Math.abs(lx)<ring.w/2-.6&&Math.abs(lz)<ring.d/2-.6:()=>false;
  for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
   const lx=x0+(x1-x0)*i/nx,lz=z0+(z1-z0)*j/nz,x=cx+c*lx+s*lz,z=cz-s*lx+c*lz,y=ground(x,z);
   let gx=ground(x+.5,z)-ground(x-.5,z),gz=ground(x,z+.5)-ground(x,z-.5);
   if(mound||wear){
    const dx=(relief(lx+.05,lz)-relief(lx-.05,lz))*10,dz=(relief(lx,lz+.05)-relief(lx,lz-.05))*10;
    gx+=c*dx+s*dz;gz+=c*dz-s*dx;
   }
   const l=Math.hypot(gx,1,gz);
   V.push([[x,y+lift+(mound||wear?relief(lx,lz):0),z],[-gx/l,1/l,-gz/l],[x/tu,z/tv],[tint,Math.max(0,Math.min(1,edge(lx,lz)/3+.5)),seed]]);
  }
  const put=v=>{reserve(t,1);const i=t.n++;t.position.set(v[0],i*3);t.normal.set(v[1],i*3);t.uv.set(v[2],i*2);t.color.set(v[3],i*3);};
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const lx=x0+(x1-x0)*(i+.5)/nx,lz=z0+(z1-z0)*(j+.5)/nz;if(hidden(lx,lz))continue;const a=V[j*cols+i],b=V[(j+1)*cols+i],cc=V[j*cols+i+1],dd=V[(j+1)*cols+i+1];put(a);put(b);put(cc);put(b);put(dd);put(cc);}
 }
 // Kerb stones (1 m, 15 cm wide, top `h` above the ground) along a line, each following the ground. gaps:
 // [[from,to]] metres along the line left open (lowered for a path). Toward every free end (and gap) the
 // stones ramp down to the ground over a metre, unless ramp is false.
 function kerb(ax,az,bx,bz,{h=.13,w=.15,gaps=[],ramp=true}={}){
  const len=Math.hypot(bx-ax,bz-az);if(len<.3)return;const n=Math.ceil(len/1),ux=(bx-ax)/len,uz=(bz-az)/len,px=-uz*w/2,pz=ux*w/2;
  const open=t=>gaps.some(([g0,g1])=>t>g0&&t<g1),ends=[...(ramp?[0,len]:[]),...gaps.flat()];
  const hh=t=>{if(!ends.length)return h;const dmin=Math.min(...ends.map(e=>Math.abs(t-e)));const f=Math.min(1,dmin/1.1);return .02+(h-.02)*f*f*(3-2*f);};
  for(let i=0;i<n;i++){const t0=i*len/n+.006,t1=(i+1)*len/n-.006;if(open((t0+t1)/2))continue;
   const x0=ax+ux*t0,z0=az+uz*t0,x1=ax+ux*t1,z1=az+uz*t1,g0=ground(x0,z0),g1=ground(x1,z1),lo=Math.min(g0,g1)-.12,h0=hh(t0),h1=hh(t1);
   const col=linear(0xc9c5bb).map(v=>v*(.86+.16*hash(Math.round(x0*3),Math.round(z0*3),77))),T=(x,z,g,sx,hk)=>[x+px*sx,g+hk,z+pz*sx],B=(x,z,sx)=>[x+px*sx,lo,z+pz*sx];
   quad('concrete',T(x0,z0,g0,1,h0),T(x1,z1,g1,1,h1),T(x1,z1,g1,-1,h1),T(x0,z0,g0,-1,h0),[0,1,0],[0,0],[.5,0],[.5,.08],[0,.08],col);
   for(const sx of [1,-1])quad('concrete',B(x0,z0,sx),B(x1,z1,sx),T(x1,z1,g1,sx,h1),T(x0,z0,g0,sx,h0),[px*sx/(w/2),0,pz*sx/(w/2)],[0,0],[.5,0],[.5,.1],[0,.1],col);
   for(const [x,z,g,sg,hk] of [[x0,z0,g0,-1,h0],[x1,z1,g1,1,h1]])quad('concrete',B(x,z,1),B(x,z,-1),T(x,z,g,-1,hk),T(x,z,g,1,hk),[ux*sg,0,uz*sg],[0,0],[.08,0],[.08,.1],[0,.1],col);
  }
 }
 // Pavement strip: F(t,d) maps distance along (0..L) and across (0 at the kerb line, wid at the back) to the
 // ground plane. Slabs with a kerb toward the road and a skirt at the back; free ends ramp down to the ground
 // (slab and kerb together) over ~1.8 m. Returns the pieces' outlines for claims.
 function pavementStrip(F,L,wid,{rampA=true,rampB=true}={}){
  const out=[],f=t=>{const r=Math.min(rampA?t/1.8:1,rampB?(L-t)/1.8:1,1);const k=Math.max(0,r);return k*k*(3-2*k);};
  const P=(t,d,h)=>{const q=F(t,d);return [q.x,ground(q.x,q.z)+h,q.z];},kc=[.78,.76,.72],col=[1,1,1];
  // Short chords follow curved pavements without blocking an entire street
  // with one large rectangle, or testing every 60 cm ramp in the grass pass.
  if(areas){
   for(let t=0;t<L;t+=8){
    const a=F(t,wid/2-.08),b=F(Math.min(L,t+8),wid/2-.08);
    areas.push((a.x+b.x)*.5,(a.z+b.z)*.5,Math.hypot(b.x-a.x,b.z-a.z)+.22,
     wid+.36,-Math.atan2(b.z-a.z,b.x-a.x),0);
   }
  }
  const origin=F(0,0),seed=hash(Math.round(origin.x),Math.round(origin.z),173);
  const courses=Math.max(2,Math.round(wid/.71)),paving=[courses,wid/courses,seed];
  const stone=[0,L/Math.max(1,Math.round(L)),seed];
  const cuts=[0];for(let t=0;t<L-.01;){const near=(rampA&&t<2)||(rampB&&t>L-2.2);t=Math.min(L,t+(near?.6:2));cuts.push(t);}
  for(let i=0;i<cuts.length-1;i++){
   const ta=cuts[i],tb=cuts[i+1],sa=.015+.065*f(ta),sb=.015+.065*f(tb),ka=.02+.14*f(ta),kb=.02+.14*f(tb);
   const a=P(ta,0,sa),b=P(tb,0,sb),c=P(tb,wid,sb-.01),dd=P(ta,wid,sa-.01),A=F(ta,0),B=F(tb,wid);
   const k0=P(ta,-.16,ka),k1=P(tb,-.16,kb),t0=P(ta,0,ka),t1=P(tb,0,kb),f0=P(ta,-.16,-.06),f1=P(tb,-.16,-.06);
   const nx=(k0[0]-t0[0])/.16,nz=(k0[2]-t0[2])/.16;
   if(areas){
    // Only the walking mesh needs the inside face of the raised kerb.
    const slab=(p,q,r,t,normal,h,meta)=>{
     const repeat=meta[1]*4;
     quad('slab',p,q,r,t,normal,[ta/repeat,0],[tb/repeat,0],[tb/repeat,h/repeat],[ta/repeat,h/repeat],meta);
    };
    slab(a,b,c,dd,[0,1,0],wid,paving);
    slab(k0,k1,t1,t0,[0,1,0],.16,stone);
    slab(f0,f1,k1,k0,[nx,0,nz],.22,stone);
    slab(a,b,t1,t0,[-nx,0,-nz],.08,stone);
   }else{
    quad('slab',a,b,c,dd,[0,1,0],[A.x/2.2,A.z/2.2],[F(tb,0).x/2.2,F(tb,0).z/2.2],[B.x/2.2,B.z/2.2],[F(ta,wid).x/2.2,F(ta,wid).z/2.2],col);
    quad('concrete',k0,k1,t1,t0,[0,1,0],[0,0],[(tb-ta)/2,0],[(tb-ta)/2,.08],[0,.08],kc);
    quad('concrete',f0,f1,k1,k0,[nx,0,nz],[0,0],[(tb-ta)/2,0],[(tb-ta)/2,.11],[0,.11],kc);
   }
   {const g0=P(ta,wid,-.06),g1=P(tb,wid,-.06);quad('concrete',g0,g1,c,dd,[-nx,0,-nz],[0,0],[(tb-ta)/2,0],[(tb-ta)/2,.06],[0,.06],kc);}
   out.push([ta,tb]);
  }
  return out;
 }
 // Sagging cable between two points (parabolic approximation of a catenary).
 // Slightly thicker than real conductors: thinner ones break into dashes at a distance without MSAA.
 function cable(p,q,sag,r=.018,hex=0x23211f,segments=8){
  let prev=p;for(let i=1;i<=segments;i++){const t=i/segments,pt=[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t-4*sag*t*(1-t),p[2]+(q[2]-p[2])*t];tube('wire',prev,pt,r,hex,3);prev=pt;}
 }
 // Fence panel along the ground between two points, split into short pieces that follow the terrain.
 function panel(k,ax,az,bx,bz,height,hex,{lift=.04,u0=0}={}){
  const len=Math.hypot(bx-ax,bz-az);if(len<.05)return u0;const n=Math.max(1,Math.ceil(len/2.5)),nx=-(bz-az)/len,nz=(bx-ax)/len,col=linear(hex),[tu,tv]=tile(k);
  let px=ax,pz=az,py=ground(ax,az)+lift,u=u0;
  for(let i=1;i<=n;i++){const t=i/n,x=ax+(bx-ax)*t,z=az+(bz-az)*t,y=ground(x,z)+lift,du=len/n;
   quad(k,[px,py,pz],[x,y,z],[x,y+height,z],[px,py+height,pz],[nx,0,nz],[u/tu,0],[(u+du)/tu,0],[(u+du)/tu,height/tv],[u/tu,height/tv],col);
   px=x;pz=z;py=y;u+=du;}
  return u;
 }
 function finish(){for(const t of Object.values(B)){t.position=t.position.slice(0,t.n*3);t.normal=t.normal.slice(0,t.n*3);t.uv=t.uv.slice(0,t.n*2);t.color=t.color.slice(0,t.n*3);delete t.cap;}return B;}
 // Vertex counts per material so far (to record which vertices belong to what).
 const counts=()=>{const o={};for(const k in B)o[k]=B[k].n;return o;};
 const since=(before,tag,out)=>{for(const k in B){const n0=before[k]||0;if(B[k].n>n0)out.push([tag,k,n0,B[k].n-n0]);}};
 return {B,ground,tile,tri,quad,box,tube,sweep,cable,panel,patch,kerb,pavementStrip,finish,counts,since};
}

export function villageLife(world,v,opts={}){
 const seed=world.seed,props=[],attached=[],areas=opts.walk?[]:null,K=makeKit(world,areas),{ground,tile,tri,quad,box,tube,sweep,cable,panel,patch,kerb,pavementStrip}=K;
 const uvOf=(x,z)=>{const lx=x-v.x,lz=z-v.z,u=lx*v.co+lz*v.si;return {u,w:-lx*v.si+lz*v.co-v.curve(u)};};
 // Steelwork helpers (heating mains, gas portals).
 const STEEL=0x59605f,CLAD=0xa9aca8,WOOL=0x7d6a52,BAND=0x8c908c,CONC=0xa8a397;
 // Box between two points (beams and bars): w across (horizontal), h vertical-ish.
 const beam=(a,b,w,h,hex,k='metal')=>{const dx=b[0]-a[0],dz=b[2]-a[2],L=Math.hypot(dx,dz);if(L<.01)return;const yaw=-Math.atan2(dz,dx);
  box(k,(a[0]+b[0])/2,Math.min(a[1],b[1])-h/2,(a[2]+b[2])/2,L,Math.abs(b[1]-a[1])+h,w,yaw,hex);};
 // H-section column from y0 to y1 (flanges across `yaw`), with a base plate, anchor bolts and a cap plate.
 const hcol=(x,y0,z,y1,yaw,sz=.22,hex=STEEL,bolts=true)=>{const c=Math.cos(yaw),sn=Math.sin(yaw),off=(l)=>[x+c*l,z-sn*l];
  for(const sg of [-1,1]){const [fx,fz]=off(sg*sz/2);box('metal',fx,y0,fz,.018,y1-y0,sz,yaw,hex);}box('metal',x,y0,z,sz-.03,y1-y0,.012,yaw,hex);
  box('metal',x,y0-.02,z,sz+.16,.025,sz+.16,yaw,hex);box('metal',x,y1,z,sz+.04,.02,sz+.04,yaw,hex);
  if(bolts)for(const [bx,bz] of [[-1,-1],[1,-1],[1,1],[-1,1]]){const q=[x+c*bx*(sz/2+.05)+sn*bz*(sz/2+.05),z-sn*bx*(sz/2+.05)+c*bz*(sz/2+.05)];box('metal',q[0],y0,q[1],.025,.05,.025,yaw,0x3d4140);}};
 // Concrete pedestal with a chamfered top.
 const pedestal=(x,y,z,w,d,h,yaw)=>{box('concrete',x,y-.25,z,w,h+.25-.06,d,yaw,CONC);box('concrete',x,y+h-.06,z,w-.08,.06,d-.08,yaw,CONC);};
 const H=(a,b,k)=>hash(Math.round(a*7.31),Math.round(b*3.17),seed+k);
 // Weeds near the camera: [x,y,z,rotation,scale,type] (0 nettle, 1 weed, 2 dandelion, 3 tall shrub).
 const weeds=[];const weed=(x,z,r,type,scale)=>weeds.push(x,ground(x,z)-.03,z,r*6.283,scale,type);
 const at=(row,u,d,side)=>v.point(u,v.rowAt(row,u)+side*(row.width/2+d));
 const rowYaw=(row,u)=>{const a=v.point(u-1,v.rowAt(row,u-1)),b=v.point(u+1,v.rowAt(row,u+1));return -Math.atan2(b.z-a.z,b.x-a.x);};
 const occupied=(u,vv,r)=>v.homes.some(h=>Math.abs(h.u-u)<h.w/2+r&&Math.abs(h.v-vv)<h.d/2+r);
 const gasified=hash(Math.round(v.x),Math.round(v.z),seed+701)<.82,town=v.type==='town';
 // Per-lot connection data for the main thread: {lot index, pole service point, gas main}.
 const links=new Map(),link=lot=>{let l=links.get(lot);if(!l){l={lot:v.lots.indexOf(lot),pole:null,gas:null};links.set(lot,l);}return l;};

 // ---- Occupancy: what stands where (see placement.mjs). Fixed things first; movable ones fit around them. ----
 const claims=makeClaims(),later=[],walls=[]; // walls: extra walking obstacles (street furniture outlines)
 for(const row of v.rows)for(let u=row.start;u<row.end;u+=5){const ue=Math.min(row.end,u+5),um=(u+ue)/2,q=v.point(um,v.rowAt(row,um));claims.add('road',rect(q.x,q.z,ue-u+.6,row.width+.3,rowYaw(row,um)));}
 for(const c of v.crossSpans){const lo=c.lo-(c.lo<0?4:0),hi=c.hi+(c.hi>0?4:0);for(let w=lo;w<hi;w+=5){const a=v.point(c.u,w),b=v.point(c.u,Math.min(hi,w+5));claims.add('road',segment(a.x,a.z,b.x,b.z,5.4));}}
 const homeRects=h=>(h.rects||[[0,0,h.w,h.d]]).map(([x,z,w,d])=>{const c=Math.cos(h.angle),sn=Math.sin(h.angle);return rect(h.x+c*x+sn*z,h.z-sn*x+c*z,w,d,h.angle);});
 for(const h of v.homes)for(const sh of homeRects(h))claims.add('building',sh,h);
 for(const t of v.gardenTrees||[])claims.add('trunk',circle(t.x,t.z,.4));
 // Heating-main corridors (towns): poles and drives keep off; access roads may cross (the pipes arch over).
 for(const mn of v.mains||[]){const row=v.rows[mn.row];for(let u=mn.u0;u<mn.u1;u+=5){const ue=Math.min(mn.u1,u+5),a=at(row,u,mn.d,mn.side),b=at(row,ue,mn.d,mn.side);claims.add('corridor',segment(a.x,a.z,b.x,b.z,1.8));}}
 // Continue the Blender stairs down sloping forecourts. Mark these before
 // choosing positions for benches and cars so the route stays clear.
 if(opts.walk)for(const h of v.homes){
  for(let i=1;i<(h.rects?.length||0);i++){
   const f=approach(world,v,h,i);if(!f)continue;
   const {point,run,count,width,rise,top}=f;
   const mid=point(run*count/2);
   claims.add('fixture',rect(mid.x,mid.z,width,run*count,h.angle));
   for(let k=0;k<count;k++){
    const q=point((k+.5)*run),y=top-rise*k;
    const bottom=Math.min(y-.1,ground(q.x,q.z)-.46);
    box('concrete',q.x,bottom,q.z,width,y-bottom,run+.002,h.angle,0xd5d1c6);
    box('concrete',q.x,y-.033,q.z,width+.036,.034,run+.033,h.angle,0xf2efe6);
   }
  }
 }
 // Movable things: tested against everything solid; skipped when they do not fit.
 const fits=(shape,margin=.15,except=null)=>claims.free(shape,SOLID,{margin,except});
 const carShape=(x,z,yaw)=>rect(x,z,2.05,4.6,yaw); // length along the model's z

 // ---- Fences and gates of each homestead ----
 const gates=[];
 for(let li=0;li<v.rows.length;li++)for(const sideIndex of [0,1]){
  const row=v.rows[li],side=sideIndex?1:-1,group=v.lotGroups[li][sideIndex];
  for(let k=0;k<group.length;k++){
   const lot=group[k];if(!isHomestead(lot.kind)||lot.fence==null)continue;
   const r=H(lot.u,lot.v,11),villa=lot.kind==='villa',fd=lot.fence;
   const type=villa?'villa':r<.44?'picket':r<.8?'sheet':r<.9?'chain':'picket';
   const paint=type==='picket'?PICKET_PAINT[Math.floor(H(lot.u,lot.v,12)*PICKET_PAINT.length)]:type==='chain'?0x8d918f:SHEET_PAINT[Math.floor(H(lot.u,lot.v,13)*SHEET_PAINT.length)];
   const height=type==='picket'?1.3+.3*H(lot.u,lot.v,14):type==='chain'?1.5:1.85+.2*H(lot.u,lot.v,14);
   const key=type==='villa'||type==='sheet'?'sheet':type;
   const left=(lot.left??lot.u-lot.width/2)+.15,right=(lot.right??lot.u+lot.width/2)-.15,depth=Math.min(lot.depth-1,villa?(lot.houseBack??lot.setback+lot.houseDepth)+6:lot.yardDepth??lot.setback+lot.houseDepth+14);
   // Gate (double leaf, about 3.2 m) on the driveway and a wicket beside it.
   const gateHalf=1.6,wicketSide=H(lot.u,lot.v,15)<.5?-1:1,w0=lot.u+wicketSide*(gateHalf+.15),w1=w0+wicketSide*1.0;
   const gateA=lot.u-gateHalf,gateB=lot.u+gateHalf,lo=Math.min(gateA,w0,w1)-.12,hi=Math.max(gateB,w0,w1)+.12;
   const run=(u1,d1,u2,d2,kk=key,h=height,c=paint)=>{const n=Math.max(1,Math.ceil(Math.abs(u2-u1)/2.5));let uo=0;
    for(let i=0;i<n;i++){const a=at(row,u1+(u2-u1)*i/n,d1+(d2-d1)*i/n,side),b=at(row,u1+(u2-u1)*(i+1)/n,d1+(d2-d1)*(i+1)/n,side);claims.add('fence',segment(a.x,a.z,b.x,b.z,.14),lot);uo=panel(kk,a.x,a.z,b.x,b.z,h,c,{lift:kk==='picket'?.08:.03,u0:uo});}return uo;};
   const posts=(u1,d1,u2,d2,kk,h)=>{const len=Math.hypot(u2-u1,d2-d1),n=Math.max(1,Math.round(len/2.5));for(let i=0;i<=n;i++){const u=u1+(u2-u1)*i/n,d=d1+(d2-d1)*i/n,q=at(row,u,d,side),y=ground(q.x,q.z),yaw=rowYaw(row,u);
     if(kk==='picket'){box('wood',q.x,y-.1,q.z,.09,h+.2,.09,yaw,0x6e5a44);box('wood',q.x,y+h+.1,q.z,.13,.025,.13,yaw,0x5c4a38);}
     else if(kk==='villa'){box('concrete',q.x,y,q.z,.42,h+.25,.42,yaw,0x9b4f3c);box('concrete',q.x,y+h+.25,q.z,.5,.06,.5,yaw,0x8c8880);box('concrete',q.x,y+h+.31,q.z,.36,.05,.36,yaw,0x8c8880);}
     else{box('concrete',q.x,y-.06,q.z,.17,.1,.17,yaw,0x8d897f);box('metal',q.x,y,q.z,.06,h+.05,.06,yaw,0x55575a);box('metal',q.x,y+h+.05,q.z,.08,.012,.08,yaw,0x4a4c4d);}}};
   // Front: fence, gate leaves (slightly taller, with a gap), wicket.
   run(left,fd,lo,fd);run(hi,fd,right,fd);posts(left,fd,lo,fd,type,height);posts(hi,fd,right,fd,type,height);
   const gh=height+(type==='picket'?.1:0);
   run(gateA+.04,fd,lot.u-.02,fd,key,gh);run(lot.u+.02,fd,gateB-.04,fd,key,gh);
   if(opts.walk){
    // Wicket open towards the yard. Omit the leaf on a shallow frontage.
    const hinge=at(row,w1,fd,side),end=at(row,w1+wicketSide*.12,fd+.9,side);
    const clear=claims.free(segment(hinge.x,hinge.z,end.x,end.z,.18),['building','trunk']);
    if(clear)run(w1,fd,w1+wicketSide*.12,fd+.9,key,gh);
    const P=(u,y,d=fd-.04)=>{const q=at(row,u,d,side);return [q.x,ground(q.x,q.z)+y,q.z];};
    const metal=0x414444;
    for(const sign of [-1,1]){
     const edge=lot.u+sign*1.54,center=lot.u+sign*.045;
     for(const u of [edge,center])tube('metal',P(u,.075),P(u,gh+.03),.024,metal,5);
     for(const y of [.16,gh-.08])tube('metal',P(center,y),P(edge,y),.021,metal,5);
     if(type!=='picket')tube('metal',P(edge,.16),P(center,gh-.08),.017,metal,5);
    }
    const latch=P(lot.u,.94,fd-.085);
    box('metal',latch[0],latch[1],latch[2],.36,.08,.076,rowYaw(row,lot.u),metal);
   }else run(Math.min(w0,w1)+.04,fd,Math.max(w0,w1)-.04,fd,key,gh);
   for(const u of [gateA-.06,gateB+.06,w1+wicketSide*.06]){const q=at(row,u,fd,side);box(type==='villa'?'concrete':'metal',q.x,ground(q.x,q.z),q.z,type==='villa'?.42:.1,gh+.25,type==='villa'?.42:.1,rowYaw(row,u),type==='villa'?0x9b4f3c:0x3e3f41);}
   gates.push({row,side,u:lot.u,fd,gateA,gateB,lo,hi,lot});
   // Trodden ways in: earth worn into the verge from the road to the gate and the wicket, and on into the yard.
   {const yaw=rowYaw(row,lot.u)+(side>0?0:Math.PI),way=(u,d0,d1,w,k,sd)=>{const m=at(row,u,(d0+d1)/2,side);patch(k,m.x,m.z,w,d1-d0,yaw,{margin:.7,lift:.025,seed:sd,tint:.95+.1*H(u,d0,sd)});};
    way(lot.u,-.7,fd+.2,Math.max(1.6,gateB-gateA-.5),'pv-dirt',H(lot.u,lot.v,47));
    way((w0+w1)/2,-.5,fd+.2,1.1,'pv-dirt',H(lot.u,lot.v,48));
    const inner=Math.min(lot.setback-.7,fd+9);if(inner>fd+1.5)way(lot.u,fd-.2,inner,Math.max(1.6,gateB-gateA-.9),lot.style>.6?'pv-concrete':'pv-dirt',H(lot.u,lot.v,49));}
   // Keep the way in clear: from the road through the gate and wicket into the driveway.
   {const skew=Math.abs(Math.sin(rowYaw(row,lot.u)+Math.atan2(v.si,v.co))),inner=Math.max(fd+.6,Math.min(fd+5.5,lot.setback-.4-2.1*skew)),gq=(uu,dd)=>at(row,uu,dd,side),c0=gq(lot.u,(inner-.2)/2),yaw=rowYaw(row,lot.u);claims.add('gateway',rect(c0.x,c0.z,gateB-gateA+.6,inner+.2,yaw),lot);
    const wq=gq((w0+w1)/2,(fd+1.6)/2);claims.add('gateway',rect(wq.x,wq.z,1.5,fd+1.8,yaw),lot);}
   // Weeds hug the fence on both sides (not across the gate), more where the owner cares less.
   const wild=.25+.6*(1-lot.style);
   for(let u=left;u<right;u+=.9){if(u>lo-.5&&u<hi+.5)continue;for(const off of [-.22,.3]){const r=H(u,lot.v+off,41);if(r>wild)continue;const q=at(row,u+(H(u,off,42)-.5)*.6,fd+off+(H(u,off,43)-.5)*.2,side),t=H(u,off,44);
    weed(q.x,q.z,H(u,off,45),t<.32?0:t<.62?1:t<.9?2:3,.7+.6*H(u,off,46));}}
   // Mailbox on the wicket post, bench outside the fence.
   if(H(lot.u,lot.v,16)<.45){const q=at(row,w1+wicketSide*.2,fd-.1,side);props.push({kind:['mailbox-a','mailbox-b','mailbox-c'][Math.floor(H(lot.u,lot.v,17)*3)],x:q.x,z:q.z,y:ground(q.x,q.z)+1.02,angle:rowYaw(row,lot.u)+(side>0?0:Math.PI),r:0});}
   if(H(lot.u,lot.v,18)<.32)later.push(()=>{const bu=lot.u-wicketSide*(gateHalf+1.6+H(lot.u,lot.v,19)*2),q=at(row,bu,fd-.55,side),yaw=rowYaw(row,bu);
    if(!fits(rect(q.x,q.z,1.7,.65,yaw)))return;claims.add('prop',rect(q.x,q.z,1.7,.65,yaw));props.push({kind:'bench-plain',x:q.x,z:q.z,y:ground(q.x,q.z),angle:yaw+(side>0?0:Math.PI),r:H(lot.u,lot.v,20)});});
   // A car parked along the road outside the fence, or nose-in on the driveway behind the gate (whichever fits).
   if(H(lot.u,lot.v,130)<.22)later.push(()=>{
    const inside=H(lot.u,lot.v,131)<.5,flip=H(lot.u,lot.v,133)<.5?Math.PI:0;
    const tries=inside?[[lot.u,fd+3.4,0]]:[[lot.u+(H(lot.u,lot.v,132)<.5?-1:1)*(gateHalf+3.4),Math.max(1.45,fd*.45),Math.PI/2],[lot.u-(H(lot.u,lot.v,132)<.5?-1:1)*(gateHalf+3.4),Math.max(1.45,fd*.45),Math.PI/2]];
    for(const [cu,cd,turn] of tries){const q=at(row,cu,cd,side),yaw=rowYaw(row,cu)+turn+flip,sh=carShape(q.x,q.z,yaw);
     if(!fits(sh,.2,inside?c=>c.kind==='gateway'&&c.tag===lot:null))continue;claims.add('car',sh,inside?lot:null);props.push({kind:'car',x:q.x,z:q.z,y:ground(q.x,q.z),angle:yaw,r:H(lot.u,lot.v,134)});return;}});
   // Sides: the same fence near the street, then often chain-link or a low picket to the back of the yard.
   const sideKey=type==='sheet'&&H(lot.u,lot.v,21)<.5?'chain':key,sideH=sideKey==='chain'?1.5:height;
   const prev=group[k-1],needLeft=!prev||Math.abs((prev.right??prev.u+prev.width/2)-(lot.left??lot.u-lot.width/2))>1||!isHomestead(prev.kind);
   for(const [u,doIt] of [[right,true],[left,needLeft]])if(doIt){
    const mid=Math.min(depth,fd+4);run(u,fd,u,mid);run(u,mid,u,depth,sideKey,sideH,sideKey==='chain'?0x8d918f:paint);posts(u,fd,u,depth,sideKey==='chain'?'chain':type,sideH);
   }
   // Back of the yard, toward the garden.
   if(H(lot.u,lot.v,22)<.7)run(left,depth,right,depth,'picket',1.1,type==='picket'?paint:0xb9b3a4);
   // Yard: well, woodpile and small props.
   const yd=fd+2;
   if(H(lot.u,lot.v,23)<.18)later.push(()=>{
    const wu=lot.u+(H(lot.u,lot.v,24)-.5)*(lot.width-6),wd=lot.setback+lot.houseDepth+3+4*H(lot.u,lot.v,25),vv=v.rowAt(row,wu)+side*(row.width/2+wd);
    {const q=v.point(wu,vv),y=ground(q.x,q.z),yaw=rowYaw(row,wu),sh=rect(q.x,q.z,2.2,1.6,yaw);if(!fits(sh,.3))return;claims.add('well',sh);
     props.push({kind:'well',x:q.x,z:q.z,y,angle:yaw+(side>0?Math.PI:0),r:0});patch('pv-litter',q.x,q.z,2.6,2.6,yaw,{margin:1,lift:.02,seed:H(wu,vv,26)});
    }
   });
   if(H(lot.u,lot.v,26)<.3)later.push(()=>{
    // Woodpile along a side fence (on its own side of it).
    const su=H(lot.u,lot.v,27)<.5?left+.85:right-.85,sd=fd+3+5*H(lot.u,lot.v,28),vv=v.rowAt(row,su)+side*(row.width/2+sd),len=2.2+.6*H(lot.u,lot.v,29);
    const q=v.point(su,vv),y=ground(q.x,q.z),yaw=rowYaw(row,su)+Math.PI/2,sh=rect(q.x,q.z,1.0,len,yaw);if(!fits(sh,.1))return;claims.add('prop',sh);
    for(let i=0;i<4;i++)box('wood',q.x,y+i*.3,q.z,.95-.05*i,.3,len,yaw,i%2?0x8b6b4b:0x9a7a55);});
   // Yard clutter for the props pool (barrels, gas cylinder, plastic chair, table, ladder, bins).
   for(let i=0;i<3;i++){const p=H(lot.u,lot.v,30+i);if(p>.55)continue;
    later.push(()=>{const kind=['barrel','gas','chair','table','bin','ladder','barrel','chair'][Math.floor(H(lot.u,lot.v,40+i)*8)];
     const pu=left+1.8+(right-left-3.6)*H(lot.u,lot.v,50+i),pd=yd+1.5+(lot.setback+lot.houseDepth+4-yd)*H(lot.u,lot.v,60+i),vv=v.rowAt(row,pu)+side*(row.width/2+pd);
     const q=v.point(pu,vv),sh=circle(q.x,q.z,kind==='table'?.9:kind==='ladder'?1.0:.45);if(!fits(sh,.1))return;claims.add('prop',sh);
     props.push({kind,x:q.x,z:q.z,y:ground(q.x,q.z),angle:H(lot.u,lot.v,70+i)*Math.PI*2,r:H(lot.u,lot.v,80+i)});});}
  }
 }

 // ---- Utility poles, wires, service drops and street lamps along each street ----
 const pairs=[];
 for(const row of v.rows){
  if(row.role!=='street'&&row.role!=='micro')continue;
  const sideA=hash(Math.round(row.offset),Math.round(v.x),seed+702)<.5?-1:1,len=row.end-row.start;
  const groupsOf=s=>v.lotGroups[v.rows.indexOf(row)][s>0?1:0];
  const fenceD=s=>{const g=groupsOf(s).filter(l=>l.fence!=null);return g.length?g.reduce((a,l)=>a+l.fence,0)/g.length:3;};
  const d=Math.max(1.2,fenceD(sideA)*.45),poles=[],n=Math.max(1,Math.round(len/38));
  for(let i=0;i<=n;i++){
   const u0p=row.start+len*i/n+(i>0&&i<n?(hash(i,Math.round(row.offset),seed+703)-.5)*6:0);
   let u=null;
   for(const du of [0,1.2,-1.2,2.4,-2.4,3.6,-3.6,4.8,-4.8]){const uu=u0p+du;
    if(v.crossSpans.some(c=>Math.abs(c.u-uu)<5&&c.lo<=row.offset+1&&c.hi>=row.offset-1))continue;
    const qq=at(row,uu,d,sideA);if(claims.free(circle(qq.x,qq.z,.3),['road','building','trunk','fence','gateway','pole','corridor'],{margin:.15})){u=uu;break;}}
   if(u==null)continue;
   const q=at(row,u,d,sideA),y=ground(q.x,q.z),yaw=rowYaw(row,u),top=y+9.2;claims.add('pole',circle(q.x,q.z,.3));
   const ax=Math.sin(yaw),az=Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);
   if(town){
    // Spun-concrete pole: smooth taper, a poured collar at the foot.
    tube('concrete',[q.x,y-.3,q.z],[q.x,top,q.z],.14,0xb7b3a9,12,.09,true);
    box('concrete',q.x,y-.08,q.z,.42,.14,.42,yaw,0x8f8b82);box('concrete',q.x,y+.06,q.z,.34,.03,.34,yaw,0x99958c);
   }else{
    // Wooden pole bolted to a concrete stub (the stub takes the ground), two wire bands with bolts.
    const off=.2,sx=q.x+rx*off,sz=q.z+rz*off;
    box('concrete',sx,y-.5,sz,.18,3.0,.24,yaw,0xa9a59a);box('concrete',sx,y+2.47,sz,.2,.03,.26,yaw,0x9d998e);
    tube('wood',[q.x,y+.35,q.z],[q.x,top,q.z],.13,0x5e4c3b,12,.1,true);tube('wood',[q.x,top,q.z],[q.x,top+.02,q.z],.11,0x4a3c30,12,.11,true);
    for(const by of [y+1.0,y+2.1]){const ring=[];for(let k=0;k<=12;k++){const a=k/12*Math.PI*2,c=Math.cos(a),sn=Math.sin(a);const ex=c<0?.136*c:.136*c+(off+.1)*Math.max(0,c)/Math.max(.001,Math.abs(c))*.0;
      ring.push([q.x+rx*(c>0?Math.max(.136*c,off+.09):.136*c)+ax*sn*.136,by,q.z+rz*(c>0?Math.max(.136*c,off+.09):.136*c)+az*sn*.136]);void ex;}
     sweep('metal',ring,.008,0x3b3b39,4);box('metal',q.x+rx*(off+.1),by-.03,q.z+rz*(off+.1),.05,.06,.05,yaw,0x4a4845);}
   }
   // Cross-arm (steel angle) across the street with braces, four pin insulators (porcelain, glass skirts).
   const arm=k=>[q.x+ax*k,top-.35,q.z+az*k];
   box('metal',q.x,top-.39,q.z,.07,.07,1.7,yaw,0x4f5250);box('metal',q.x+rx*.1,top-.5,q.z+rz*.1,.04,.28,.12,yaw,0x4f5250);
   for(const sg of [-1,1]){const e=arm(sg*.62);tube('metal',[q.x+ax*sg*.08,top-1.0,q.z+az*sg*.08],[e[0],e[1]-.04,e[2]],.014,0x4f5250,6);}
   const attach=[];for(const k of [-.7,-.25,.25,.7]){const p0=arm(k);tube('metal',[p0[0],p0[1]-.04,p0[2]],[p0[0],p0[1]+.03,p0[2]],.011,0x3d3f40,6);
    tube('metal',[p0[0],p0[1]+.03,p0[2]],[p0[0],p0[1]+.05,p0[2]],.058,0x8fb0a2,12,.05,true);tube('metal',[p0[0],p0[1]+.05,p0[2]],[p0[0],p0[1]+.13,p0[2]],.04,0xe9e6de,12,.03,true);
    tube('metal',[p0[0],p0[1]+.13,p0[2]],[p0[0],p0[1]+.15,p0[2]],.03,0xe9e6de,10,.018,true);attach.push([p0[0],p0[1]+.14,p0[2]]);}
   const lamp=town?true:i%3===1;
   if(lamp){const cy=top-1.3,pt=at(row,u,d-1.78,sideA);props.push({kind:'lamp-arm',x:q.x,z:q.z,y:cy,angle:yaw+(sideA>0?0:Math.PI),r:0});props.push({kind:'lamp',x:pt.x,y:cy+.4,z:pt.z});}
   poles.push({u,attach,q,y,top});
   for(let k=0;k<4;k++){const a=k*1.57+H(u,k,47),rr=.25+.3*H(u,k,48);weed(q.x+Math.cos(a)*rr,q.z+Math.sin(a)*rr,H(u,k,49),H(u,k,50)<.5?0:1,.8+.5*H(u,k,51));}
  }
  for(let i=1;i<poles.length;i++){const a=poles[i-1],b=poles[i],span=Math.hypot(a.q.x-b.q.x,a.q.z-b.q.z);if(span>70)continue;for(let k=0;k<4;k++)cable(a.attach[k],b.attach[k],.012*span+.2);}
  // Each pole carries a service bracket below the cross-arm; house drops start there (main thread,
  // which knows the real wall of each house model). The nearest pole within reach serves a lot.
  for(const p of poles){const yaw=rowYaw(row,p.u),ax=Math.sin(yaw),az=Math.cos(yaw),h=p.top-1.35;
   tube('metal',[p.q.x-ax*.32,h,p.q.z-az*.32],[p.q.x+ax*.32,h,p.q.z+az*.32],.025,0x55575a,4);
   p.service=[[p.q.x-ax*.3,h+.1,p.q.z-az*.3],[p.q.x+ax*.3,h+.1,p.q.z+az*.3]];
   for(const e of p.service)tube('concrete',[e[0],h,e[2]],[e[0],h+.1,e[2]],.03,0xe6e3dc,5);}
  for(const s of [-1,1])for(const lot of groupsOf(s)){
   if(!isHomestead(lot.kind)||!poles.length)continue;
   const pole=poles.reduce((best,p)=>Math.abs(p.u-lot.u)<Math.abs(best.u-lot.u)?p:best,poles[0]);if(Math.abs(pole.u-lot.u)>32)continue;
   const end=pole.service[0],other=pole.service[1],near=at(row,pole.u,2,s),pick=Math.hypot(end[0]-near.x,end[2]-near.z)<Math.hypot(other[0]-near.x,other[2]-near.z)?end:other;
   link(lot).pole=pick;
  }
  // Gas: continuous mains along each side (one run per stretch of neighbouring homesteads). A run rises from
  // underground at a concrete base with a valve, is carried on posts every ~5 m, arches over every gate and
  // cross street, and ends in a cap on a post. High crossings join both sides. Branches to the houses are
  // added on the main thread (real wall positions).
  if(gasified&&row.role==='street'){
   const runs={};
   for(const s of [-1,1]){
    const g=groupsOf(s).filter(l=>isHomestead(l.kind)&&l.fence!=null).sort((a,b)=>a.u-b.u),out=[];let cur=null;
    for(const lot of g){const a=lot.left??lot.u-lot.width/2,b=lot.right??lot.u+lot.width/2;
     const crossing=cur&&v.crossSpans.find(c=>c.u>cur.end-1&&c.u<a+1&&c.lo<=row.offset+1&&c.hi>=row.offset-1);
     if(cur&&a-cur.end<(crossing?28:12)){cur.lots.push(lot);cur.end=b;if(crossing)cur.crossings.push(crossing.u);}
     else{cur={lots:[lot],start:a,end:b,crossings:[]};out.push(cur);}}
    runs[s]=out.filter(r=>r.lots.length>=2);
    for(const r of runs[s]){
     const d=Math.max(.9,Math.min(...r.lots.map(l=>l.fence))-.45),ph=2.15,node=(u,h)=>{const q=at(row,u,d,s);return [q.x,ground(q.x,q.z)+h,q.z];};
     r.d=d;const clearAt=uu=>{const q=at(row,uu,d,s);return claims.free(circle(q.x,q.z,.35),['road','building','trunk','gateway','pole','pipe','fence'],{margin:.1});};
     let u0=r.start+.6,u1=r.end-.6;for(let k=0;k<6&&!clearAt(u0);k++)u0+=.6;for(let k=0;k<6&&!clearAt(u1);k++)u1-=.6;if(u1-u0<6||!clearAt(u0)||!clearAt(u1))continue;
     // Arches: gates (with the wicket) and cross streets.
     const arches=[];for(const lot of r.lots){const gt=gates.find(x=>x.lot===lot);if(gt)arches.push([gt.lo-.45,gt.hi+.45,4.3]);}
     for(const cu of r.crossings)arches.push([cu-5,cu+5,5.6]);arches.sort((a,b)=>a[0]-b[0]);
     const pts=[node(u0,-.5),node(u0,ph)];
     for(const [a0,a1,ah] of arches){if(a0<u0+.5||a1>u1-.5)continue;pts.push(node(a0,ph),node(a0,ah),node(a1,ah),node(a1,ph));}
     pts.push(node(u1,ph),node(u1+.35,ph));
     sweep('metal',pts,.033,GAS,8,{R:.2,seg:4});
     // Welded joints every 6 m along the run.
     {let acc=0;for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i],L=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);for(let t=(6-acc%6);t<L-.3;t+=6){const k=t/L,k2=(t+.025)/L,c=[0,1,2].map(j=>a[j]+(b[j]-a[j])*k),c2=[0,1,2].map(j=>a[j]+(b[j]-a[j])*k2);sweep('metal',[c,c2],.037,0xc9a01c,8);}acc+=L;}}
     // Where it leaves the ground: a concrete base, a grey protective sleeve, an insulating flange and a ball
     // valve with a red lever; a domed cap at the far end.
     {const q=at(row,u0,d,s),y=ground(q.x,q.z),yaw=rowYaw(row,u0);claims.add('pipe',circle(q.x,q.z,.35),'riser');
      box('concrete',q.x,y-.12,q.z,.55,.26,.55,yaw,0xa9a59b);box('concrete',q.x,y+.14,q.z,.47,.03,.47,yaw,0xb2aea4);
      tube('metal',[q.x,y+.1,q.z],[q.x,y+.55,q.z],.052,0x8f9391,12,.052,true);
      for(const fy of [1.22,1.27])tube('metal',[q.x,y+fy,q.z],[q.x,y+fy+.025,q.z],.062,0xc9a01c,12,.062,true);
      tube('metal',[q.x,y+.86,q.z],[q.x,y+1.0,q.z],.05,0xb8961c,12,.05,true);const c=Math.cos(yaw),sn=Math.sin(yaw);
      box('metal',q.x+c*.12,y+.95,q.z-sn*.12,.22,.025,.04,yaw,0xb02a22);
      const e=node(u1+.35,ph);tube('metal',e,[e[0]+Math.cos(yaw)*.05,e[1],e[2]-Math.sin(yaw)*.05],.04,0xb59318,10,.02,true);}
     // Posts: every ~5 m outside the arches, and one at each arch foot.
     const inArch=u=>arches.some(([a0,a1])=>u>a0-.35&&u<a1+.35);
     const blocked=(uu)=>{const q=at(row,uu,d,s);return !claims.free(circle(q.x,q.z,.15),['road','building','trunk','gateway','pole','pipe'],{margin:.1});};
     // Line post: steel tube on a base plate over a concrete footing, a cross plate at the top and a U-bolt.
     const post=(u,tag='post')=>{const q=at(row,u,d,s),y=ground(q.x,q.z),yaw=rowYaw(row,u),across=[Math.sin(yaw),Math.cos(yaw)];claims.add('pipe',circle(q.x,q.z,.15),tag);
      box('concrete',q.x,y-.2,q.z,.26,.24,.26,yaw,0x9f9b91);box('metal',q.x,y+.035,q.z,.18,.012,.18,yaw,0x4c4e50);
      tube('metal',[q.x,y+.04,q.z],[q.x,y+ph-.075,q.z],.03,0x4c4e50,8,.03,true);box('metal',q.x,y+ph-.075,q.z,.06,.01,.2,yaw,0x4c4e50);
      const arc=[];for(let k=0;k<=4;k++){const a=Math.PI*k/4;arc.push([q.x+across[0]*Math.cos(a)*.04,y+ph+Math.sin(a)*.04,q.z+across[1]*Math.cos(a)*.04]);}
      arc.unshift([arc[0][0],y+ph-.07,arc[0][2]]);arc.push([arc[arc.length-1][0],y+ph-.07,arc[arc.length-1][2]]);sweep('metal',arc,.006,0x3d3f40,4);};
     // Arch ends carry the rise: a small portal (two H-columns, a crossbeam under the pipe, X-bracing).
     const portal=(u,ah)=>{const yaw=rowYaw(row,u),cols=[-.26,.26].map(dd=>{const q=at(row,u,d+dd,s);return [q.x,ground(q.x,q.z),q.z];});
      for(const [x,y,z] of cols){box('concrete',x,y-.25,z,.3,.3,.3,yaw,0x9f9b91);hcol(x,y+.05,z,y+ah-.1,yaw,.1,0x4c4e50,false);claims.add('pipe',circle(x,z,.16),'post');}
      const top=Math.max(cols[0][1],cols[1][1])+ah-.1;beam([cols[0][0],top,cols[0][2]],[cols[1][0],top,cols[1][2]],.1,.08,0x4c4e50);
      const lo=Math.max(cols[0][1],cols[1][1])+.4;tube('metal',[cols[0][0],lo,cols[0][2]],[cols[1][0],top-.3,cols[1][2]],.012,0x4c4e50,6);tube('metal',[cols[1][0],lo,cols[1][2]],[cols[0][0],top-.3,cols[0][2]],.012,0x4c4e50,6);
      beam([cols[0][0],ph+Math.min(cols[0][1],cols[1][1])-.1,cols[0][2]],[cols[1][0],ph+Math.min(cols[0][1],cols[1][1])-.1,cols[1][2]],.06,.05,0x4c4e50);};
     const foot=(uu,dir,ah)=>{for(let k=0;k<4;k++){const x=uu+dir*k*.4;if(!blocked(x))return portal(x,ah);}};
     for(const [a0,a1,ah] of arches)if(a0>=u0+.5&&a1<=u1-.5){foot(a0,-1,ah);foot(a1,1,ah);}
     post(u1,'end'); // the end cap sits on its own post
     for(let u=u0+2.5;u<u1-1;u+=5){if(inArch(u))continue;const uu=[0,.7,-.7,1.4,-1.4].map(du=>u+du).find(x=>!inArch(x)&&!blocked(x));if(uu!=null)post(uu);}
     for(const lot of r.lots)link(lot).gas={d,h:ph,row:v.rows.indexOf(row),side:s,forbid:[lot.u-3.4,lot.u+3.4]};
     // Keep the branch corridors clear (house links pick a wall point near one end of the front wall).
     for(const lot of r.lots)for(const sg of [-1,1]){const uu=lot.u+sg*(lot.houseWidth/2-.9);if(uu>lot.u-3.4&&uu<lot.u+3.4)continue;const d1=Math.max(d+.5,lot.setback-.1),m=at(row,uu,(d+d1)/2,s);claims.add('branch',rect(m.x,m.z,.8,d1-d,rowYaw(row,uu)));}
    }
   }
   // High crossings where both sides have a run.
   for(const ra of runs[-1]||[])for(const rb of runs[1]||[]){
    const lo=Math.max(ra.start,rb.start)+8,hi=Math.min(ra.end,rb.end)-8;if(hi<=lo)continue;
    for(let u=lo+(hi-lo)/2;u<=hi;u+=160){
     const clear=uu=>!gates.some(gt=>gt.row===row&&uu>gt.lo-2&&uu<gt.hi+2)&&[[-1,ra.d],[1,rb.d]].every(([sd,dd])=>{const q=at(row,uu,dd,sd);return claims.free(circle(q.x,q.z,.2),['road','building','trunk','gateway','pole','pipe','fence'],{margin:.1});});
     let cu=u;for(let k=0;k<12&&!clear(cu);k++)cu+=1.5;if(!clear(cu))continue;
     const a=at(row,cu,ra.d,-1),b=at(row,cu,rb.d,1),ya=ground(a.x,a.z),yb=ground(b.x,b.z);
     const A=[a.x,ya+2.15,a.z],B2=[b.x,yb+2.15,b.z],A2=[a.x,ya+5.8,a.z],Bt=[b.x,yb+5.8,b.z];
     sweep('metal',[A,A2,Bt,B2],.033,GAS,10,{R:.2,seg:5});
     for(const [q,y] of [[a,ya],[b,yb]]){claims.add('pipe',circle(q.x,q.z,.2),'crossing');box('concrete',q.x,y-.25,q.z,.32,.3,.32,rowYaw(row,cu),0x9f9b91);hcol(q.x,y+.05,q.z,y+5.7,rowYaw(row,cu),.12,0x4c4e50,false);}
    }
   }
  }
  pairs.push(poles.length);
 }
  // ---- Towns and village centres ----
 // Flat strip on the ground (paths, aprons, pavements) between two points.
 function strip(k,ax,az,bx,bz,width,hex,lift=.035){
  const len=Math.hypot(bx-ax,bz-az);if(len<.1)return;const n=Math.max(1,Math.ceil(len/3)),nx=-(bz-az)/len*width/2,nz=(bx-ax)/len*width/2,col=linear(hex),[tu,tv]=tile(k);
  for(let i=0;i<n;i++){const t0=i/n,t1=(i+1)/n,x0=ax+(bx-ax)*t0,z0=az+(bz-az)*t0,x1=ax+(bx-ax)*t1,z1=az+(bz-az)*t1;
   const p=(x,z)=>[x,ground(x,z)+lift,z],u0=len*t0/tu,u1=len*t1/tu,w=width/tv;
   quad(k,p(x0-nx,z0-nz),p(x1-nx,z1-nz),p(x1+nx,z1+nz),p(x0+nx,z0+nz),[0,1,0],[u0,0],[u1,0],[u1,w],[u0,w],col);}
 }
 const catalog=id=>SETTLEMENT_BY_ID[id]||BUILDING_ASSETS.find(a=>a.id===id);
 // Model frame of a building: P(lx,lz) like Object3D rotation.y = angle; front of the panel blocks at -z.
 const frame=h=>{const c=Math.cos(h.angle),s=Math.sin(h.angle);return {c,s,P:(lx,lz)=>({x:h.x+c*lx+s*lz,z:h.z-s*lx+c*lz}),yaw:h.angle};};
 // Pavements of concrete slabs with kerbs that follow the ground: both sides of a town's main street and
 // panel-block street, the centre stretch of a large village's main street (one side). Gaps at cross streets.
 // Every corner sits on the terrain; the kerb is a ribbon, not a horizontal box.
 // Pavements along a street side. Where a cross street leaves on this side the pavement turns the corner:
 // it runs to the cross street's kerb line (a kerb across its end) and a branch follows the cross street.
 // A cross street that only leaves on the other side does not interrupt it. Free ends ramp to the ground.
 function pavement(row,s,u0,u1,d0,d1){
  const wid=d1-d0,ours=c=>c.lo<=row.offset+1&&c.hi>=row.offset-1&&(s>0?c.hi>v.rowAt(row,c.u)+row.width/2+2:c.lo<v.rowAt(row,c.u)-row.width/2-2);
  const cross=v.crossSpans.filter(c=>ours(c)&&c.u>u0-3&&c.u<u1+3).sort((a,b)=>a.u-b.u);
  const keep=['building','trunk','fence','pole','pipe','gateway','fixture','well','corridor'];
  const bounds=[[u0,true]];for(const c of cross){bounds.push([c.u-2.7,false],[c.u+2.7,false]);}bounds.push([u1,true]);
  for(let i=0;i<bounds.length;i+=2){
   const [a,ra]=bounds[i],[b,rb]=bounds[i+1],ua=Math.max(u0,a),ub=Math.min(u1,b);if(ub-ua<1.5)continue;
   const F=(t,d)=>at(row,ua+t,d0+d,s);
   for(const [ta,tb] of pavementStrip(F,ub-ua,wid,{rampA:ra||ua>a+.01,rampB:rb||ub<b-.01})){const m=at(row,ua+(ta+tb)/2,(d0+d1)/2,s);claims.add('pavement',rect(m.x,m.z,tb-ta,wid+.2,rowYaw(row,ua+(ta+tb)/2)));}
   // Kerb across the end at a corner.
   for(const [uu,free,dir] of [[ua,ra,-1],[ub,rb,1]]){if(free)continue;const p0=at(row,uu+dir*.08,d0-.16,s),p1=at(row,uu+dir*.08,d1,s);kerb(p0.x,p0.z,p1.x,p1.z,{h:.16,w:.16,ramp:false});}
  }
  // Branches along the cross streets, on both sides of each.
  for(const c of cross)for(const dir of [-1,1]){
   const uk=c.u+dir*2.7,v0=v.rowAt(row,c.u)+s*(row.width/2+d1),room=s>0?c.hi-v0-3:v0-c.lo-3;
   let L=Math.min(18,room);if(L<3)continue;
   const F=(t,d)=>v.point(uk+dir*d,v0+s*t),piece=(ta,tb)=>{const m=F((ta+tb)/2,wid/2);return rect(m.x,m.z,wid+.2,tb-ta,0);};
   const yawAt=()=>{const p=v.point(uk,v0),q=v.point(uk+1,v0);return -Math.atan2(q.z-p.z,q.x-p.x);};
   const shape=(ta,tb)=>{const m=F((ta+tb)/2,wid/2);return rect(m.x,m.z,wid+.2,tb-ta,yawAt());};void piece;
   for(let t=0;t<L;t+=2)if(!claims.free(shape(t,Math.min(L,t+2)),keep,{margin:.05})){L=t;break;}
   if(L<3)continue;
   for(const [ta,tb] of pavementStrip(F,L,wid,{rampA:false,rampB:true}))claims.add('pavement',shape(ta,tb));
  }
 }
 for(const pv of v.pavements||[])pavement(v.rows[pv.row],pv.side,pv.u0,pv.u1,pv.d0,pv.d1);
 // Building aprons: a concrete strip round the walls in one piece; its outer edge breaks up into soil and grass.
 const apron=(h,wide)=>{const r=(h.rects||[])[0];if(!r)return;const [cx,cz,w,d]=r,f=frame(h),q=f.P(cx,cz);
  patch('pv-concrete',q.x,q.z,w+2*wide,d+2*wide,f.yaw,{ring:{w,d,wide},margin:.5,lift:.035,tint:.97,seed:H(h.x,cx,140)});};
 if(opts.walk)for(const h of v.homes){if(h.kind==='outbuilding')continue;apron(h,h.kind==='apartment'||h.kind==='public'||h.kind==='church'?.85:.55);}
 // Gables of the panel blocks: a painted mural on one end wall (folk designs, public/assets/surfaces/murals.jpg
 // from scripts/murals.py) and steelwork on the other: a fire ladder to the roof (caged on the tall blocks), or on
 // the tallest an open switchback escape stair with a steel door at every floor.
 // (What each block carries is recorded per home, so it can break and fall with the wall it is fixed to.)
 const GABLE_FLOORS={'sa-panel5':5,'sa-panel5s':5,'sa-panel9':9,'sa-panel12':12,'sa-tower16':16};
 for(const h of v.homes){
  const nf=GABLE_FLOORS[h.assetId],spec=nf&&catalog(h.assetId);if(!spec)continue;
  const before=K.counts();try{
  const [rx,rz,W,D]=(h.rects||[[0,0,spec.width,spec.depth]])[0],f=frame(h),tall=nf>=9;
  const base=footingHeights(world,h.x,h.z,Math.max(spec.width,spec.depth),Math.min(spec.width,spec.depth),h.angle,0).high-.07,y0=base+.7,fh=2.8,top=y0+nf*fh;
  const ms=H(h.x,h.z,160)<.5?1:-1,mural=H(h.x,h.z,161)<(tall?.7:.35);
  // Gable-local point: a metres out from the gable on side sx, b along it (+ toward the back), y absolute.
  const G=(sx,a,b,y)=>{const q=f.P(rx+sx*(W/2+a),rz+b);return [q.x,y,q.z];};
  if(mural){
   const design=Math.floor(H(h.x,h.z,162)*4),m=.75,bot=y0+fh,tp=top-.25,w=D-2*m,hh=tp-bot,frac=Math.min(1,hh/w/4);
   const pick=[H(h.x,h.z,163),.95,H(h.x,h.z,163),.85][design],c0=(1-frac)*pick,inset=.004,u0=design/4+inset,u1=(design+1)/4-inset;
   const vAt=t=>1-c0-frac*(1-t),nrm=[ms*f.c,0,-ms*f.s],seed=H(h.x,h.z,164),out=.045;
   // Image left edge: seen from outside, the back corner (+D/2) is on the left of the +x gable, the front on -x.
   const bA=ms>0?D/2-m:-D/2+m,bB=-bA;
   // colour: [position in gable panel widths (joints at whole numbers), in floors (joints at whole numbers), seed].
   const cq=(b,y)=>[(b+D/2)/(D/4),(y-y0)/fh,seed];
   const pA=G(ms,out,bA,bot),pB=G(ms,out,bB,bot),pC=G(ms,out,bB,tp),pD=G(ms,out,bA,tp);
   const qA=[u0,vAt(0)],qB=[u1,vAt(0)],qC=[u1,vAt(1)],qD=[u0,vAt(1)],cA=cq(bA,bot),cB=cq(bB,bot),cC=cq(bB,tp),cD=cq(bA,tp);
   tri('mural',pA,pB,pC,nrm,qA,qB,qC,cA,[cA,cB,cC]);tri('mural',pA,pC,pD,nrm,qA,qC,qD,cA,[cA,cC,cD]);
  }
  const sx=mural?-ms:ms,steel=0x4d4f4c;
  let built=false;
  if(tall&&H(h.x,h.z,165)<(nf>=16?.6:nf>=12?.35:0)){
   // Switchback: floor landings against the wall at b0-1.2..b0 (door), mid landings at b0+2..b0+3,
   // the outer flight (a≈1.6) climbs toward the back, the inner one (a≈.6) returns.
   const b0=Math.max(-D/2+1.6,Math.min(D/2-3.4,D/4-1.4+(H(h.x,h.z,167)-.5)*1.6)),A0=.15,A1=2.05,sw=.86,lv=k=>y0+k*fh;
   const gAt=(a,b)=>{const p=G(sx,a,b,0);return ground(p[0],p[2]);},g0=Math.min(gAt(1.6,b0-1.2),gAt(1.6,b0+3),gAt(.6,b0+1));
   const rise1=lv(1)-fh/2-g0,start=Math.max(-D/2-1.2,b0+2-rise1/.18*.27),bLo=Math.min(start,b0-1.2);
   const footC=G(sx,(A0+A1)/2+.2,(bLo+b0+3)/2,0),foot=rect(footC[0],footC[2],A1-A0-.1,b0+3-bLo+.2,f.yaw);
   if(rise1>.5&&claims.free(foot,['road','pavement','building','trunk','pole','pipe','fence','gateway','well','fixture','prop','car'],{margin:.15})){
    built=true;claims.add('fixture',foot);walls.push(foot);
    const rail=(p,q,r=.022)=>tube('metal',p,q,r,steel,5);
    const flight=(a,bs,ys,be,ye)=>{const n=Math.max(2,Math.round(Math.abs(ye-ys)/.175));
     for(const e of [-1,1]){const aa=a+e*sw/2;tube('metal',G(sx,aa,bs,ys-.14),G(sx,aa,be,ye-.14),.05,steel,4);rail(G(sx,aa,bs,ys+.9),G(sx,aa,be,ye+.9));
      for(const t of [.33,.66]){const bb=bs+(be-bs)*t,yy=ys+(ye-ys)*t;rail(G(sx,aa,bb,yy-.1),G(sx,aa,bb,yy+.9),.018);}}
     for(let i=1;i<n;i++){const t=i/n,p=G(sx,a,bs+(be-bs)*t,ys+(ye-ys)*t);box('metal',p[0],p[1]-.04,p[2],sw,.04,.26,f.yaw,steel);}};
    const landing=(bA,bB,y,edge,door)=>{const c=G(sx,(A0+A1)/2,(bA+bB)/2,y);box('metal',c[0],y-.07,c[2],A1-A0,.07,bB-bA,f.yaw,steel);
     for(const hy of [.5,1]){rail(G(sx,A1,bA,y+hy),G(sx,A1,bB,y+hy));rail(G(sx,A0,edge,y+hy),G(sx,A1,edge,y+hy));}
     for(const b of [bA,(bA+bB)/2,bB])rail(G(sx,A1,b,y),G(sx,A1,b,y+1),.018);
     if(door){const mb=(bA+bB)/2,d=G(sx,.025,mb,y),fr=G(sx,.008,mb,y-.02);
      box('metal',fr[0],fr[1],fr[2],.03,2.22,1.1,f.yaw,0x3d3f3d);box('metal',d[0],y,d[2],.05,2.1,.94,f.yaw,H(h.x,y,168)<.5?0x6b4a3a:0x5f665e);
      const hd=G(sx,.07,mb+.36,y+1.05);box('metal',hd[0],hd[1],hd[2],.04,.04,.14,f.yaw,0x2c2c2a);}};
    for(let k=1;k<=nf;k++){
     landing(b0-1.2,b0,lv(k),b0-1.2,k<nf);landing(b0+2,b0+3,lv(k)-fh/2,b0+3,false);
     flight(1.6,k===1?start:b0,k===1?g0:lv(k-1),b0+2,lv(k)-fh/2);flight(.6,b0+2,lv(k)-fh/2,b0,lv(k));}
    // Corner posts on footings, wall brackets at every landing, diagonal braces every third floor.
    for(const [a,b] of [[A0+.06,b0-1.2],[A1,b0-1.2],[A0+.06,b0+3],[A1,b0+3]]){const p=G(sx,a,b,0),gy=ground(p[0],p[2]);
     box('metal',p[0],gy-.1,p[2],.12,lv(nf)+1.05-gy,.12,f.yaw,steel);box('concrete',p[0],gy-.3,p[2],.42,.4,.42,f.yaw,CONC);}
    for(let k=1;k<=nf;k++){for(const [b,y] of [[b0-1.1,lv(k)],[b0+2.9,lv(k)-fh/2]]){const p=G(sx,.06,b,y-.3);box('metal',p[0],p[1],p[2],.1,.24,.24,f.yaw,steel);}
     if(k%3===0)for(const b of [b0-1.2,b0+3])tube('metal',G(sx,A1,b,lv(k-3)+.15),G(sx,A0+.06,b,lv(k)-.2),.03,steel,4);}
   }
  }
  if(!built&&H(h.x,h.z,166)<(tall?.75:.4)){
   // Fire ladder: rails from 2.5 m up past the parapet, bent over it onto the roof; rungs, wall brackets,
   // and on the tall blocks a hooped cage from 3 m above the bottom.
   const b=Math.max(-D/2+.9,Math.min(D/2-.9,D/2-1.3-H(h.x,h.z,169)*1.5)),ya=base+2.5,yb=top+1.6,a=.2,hw=.28;
   for(const e of [-1,1]){tube('metal',G(sx,a,b+e*hw,ya),G(sx,a,b+e*hw,yb-.3),.026,steel,6);
    sweep('metal',[G(sx,a,b+e*hw,yb-.3),G(sx,a,b+e*hw,yb),G(sx,-.55,b+e*hw,yb),G(sx,-.55,b+e*hw,top+.05)],.026,steel,6,{R:.2,seg:3});}
   for(let y=ya+.2;y<top+.5;y+=.33)tube('metal',G(sx,a,b-hw,y),G(sx,a,b+hw,y),.015,steel,4);
   for(let y=ya+.3;y<yb-.5;y+=2.1)for(const e of [-1,1])tube('metal',G(sx,0,b+e*hw,y),G(sx,a,b+e*hw,y),.02,steel,4);
   if(tall){const cy=ya+3,ring=th=>[a+.72*Math.sin(th),-(hw+.06)*Math.cos(th)];
    for(let y=cy;y<top+.4;y+=1.05){const pts=[];for(let k=0;k<=8;k++){const [aa,bb]=ring(k/8*Math.PI);pts.push(G(sx,aa,b+bb,y));}sweep('metal',pts,.017,steel,4);}
    for(let k=1;k<=5;k++){const [aa,bb]=ring(k/6*Math.PI);tube('metal',G(sx,aa,b+bb,cy),G(sx,aa,b+bb,top+.35),.013,steel,4);}}
  }
  }finally{K.since(before,v.homes.indexOf(h),attached);}
 }
 // Forecourts of public buildings and the church: square paving from the road (or the pavement) right up to
 // the walls and round the front corners; a kerb where it meets the road, soil and leaves along the other edges.
 for(const lot of v.lots){if(lot.kind!=='public'&&lot.kind!=='church')continue;const row=v.rows[lot.rowIndex],s=lot.side;
  const pv=(v.pavements||[]).find(q=>v.rows[q.row]===row&&q.side===s&&lot.u>q.u0+3&&lot.u<q.u1-3),d0=pv?pv.d1:.15;let d1=lot.setback+Math.max(3,lot.houseDepth*.5);
  let l0=Math.max(lot.u-lot.houseWidth/2-3,(lot.left??lot.u-lot.width/2)+.7),l1=Math.min(lot.u+lot.houseWidth/2+3,(lot.right??lot.u+lot.width/2)-.7);
  // Keep clear of the neighbours' fences: narrow to the building, then shorten.
  const area=()=>{const m=at(row,(l0+l1)/2,(d0+d1)/2,s);return rect(m.x,m.z,l1-l0,d1-d0,rowYaw(row,(l0+l1)/2));};
  for(let k=0;k<20&&!claims.free(area(),['fence'],{margin:.35});k++){if(l1-l0>lot.houseWidth+1){l0+=.5;l1-=.5;}else d1=Math.max(lot.setback+.6,d1-1.5);}
  if(!claims.free(area(),['fence'],{margin:.35}))continue;
  const w=l1-l0,um=(l0+l1)/2;
  const q=at(row,um,(d0+d1)/2,s),yaw=rowYaw(row,um)+(s>0?0:Math.PI);
  patch('pv-paver',q.x,q.z,w,d1-d0,yaw,{soft:[0,1,1,1],margin:.8,lift:.035,seed:H(lot.u,lot.v,141)});
  if(!pv){const a=at(row,l0,d0-.05,s),b=at(row,l1,d0-.05,s);kerb(a.x,a.z,b.x,b.z,{h:.1});}
  for(let u=l0;u<l1-.01;u+=4){const ue=Math.min(l1,u+4),m=at(row,(u+ue)/2,(d0+d1)/2,s);claims.add('drive',rect(m.x,m.z,ue-u,d1-d0,rowYaw(row,(u+ue)/2)));}
 }
 // Courtyard of each block of flats: an asphalt walk along the entrance front (porches stand on it) with a
 // kerb, a strip of lawn, then a kerbed driveway past the block with parking along it, joined to the street
 // at the block ends. Lamp posts beside the drive; benches and urns at the entrances.
 const free=(shape,kinds,margin=.1)=>claims.free(shape,kinds,{margin});
 for(const h of v.homes){
  if(h.kind!=='apartment')continue;
  const spec=catalog(h.assetId);if(!spec)continue;
  const lot=v.lots.filter(l=>l.kind==='apartment').reduce((best,l)=>!best||Math.hypot(l.u-h.u,l.v-h.v)<Math.hypot(best.u-h.u,best.v-h.v)?l:best,null);if(!lot)continue;const row=v.rows[lot.rowIndex];
  const wallRect=(h.rects||[[0,0,spec.width,spec.depth]])[0],W=wallRect[2],D=wallRect[3],x0=wallRect[0]-W/2,z0=wallRect[1]-D/2;
  const {bays:n,walk1,drive0,drive1,width:laneWidth}=apartmentFront(h.rects||[wallRect]);
  const f=frame(h),r0=H(h.x,h.z,100),xm=x0+W/2,dm=(drive0+drive1)/2;
  const lrect=(lx,lz,w,d)=>{const q=f.P(lx,lz);return rect(q.x,q.z,w,d,f.yaw);};
  const exs=Array.from({length:n},(_,k)=>x0+(k+.5)*W/n);
  // Path between two local points (soft edges all round, so it melts into what it joins).
  const link=(k,ax,az,bx,bz,w,seed)=>{const A=f.P(ax,az),B=f.P(bx,bz),len=Math.hypot(B.x-A.x,B.z-A.z);if(len<.5)return;
   patch(k,(A.x+B.x)/2,(A.z+B.z)/2,w,len,Math.atan2(B.x-A.x,B.z-A.z),{margin:.55,lift:.045,seed});claims.add('drive',segment(A.x,A.z,B.x,B.z,w));};
  // The drive: as long as the trees allow.
  const keep=['building','trunk','pole','pipe','fence','fixture','well','road','pavement','gateway','corridor'];
  let ext=9;while(ext>0&&!free(lrect(xm,dm,W+2*ext,laneWidth),keep))ext-=3;
  const drive=ext>=0&&free(lrect(xm,dm,W+2*ext,laneWidth),keep),dx0=x0-ext+1,dx1=x0+W+ext-1;
  // Bin enclosure at one block end (decided now, so the kerbs can open toward it).
  let bins=null;
  if(H(h.x,h.z,107)<.7)for(const e of [1,-1]){const bx=e>0?x0+W+5:x0-5,o=f.P(bx,z0-1.2),sh=rect(o.x,o.z,5.4,2.8,f.yaw);if(!free(sh,[...SOLID,'drive','road','pavement'],.2))continue;claims.add('fixture',sh);bins={bx,e,o};break;}
  // Walk along the entrance front with a kerb, lowered at each entrance where a path crosses to the drive.
  {const q=f.P(xm,(z0+walk1)/2+.15);patch('pv-asphalt',q.x,q.z,W+3,z0-walk1+.3,f.yaw,{soft:[0,1,0,1],margin:.6,lift:.045,seed:H(h.x,h.z,142)});
   const a=f.P(x0-1.5,walk1),b=f.P(x0+W+1.5,walk1);kerb(a.x,a.z,b.x,b.z,{gaps:drive?exs.map(ex=>[ex-x0+1.5-1.1,ex-x0+1.5+1.1]):[]});claims.add('drive',lrect(xm,(z0+walk1)/2,W+3,z0-walk1));}
  if(drive){
   const q=f.P(xm,dm);patch('pv-road',q.x,q.z,W+2*ext,laneWidth,f.yaw,{soft:[0,1,0,1],margin:.9,seed:H(h.x,h.z,143)});claims.add('drive',lrect(xm,dm,W+2*ext,laneWidth));
   const gaps=exs.map(ex=>[ex-dx0-1.1,ex-dx0+1.1]);
   if(bins&&bins.bx>dx0+1&&bins.bx<dx1-1)gaps.push([bins.bx-dx0-1.4,bins.bx-dx0+1.4]);
   {const a=f.P(dx0,drive0),b=f.P(dx1,drive0);kerb(a.x,a.z,b.x,b.z,{gaps});}
   {const a=f.P(x0+2,drive1),b=f.P(x0+W-2,drive1);kerb(a.x,a.z,b.x,b.z);}
   for(const ex of exs){link('pv-asphalt',ex,walk1+.4,ex,drive0-.4,2.1,H(ex,h.z,150));const c=f.P(ex,(walk1+drive0)/2);claims.add('gateway',rect(c.x,c.z,2.2,drive0-walk1+3.4,f.yaw));}
   // Spurs to the street from both ends, where they reach it without crossing anything: the same road surface,
   // overlapping the street and the drive so the joins dissolve.
   for(const e of [-1,1]){
    const E=f.P(e<0?x0-ext+2.5:x0+W+ext-2.5,dm),{u:uE}=uvOf(E.x,E.z);
    for(const shift of [0,2,-2,4,-4]){
     const Rq=at(row,uE+shift,-.3,lot.side),len=Math.hypot(Rq.x-E.x,Rq.z-E.z);if(len<2||len>32)continue;
     const sh=segment(E.x,E.z,Rq.x,Rq.z,5);if(!free(sh,['building','trunk','pole','pipe','fence','fixture','well','gateway'],.2))continue;
     const ux=(Rq.x-E.x)/len,uz=(Rq.z-E.z)/len,R2={x:Rq.x+ux*1.4,z:Rq.z+uz*1.4},m={x:(E.x+R2.x)/2,z:(E.z+R2.z)/2};
     patch('pv-road',m.x,m.z,4.8,len+1.4,Math.atan2(ux,uz),{margin:.9,seed:H(m.x,m.z,144)});claims.add('drive',sh);break;
    }
   }
   // Parking along the near lane; lamp posts on the far side of the drive.
   for(let x=x0+1.5;x<x0+W-1;x+=2.7){const r=H(h.x+x,h.z,103);if(r>.55)continue;later.push(()=>{const q=f.P(x,drive0-1.3),yaw=f.yaw+(r<.27?Math.PI/2:-Math.PI/2),sh=carShape(q.x,q.z,yaw);if(!fits(sh,.15))return;claims.add('car',sh);props.push({kind:'car',x:q.x,z:q.z,y:ground(q.x,q.z),angle:yaw,r:H(x,h.z,104)});});}
   for(let x=x0+4;x<x0+W;x+=24){const q=f.P(x,drive1-.9);if(!free(circle(q.x,q.z,.35),[...SOLID,'drive','corridor']))continue;claims.add('pole',circle(q.x,q.z,.3));
    props.push({kind:'lamppost',x:q.x,z:q.z,y:ground(q.x,q.z),angle:f.yaw+Math.PI,r:0});const t=f.P(x,drive1-.9+1.52);props.push({kind:'lamp',x:t.x,y:ground(q.x,q.z)+8.3,z:t.z});}
  }
  if(bins){const {bx,o}=bins,pad=f.P(bx,z0-1.5);patch('pv-concrete',pad.x,pad.z,5.6,3.4,f.yaw,{margin:.5,lift:.05,tint:.9,seed:H(h.x,bx,147)});
   walls.push(rect(o.x,o.z,5.1,2.5,f.yaw));props.push({kind:'bins',x:o.x,z:o.z,y:ground(o.x,o.z),angle:f.yaw,r:0});
   if(drive&&bx>dx0+1&&bx<dx1-1)link('pv-concrete',bx,z0-4.1,bx,drive0-.3,2.6,H(bx,h.z,151));
   else{const wx=bins.e>0?x0+W+.6:x0-.6,zz=Math.min(z0-3.7,walk1+.9);link('pv-asphalt',bx,zz,wx,zz,1.8,H(bx,h.z,152));}}
  // Benches either side of each entrance and an urn, on the walk.
  for(let k=0;k<n;k++){const ex=x0+(k+.5)*W/n;
   for(const sx of [-1,1])if(H(h.x+k,sx,101)<.75)later.push(()=>{const q=f.P(ex+sx*2.5,z0-.9),sh=rect(q.x,q.z,1.95,.7,f.yaw);if(!fits(sh,.1))return;claims.add('prop',sh);walls.push(rect(q.x,q.z,1.9,.5,f.yaw));props.push({kind:'bench',x:q.x,z:q.z,y:ground(q.x,q.z),angle:f.yaw,r:H(k,sx,102)});});
   later.push(()=>{const b=f.P(ex+3.7,z0-.7),sh=circle(b.x,b.z,.3);if(!fits(sh,.1))return;claims.add('prop',sh);props.push({kind:'urn',x:b.x,z:b.z,y:ground(b.x,b.z),angle:H(k,h.x,108)*6.28,r:0});});
  }
  // Behind every other block: a playground on trodden sand (swing, slide, roundabout, arch ladder, sandbox with
  // a canopy, pull-up bars) with benches; drying posts nearby.
  if(r0<.6)later.push(()=>{const o=f.P(wallRect[0],z0+D+11.5),pg=rect(o.x,o.z,15,13,f.yaw);if(!free(pg,[...SOLID,'drive'],.3))return;claims.add('fixture',pg);
   const L=(lx,lz)=>f.P(wallRect[0]+lx,z0+D+11.5+lz),put=(kind,lx,lz,turn=0)=>{const q=L(lx,lz);props.push({kind,x:q.x,z:q.z,y:ground(q.x,q.z),angle:f.yaw+turn,r:0});};
   patch('pv-sand',o.x,o.z,14,12,f.yaw,{margin:1.1,lift:.03,seed:H(h.x,h.z,145)});
   put('swing',-3.6,-3.2);put('slide',4.2,-1.2,Math.PI/2);put('sandbox',-4.2,3.2);put('carousel',1.2,3.6);put('climber',5.4,4.4,Math.PI/2);
   {const a=L(4.2+1.4,-1.2),b=L(1.2,3.6),c=L(5.4,4.4);walls.push(rect(a.x,a.z,5.2,1.3,f.yaw),circle(b.x,b.z,1.05),rect(c.x,c.z,1.1,2.6,f.yaw));for(const lx of [-5.35,-1.85]){const q=L(lx,-3.2);walls.push(rect(q.x,q.z,.15,2,f.yaw));}}
   if(H(h.x,h.z,146)<.6)put('bars',-6.2,-.6,Math.PI/2);
   // A path round the block end (the one without bins) from the walk to the playground.
   {const e=bins?-bins.e:1,sx=e>0?x0+W+2.4:x0-2.4,A=[e>0?x0+W+1.2:x0-1.2,z0-1],B=[sx,z0+D+3.8],C=[wallRect[0]+e*3,z0+D+3.8],seg=(p,q)=>{const P0=f.P(...p),Q=f.P(...q);return segment(P0.x,P0.z,Q.x,Q.z,1.8);};
    if(free(seg(A,B),[...SOLID],.1)&&free(seg(B,C),[...SOLID],.1)){link('pv-asphalt',...A,...B,1.7,H(h.x,h.z,153));link('pv-asphalt',...B,...C,1.7,H(h.x,h.z,154));}}
   for(const k of [0,1])put('bench',-2.5+5.5*k,-6.1,Math.PI);
   for(const sx of [-6.5,-3])for(const sz of [-1.5,1.5]){const p=L(sx+16,sz+2);if(!free(circle(p.x,p.z,.2),[...SOLID,'drive']))continue;tube('metal',[p.x,ground(p.x,p.z),p.z],[p.x,ground(p.x,p.z)+2.2,p.z],.03,0x6b6f72,6,.03,true);}
  });
 }
 // Lock-up garages beyond the end of the panel-block street, on an asphalt apron.
 const micro=v.rows.find(r=>r.role==='micro');
 if(micro){const side=H(micro.offset,v.x,110)<.5?-1:1,n=8+Math.floor(H(v.x,v.z,111)*8),u0=micro.end+12,yaw0=rowYaw(micro,u0)+(side>0?0:Math.PI);
  const variant=['garage-a','garage-b','garage-c'][Math.floor(H(v.x,v.z,112)*3)];let last=u0,built=0;
  for(let i=0;i<n;i++){const u=u0+i*3.3,back=at(micro,u,9,side),sh=rect(back.x,back.z,3.25,6,rowYaw(micro,u));if(!fits(sh,.05)||!claims.free(sh,['drive','corridor']))break;claims.add('fixture',sh);
   const corners=[[-1.6,-3],[1.6,-3],[-1.6,3],[1.6,3]].map(([a,b])=>{const q=at(micro,u+a,9+b,side);return ground(q.x,q.z);});
   walls.push(rect(back.x,back.z,3.3,6,rowYaw(micro,u)));props.push({kind:H(u,i,113)<.2?['garage-a','garage-b','garage-c'][Math.floor(H(u,i,114)*3)]:variant,x:back.x,z:back.z,y:Math.min(...corners),angle:yaw0,r:0});last=u;built++;
   if(H(u,i,115)<.25)later.push(()=>{const c=at(micro,u,3.1,side),cy=rowYaw(micro,u)+(side>0?0:Math.PI),cs=carShape(c.x,c.z,cy);if(!fits(cs,.1))return;claims.add('car',cs);props.push({kind:'car',x:c.x,z:c.z,y:ground(c.x,c.z),angle:cy,r:H(u,i,116)});});}
  if(built){const q=at(micro,(u0+last)/2,2.9,side);patch('pv-asphalt',q.x,q.z,last-u0+5,6.2,yaw0,{soft:[0,1,0,1],margin:.9,tint:.9,seed:H(v.x,v.z,148)});}
 }
 // Village centre: a concrete bus shelter with a mosaic on the main street and a war memorial.
 if(Number.isFinite(v.centreU)&&v.type!=='farmstead'){const main=v.rows.find(r=>r.main),s=H(v.x,v.z,120)<.5?-1:1;
  const slabY=(q,w,d,yaw)=>{const c=Math.cos(yaw),sn=Math.sin(yaw),hs=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>ground(q.x+c*a*w/2+sn*b*d/2,q.z-sn*a*w/2+c*b*d/2));return {hi:Math.max(...hs),lo:Math.min(...hs)};};
  later.push(()=>{const dir=H(v.x,v.z,121)<.5?-1:1;let u=null;
   for(const k of [0,1,2,3,4,5,6,7]){const uu=v.centreU+dir*(28+10*H(v.x,v.z,122)+k*6)*(k%2?-1:1),qq=at(main,uu,2.2+.7,s),sh=rect(qq.x,qq.z,6.2,3.4,rowYaw(main,uu));if(claims.free(sh,[...SOLID.filter(k2=>k2!=='pavement'),'drive','corridor'],{margin:.2})){u=uu;claims.add('fixture',sh);break;}}
   if(u==null)return;const q=at(main,u,2.9,s),yaw=rowYaw(main,u)+(s>0?0:Math.PI),{hi,lo}=slabY(q,5.6,2.5,yaw);
   if(hi-lo>.06)box('concrete',q.x,lo-.15,q.z,5.62,hi-lo+.15,2.52,yaw,0xa9a59a);
   props.push({kind:'busstop',x:q.x,z:q.z,y:hi-.04,angle:yaw,r:0});{const c=Math.cos(yaw),sn=Math.sin(yaw),P=(lx,lz)=>({x:q.x+c*lx+sn*lz,z:q.z-sn*lx+c*lz}),b=P(0,1),l=P(-2.27,.25),r=P(2.27,.25);walls.push(rect(b.x,b.z,4.7,.2,yaw),rect(l.x,l.z,.2,1.35,yaw),rect(r.x,r.z,.2,1.35,yaw));}
   const a=at(main,u,.2,s);patch('pv-asphalt',(a.x+q.x)/2,(a.z+q.z)/2,6.4,2.4,yaw,{soft:[0,1,0,1],margin:.6,tint:.92,seed:H(u,s,149)});});
  later.push(()=>{const dir=H(v.x,v.z,123)<.5?-1:1;let q=null,u=null,dd=0;
   for(const k of [0,1,2,3,4,5,6,7,8,9]){const uu=v.centreU+dir*(12+6*H(v.x,v.z,124)+k*5)*(k%2?-1:1);for(const d of [5.2,6.5,8]){const qq=at(main,uu,d,-s),sh=rect(qq.x,qq.z,7.6,7.6,rowYaw(main,uu));if(claims.free(sh,[...SOLID,'drive'],{margin:.3})){q=qq;u=uu;dd=d;claims.add('fixture',sh);break;}}if(q)break;}
   if(!q)return;const yaw=rowYaw(main,u)+(-s>0?0:Math.PI),{hi,lo}=slabY(q,7.2,7.2,yaw);
   if(hi-lo>.06)box('concrete',q.x,lo-.15,q.z,7.22,hi-lo+.15,7.22,yaw,0xa9a59a);
   props.push({kind:'memorial',x:q.x,z:q.z,y:hi-.03,angle:yaw,r:0});{const c=Math.cos(yaw),sn=Math.sin(yaw),m={x:q.x+sn*.5,z:q.z+c*.5};walls.push(rect(m.x,m.z,2.1,2.1,yaw));}
   patch('pv-paver',q.x,q.z,10.5,10.5,yaw,{margin:1,lift:.03,seed:H(u,s,150)});
   if(dd>4){const m=at(main,u,(.15+dd-3.4)/2,-s);patch('pv-paver',m.x,m.z,2.6,dd-3.55,yaw,{soft:[0,1,0,1],margin:.6,seed:H(u,s,151)});}
   for(const [dx,dz] of [[-4.3,4.6],[4.3,4.6],[-4.6,-4.3],[4.6,-4.3]]){weed(q.x+dx,q.z+dz,H(dx,dz,125),2,1.2);}});
 }
 // Overhead heating mains along a town's panel-block street: two clad pipes (galvanised sheet over
 // insulation, banded every 1.2 m, here and there torn back to the brown wool) on concrete pedestals with
 // steel saddles and U-bolts; smooth elbows; a vertical expansion loop on long runs; where a drive or street
 // crosses they rise through portal frames (H-section columns on base plates, X-bracing) and cross on a
 // lattice girder. Concrete chambers where they leave the ground.
 for(const mn of v.mains||[]){
  const row=v.rows[mn.row],s=mn.side,P=(u,d,h)=>{const q=at(row,u,d,s);return [q.x,ground(q.x,q.z)+h,q.z];};
  const hit=u=>{const q=at(row,u,mn.d,s);return !claims.free(circle(q.x,q.z,1.1),['road','drive','gateway','fixture','building','car']);};
  const us=[];for(let u=mn.u0;u<=mn.u1;u+=1)us.push([u,hit(u)]);
  const spans=[];for(const [u,b] of us){if(!b)continue;const last=spans[spans.length-1];if(last&&u-last[1]<=4)last[1]=u;else spans.push([u,u]);}
  let u0=mn.u0,u1=mn.u1;for(const [a,b] of spans){if(a<=u0+4)u0=Math.max(u0,b+4);if(b>=u1-4)u1=Math.min(u1,a-4);}
  if(u1-u0<20)continue;
  const arches=spans.map(([a,b])=>[a-2.4,b+2.4]).filter(([a,b])=>a>u0+3&&b<u1-3);
  const low=.85,high=5.6,offs=[-.32,.32],r=.21;
  const archTop=([a,b])=>Math.max(...[a,b,(a+b)/2].map(x=>P(x,mn.d,0)[1]))+high;
  // Expansion loops on long free stretches (vertical П, 2.4 m up, 5 m across).
  const loops=[];{let last=u0;for(const [a,b] of [...arches,[u1,u1]]){for(let c=last+35;c<a-12;c+=70)loops.push([c-2.5,c+2.5]);last=b;}}
  const busy=u=>arches.some(([a,b])=>u>a-.8&&u<b+.8)||loops.some(([a,b])=>u>a-.8&&u<b+.8);
  // Pipe paths: up out of the chamber, along at `low` (straight between supports), over arches and loops.
  const supports=[];for(let x=u0+6;x<u1-2;x+=6)if(!busy(x))supports.push(x);
  for(const off of offs){const d=mn.d+off,pts=[P(u0,d,-.6),P(u0,d,low)];
   const events=[...supports.map(x=>[x,'s']),...arches.map(a=>[a[0],'a',a]),...loops.map(l=>[l[0],'l',l])].sort((p,q)=>p[0]-q[0]);
   for(const [x,kind,span] of events){
    if(kind==='s'){pts.push(P(x,d,low));continue;}
    const [a,b]=span,top=kind==='a'?archTop(span):Math.max(P(a,d,0)[1],P(b,d,0)[1])+low+2.4,A=P(a,d,low),B=P(b,d,low);
    pts.push(A,[A[0],top,A[2]],[B[0],top,B[2]],B);}
   pts.push(P(u1,d,low),P(u1,d,-.6));
   sweep('metal',pts,r,CLAD,14,{R:.75,seg:7});
   // Cladding bands, and torn patches where the brown insulation shows (short sweeps on the same path).
   let acc=0;for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i],L=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);if(L<1)continue;
    for(let t=(1.2-acc%1.2);t<L-.4;t+=1.2){const k=t/L,c=[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k],k2=(t+.035)/L,c2=[a[0]+(b[0]-a[0])*k2,a[1]+(b[1]-a[1])*k2,a[2]+(b[2]-a[2])*k2];
     sweep('metal',[c,c2],r+.008,BAND,14);
     if(H(c[0],c[2],161+off)<.045){const k3=Math.min(1,(t+.5+.6*H(c[0],c[2],162))/L),c3=[a[0]+(b[0]-a[0])*k3,a[1]+(b[1]-a[1])*k3,a[2]+(b[2]-a[2])*k3];sweep('metal',[c2,c3],r+.004,WOOL,14);}}
    acc+=L;
    if(Math.max(a[1]-ground(a[0],a[2]),b[1]-ground(b[0],b[2]))<2.5)claims.add('pipe',segment(a[0],a[2],b[0],b[2],1.1),'main');}
  }
  // Low supports: pedestal, steel channel across both pipes, a saddle and a U-bolt round each pipe.
  for(const x of supports){const g=P(x,mn.d,0),yaw=rowYaw(row,x),ty=g[1]+low-r-.1;
   pedestal(g[0],g[1],g[2],.34,.9,ty-g[1],yaw);
   const c0=P(x,mn.d-.55,0),c1=P(x,mn.d+.55,0);for(const y of [ty,ty+.09])beam([c0[0],y,c0[2]],[c1[0],y,c1[2]],.12,.012,STEEL);beam([c0[0],ty+.09,c0[2]],[c1[0],ty+.09,c1[2]],.012,.09,STEEL);
   for(const off of offs){const q=P(x,mn.d+off,0),cy=g[1]+low,ax=[Math.cos(yaw),0,-Math.sin(yaw)],across=[Math.sin(yaw),0,Math.cos(yaw)],arc=[],sad=[];
    for(let k=0;k<=6;k++){const a=Math.PI*k/6;arc.push([q[0]+across[0]*Math.cos(a)*(r+.02),cy+Math.sin(a)*(r+.02),q[2]+across[2]*Math.cos(a)*(r+.02)]);}void sad;void ax;
    arc.unshift([arc[0][0],ty+.09,arc[0][2]]);arc.push([arc[arc.length-1][0],ty+.09,arc[arc.length-1][2]]);sweep('metal',arc,.009,0x3b3f3e,4);
    box('metal',q[0],ty+.09,q[2],.16,cy-r-(ty+.09)+.04,.3,yaw,STEEL);}}
  // Expansion loops: a slim frame under the top of each loop.
  for(const [a,b] of loops)for(const u of [a,b]){const g=P(u,mn.d,0),yaw=rowYaw(row,u),top=Math.max(P(a,mn.d,0)[1],P(b,mn.d,0)[1])+low+2.4;
   for(const dd of [-.62,.62]){const q=P(u,mn.d+dd,0);hcol(q[0],q[1],q[2],top-r-.12,yaw,.14);}
   const c0=P(u,mn.d-.7,0),c1=P(u,mn.d+.7,0);beam([c0[0],top-r-.12,c0[2]],[c1[0],top-r-.12,c1[2]],.14,.14,STEEL);
   pedestal(g[0],g[1],g[2],.34,.9,low-r-.1,yaw);}
  // Portals at both ends of each crossing and the lattice girder between them.
  for(const span of arches){const [a,b]=span,top=archTop(span),beamY=top-r-.18;
   for(const u of [a,b]){const yaw=rowYaw(row,u);
    for(const dd of [-.85,.85]){const q=P(u,mn.d+dd,0);box('concrete',q[0],q[1]-.35,q[2],.7,.4,.7,yaw,CONC);hcol(q[0],q[1]+.05,q[2],beamY,yaw);}
    const c0=P(u,mn.d-.95,0),c1=P(u,mn.d+.95,0);beam([c0[0],beamY,c0[2]],[c1[0],beamY,c1[2]],.2,.2,STEEL);
    const l0=P(u,mn.d-.85,0),l1=P(u,mn.d+.85,0),yb=Math.max(l0[1],l1[1])+.6;
    tube('metal',[l0[0],yb,l0[2]],[l1[0],beamY-.4,l1[2]],.018,STEEL,6);tube('metal',[l1[0],yb,l1[2]],[l0[0],beamY-.4,l0[2]],.018,STEEL,6);
    beam([l0[0],yb-.04,l0[2]],[l1[0],yb-.04,l1[2]],.012,.08,STEEL);}
   const panels=Math.max(2,Math.round((b-a)/1.6)),yb=beamY+.02,yt=top+r+.35;
   for(const dd of [-.7,.7]){const A=P(a,mn.d+dd,0),B=P(b,mn.d+dd,0);
    for(const y of [yb,yt])beam([A[0],y,A[2]],[B[0],y,B[2]],.07,.07,STEEL);
    for(let k=0;k<=panels;k++){const u=a+(b-a)*k/panels,q=P(u,mn.d+dd,0);box('metal',q[0],yb,q[2],.05,yt-yb,.05,rowYaw(row,u),STEEL);
     if(k<panels){const u2=a+(b-a)*(k+1)/panels,q2=P(u2,mn.d+dd,0),up=k<panels/2;tube('metal',[q[0],up?yb:yt,q[2]],[q2[0],up?yt:yb,q2[2]],.022,STEEL,6);}}}
   for(let k=0;k<=panels;k++){const u=a+(b-a)*k/panels,l=P(u,mn.d-.7,0),rr=P(u,mn.d+.7,0);beam([l[0],yb,l[2]],[rr[0],yb,rr[2]],.08,.06,STEEL);beam([l[0],yt,l[2]],[rr[0],yt,rr[2]],.05,.05,STEEL);}
  }
  // Chambers where the pipes leave the ground: rendered concrete with a lid and a hatch.
  for(const u of [u0,u1]){const g=P(u,mn.d,0),yaw=rowYaw(row,u);pedestal(g[0],g[1]-.1,g[2],1.9,2.1,.55,yaw);box('metal',g[0]+Math.cos(yaw)*.4,g[1]+.45,g[2]-Math.sin(yaw)*.4,.7,.03,.7,yaw,0x4a4e4d);claims.add('pipe',circle(g[0],g[2],1.1),'chamber');}
 }
 // Under the trees (walking view): leaf litter and bare soil out to about the crown, wider under groups, with a
 // fallen branch or an old stump here and there.
 if(opts.walk){const T=v.gardenTrees||[];for(const t of T){
  const h=t.height??10,group=T.filter(o=>o!==t&&Math.abs(o.x-t.x)<9&&Math.abs(o.z-t.z)<9).length;
  if(!claims.free(circle(t.x,t.z,.5),['road','building','pavement']))continue;
  const R=Math.min(6.5,Math.max(1.6,h*(t.sp===2?.1:.21)*(group>=2?1.4:1)));
  patch('pv-litter',t.x,t.z,2*R,2*R,(t.s||0)*6.283,{round:true,margin:R*.4,lift:.022,seed:t.r||0,tint:.95,
   mound:claims.free(circle(t.x,t.z,R*.7),['road','drive','building','pavement'])? .056+.065*(t.s||0) : 0});
  if(group>=2&&H(t.x,t.z,170)<.4)later.push(()=>{const a=H(t.x,t.z,171)*6.283,dd=1.2+R*.7*H(t.x,t.z,172),x=t.x+Math.cos(a)*dd,z=t.z+Math.sin(a)*dd,kind=H(t.x,t.z,173)<.22?'stump':H(t.x,t.z,174)<.5?'branch-a':'branch-b',sh=circle(x,z,kind==='branch-a'?1.2:.8);
   if(!fits(sh,.1)||!claims.free(sh,['drive','corridor']))return;claims.add('prop',sh);props.push({kind,x,z,y:ground(x,z)-.03,angle:H(t.x,t.z,175)*6.283,r:0});});
 }}
 // Towns: furniture along the pavements of the main and the panel-block street (benches facing the road with
 // an urn beside them, a kiosk near the centre), and the lawns between blocks put to use: a fenced sports
 // box (football or basketball), yard tables, now and then a second small playground.
 if(v.type==='town'){
  const ALL=[...SOLID,'drive','road','pavement','corridor','gateway'];
  for(const pv of v.pavements||[]){const row=v.rows[pv.row],s=pv.side,yaw=rowYaw(row,(pv.u0+pv.u1)/2);
   let kioskDone=!row.main||!Number.isFinite(v.centreU);
   for(let u=pv.u0+12;u<pv.u1-6;u+=kioskDone?22:7){
    const d=pv.d1+.75,q=at(row,u,d,s),y=rowYaw(row,u)+(s>0?Math.PI:0),sh=rect(q.x,q.z,2.2,.9,rowYaw(row,u));
    if(!kioskDone&&Math.abs(u-v.centreU)<90){const kq=at(row,u,pv.d1+1.4,s),ks=rect(kq.x,kq.z,3.2,2.6,rowYaw(row,u));
     if(claims.free(ks,ALL.filter(k=>k!=='pavement'&&k!=='drive'),{margin:.3})){claims.add('prop',ks);walls.push(rect(kq.x,kq.z,2.8,2.1,rowYaw(row,u)));props.push({kind:'kiosk',x:kq.x,z:kq.z,y:ground(kq.x,kq.z),angle:rowYaw(row,u)+(s>0?0:Math.PI),r:0});
      const pq=at(row,u,pv.d1+.6,s);patch('pv-asphalt',pq.x,pq.z,4.2,1.6,rowYaw(row,u),{margin:.5,lift:.05,seed:H(u,s,180)});kioskDone=true;continue;}}
    if(H(u,s,181)>.62||!claims.free(sh,ALL,{margin:.2}))continue;
    claims.add('prop',sh);walls.push(rect(q.x,q.z,1.9,.5,rowYaw(row,u)));props.push({kind:'bench',x:q.x,z:q.z,y:ground(q.x,q.z),angle:y,r:0});
    const uq=at(row,u+1.5,d,s);if(claims.free(circle(uq.x,uq.z,.3),ALL,{margin:.1})){claims.add('prop',circle(uq.x,uq.z,.3));props.push({kind:'urn',x:uq.x,z:uq.z,y:ground(uq.x,uq.z),angle:H(u,s,182)*6.28,r:0});}
    void yaw;}
  }
  const blocks=v.homes.filter(h=>h.kind==='apartment'&&h.rects);let boxes=0,tables=0,yards=0;
  for(const h of blocks){const [cx,cz,W,D]=h.rects[0],f=frame(h);
   for(const [lx,lz] of [[cx,cz+D/2+25],[cx-W/2-19,cz],[cx+W/2+19,cz],[cx,cz-D/2-26],[cx-W/2-15,cz+D/2+18],[cx+W/2+15,cz+D/2+18]]){
    const o=f.P(lx,lz),gy=ground(o.x,o.z);
    if(boxes<2&&H(h.x,lx+lz,183)<.7){const sh=rect(o.x,o.z,26,16,f.yaw);
     if(claims.free(sh,[...ALL,'fixture','prop'],{margin:1.5})&&Math.abs(ground(o.x+8,o.z)-gy)<.8&&Math.abs(ground(o.x,o.z+6)-gy)<.6){
      claims.add('fixture',sh);boxes++;const foot=H(h.x,lz,184)<.6,P=(a,b)=>f.P(lx+a,lz+b);
      patch('pv-asphalt',o.x,o.z,24,14,f.yaw,{margin:.9,lift:.05,tint:.95,seed:H(h.x,lz,185)});
      // Chain-link on low posts all round, a gap at one corner to walk in.
      const run=(a,b,c,d2)=>{const A=P(a,b),Bq=P(c,d2);panel('chain',A.x,A.z,Bq.x,Bq.z,2.4,0x8d918f,{lift:.05});walls.push(segment(A.x,A.z,Bq.x,Bq.z,.1));
       const L=Math.hypot(Bq.x-A.x,Bq.z-A.z),n=Math.max(1,Math.round(L/3));for(let i=0;i<=n;i++){const x=A.x+(Bq.x-A.x)*i/n,z=A.z+(Bq.z-A.z)*i/n,yy=ground(x,z);tube('metal',[x,yy-.1,z],[x,yy+2.5,z],.035,0x5a5e5c,8,.035,true);}};
      run(-12.5,-7.5,10.5,-7.5);run(12.5,-7.5,12.5,7.5);run(12.5,7.5,-12.5,7.5);run(-12.5,7.5,-12.5,-7.5);
      if(foot)for(const e of [-1,1]){const q=P(e*11.3,0);props.push({kind:'goal',x:q.x,z:q.z,y:ground(q.x,q.z),angle:f.yaw+(e>0?Math.PI/2:-Math.PI/2),r:0});}
      else for(const e of [-1,1]){const q=P(e*11.2,0);props.push({kind:'hoop',x:q.x,z:q.z,y:ground(q.x,q.z),angle:f.yaw+(e>0?Math.PI/2:-Math.PI/2),r:0});}
      for(const k of [-1,1]){const q=P(k*5,-9.3);if(claims.free(rect(q.x,q.z,2,.7,f.yaw),ALL,{margin:.1})){claims.add('prop',rect(q.x,q.z,2,.7,f.yaw));props.push({kind:'bench',x:q.x,z:q.z,y:ground(q.x,q.z),angle:f.yaw,r:0});}}
      continue;}}
    if(tables<6&&H(h.x,lx-lz,186)<.5){const sh=rect(o.x,o.z,3,2.6,f.yaw);
     if(claims.free(sh,[...ALL,'fixture','prop'],{margin:.5})){claims.add('fixture',sh);tables++;walls.push(rect(o.x,o.z,1.6,2,f.yaw));
      props.push({kind:'domino',x:o.x,z:o.z,y:gy,angle:f.yaw+H(h.x,lz,187)*.6-.3,r:0});patch('pv-dirt',o.x,o.z,4.2,3.8,f.yaw,{round:true,margin:1,lift:.03,seed:H(h.x,lz,188)});continue;}}
    if(yards<3&&H(h.x,lx*lz,189)<.35){const sh=rect(o.x,o.z,9,7,f.yaw);
     if(claims.free(sh,[...ALL,'fixture','prop'],{margin:.8})){claims.add('fixture',sh);yards++;const P=(a,b)=>f.P(lx+a,lz+b);
      patch('pv-sand',o.x,o.z,8,6,f.yaw,{margin:1,lift:.03,seed:H(h.x,lz,190)});
      for(const [kind,a,b,t] of [['swing',-1.8,-1,0],['sandbox',2.2,1,0]]){const q=P(a,b);props.push({kind,x:q.x,z:q.z,y:ground(q.x,q.z),angle:f.yaw+t,r:0});}
      {const q=P(-1.8,-1);walls.push(rect(q.x,q.z,3.6,.2,f.yaw));}
      const bq=P(0,-3.6);props.push({kind:'bench',x:bq.x,z:bq.z,y:ground(bq.x,bq.z),angle:f.yaw+Math.PI,r:0});}}
   }
  }
 }
 // Movable things last, so they fit around everything fixed.
 for(const f of later)f();
 // Scattered weeds and dandelions across the verges.
 for(const row of v.rows){if(row.role!=='street')continue;for(let u=row.start;u<row.end;u+=1.7)for(const s of [-1,1]){const r=H(u,s,52);if(r>.45)continue;const q=at(row,u+(H(u,s,53)-.5)*1.5,.6+2.6*H(u,s,54),s);weed(q.x,q.z,H(u,s,55),r<.3?2:1,.6+.6*H(u,s,56));}}
 let obstacles;
 if(opts.walk){
  // After all ordinary claims, fill at most one narrow strip per occupied block.
  // Reject steep ground, kerb cuts and the entire approach to every entrance.
  for(const h of v.homes){
   if(h.kind!=='apartment'||!h.rects?.length)continue;
   const f=frame(h),[cx,cz,w,d]=h.rects[0],front=cz-d/2;
   const doors=h.rects.slice(1),edge=Math.min(...h.rects.map(a=>a[1]-a[3]/2))-1;
   for(const [kind,prob,span,depth,offset] of [['marigolds',.68,2.4,.88,edge-.5],['cycle',.39,1.86,.63,front-.36]]){
    if(H(h.x,h.z,201+span*10)>prob)continue;
    const side=H(h.x,h.z,212+span)<.5?1:-1;
    for(const sign of [side,-side]){
     const lx=cx+sign*(w/2-3.2);
     if(doors.some(a=>Math.abs(a[0]-lx)<a[2]/2+1.65))continue;
     const q=f.P(lx,offset),sh=rect(q.x,q.z,span,depth,f.yaw);
     if(!free(sh,kind==='cycle'?SOLID:[...SOLID,'drive'],.02))continue;
     const y=ground(q.x,q.z),steep=[-1,1].some(s=>{
      const r=f.P(lx+s*span*.47,offset);
      return Math.abs(ground(r.x,r.z)-y)>.07;
     });
     if(steep)continue;
     const p=kind==='cycle'?f.P(lx,front-.08):q;
     claims.add('prop',sh);walls.push(sh);
     props.push({kind,x:p.x,z:p.z,y:y+(kind==='cycle'?.043:0),angle:f.yaw,r:0});
     if(kind==='marigolds')areas.push(q.x,q.z,span,depth,f.yaw,0);
     break;
    }
   }
  }
  // Shortcuts from the edge of a communal lawn to the nearest existing walk.
  // Route to the actual rectangle edge, never through private fencing or a road.
  const walks=claims.all.filter(c=>['drive','pavement'].includes(c.kind)&&c.shape.type==='rect');
  const blocked=[...SOLID,'drive','trail'];
  for(const p of props){
   if(!['domino','sandbox','busstop','well'].includes(p.kind))continue;
   const starts=p.kind==='sandbox'?3.3:p.kind==='domino'?1.8:1.2;
   const options=[];
   for(const {shape:r} of walks){
    const x=p.x-r.x,z=p.z-r.z;
    if(Math.abs(x)+Math.abs(z)>2*(r.hw+r.hd+22))continue;
    const a=Math.max(-r.hw,Math.min(r.hw,x*r.c-z*r.s)),b=Math.max(-r.hd,Math.min(r.hd,x*r.s+z*r.c));
    const dx=r.x+a*r.c+b*r.s-p.x,dz=r.z-a*r.s+b*r.c-p.z,len=Math.hypot(dx,dz);
    if(len>starts+2&&len<22)options.push({dx,dz,len,r});
   }
   options.sort((a,b)=>a.len-b.len);
   for(const {dx,dz,len,r} of options.slice(0,5)){
    const point=t=>({x:p.x+dx*t/len,z:p.z+dz*t/len});
    const a=point(starts),b=point(len+.18),m=point((starts+len)/2);
    const sh=segment(a.x,a.z,b.x,b.z,1.02);
    if(!claims.free(sh,blocked,{margin:.1,except:c=>c.shape===r||
       (c.kind==='fixture'&&Math.hypot(c.shape.x-p.x,c.shape.z-p.z)<.5)}))continue;
    if(Math.abs(ground(a.x,a.z)-ground(b.x,b.z))>.15*len)continue;
    claims.add('trail',sh);
    patch('pv-dirt',m.x,m.z,.9+.33*H(p.x,p.z,221),len-starts+.6,Math.atan2(dx,dz),
     {margin:.45,lift:.026,step:.29,wear:.029,tint:1.08,seed:H(p.x,p.z,222)});
    break;
   }
  }
  // Pockets of shade against the ends of blocks. Avoid openings and the
  // cultivated street fronts, keep the middle of each lawn open.
  for(const h of v.homes){
   if(!h.rects?.length||!['public','apartment','house'].includes(h.kind))continue;
   const f=frame(h),[cx,cz,w,d]=h.rects[0];
   for(const side of [-1,1]){
    if(H(h.x+side,h.z,228)>.57)continue;
    for(let i=0;i<4;i++){
     const r=H(h.x+i,h.z+side,229),type=i===0&&r<.42?3:r<.63?1:2;
     const q=f.P(cx+side*(w/2+1.18+.68*r),cz+d/2-.66*i);
     if(claims.free(circle(q.x,q.z,type===3?.53:.22),[...SOLID,'drive','trail']))
      weed(q.x,q.z,H(q.x,q.z,230),type,.61+.48*r);
    }
   }
  }
  // Isolated young shoots near established trees. They remain understorey,
  // with no new canopy or trunk in the shared world data.
  for(const t of v.gardenTrees||[]){
   if(t.height<8||t.r>.12)continue;
   const a=t.s*6.283,dist=2.3+t.r*7,x=t.x+Math.cos(a)*dist,z=t.z+Math.sin(a)*dist;
   if(!claims.free(circle(x,z,.75),[...SOLID,'drive','trail','corridor']))continue;
   props.push({kind:'sapling',x,z,y:ground(x,z),angle:a,scale:.62+.44*H(x,z,231),r:0});
  }
  for(const p of props)if(p.kind==='car')areas.push(p.x,p.z,1.87,4.15,p.angle,0);
  // Transfer the same ground shapes that were used to build the visible tile.
  // Don't transfer the lot and model references from the placement audit.
  obstacles=claims.all.filter(c=>['fence','well','pole','pipe'].includes(c.kind)).map(c=>c.shape).concat(walls);
  const clear=['road','pavement','building','gateway','fixture','prop','drive','trail','car'];
  let n=0;
  for(let i=0;i<weeds.length;i+=6){
   if(!claims.free(circle(weeds[i],weeds[i+2],.22),clear))continue;
   for(let k=0;k<6;k++)weeds[n++]=weeds[i+k];
  }
  weeds.length=n;
 }
 return {attached,obstacles,areas:areas?new Float32Array(areas):null,links:[...links.values()].filter(l=>l.lot>=0),weeds:new Float32Array(weeds),batches:K.finish(),props,poles:pairs.reduce((a,b)=>a+b,0),gasified,...(opts.audit?{claims:claims.all}:{})};
}


// Connections of each house (main thread): the service drop from the pole bracket to a bracket on the
// street-facing wall, and the gas branch from the main to the wall with its riser and meter. walls:
// per link, the wall's ends in world space (a, b at ground level), outward normal and the eave height.
export function houseLinks(world,v,links,walls){
 const K=makeKit(world),{ground,box,tube,sweep,cable}=K,attached=[];
 const frame=(x,z)=>{const lx=x-v.x,lz=z-v.z,u=lx*v.co+lz*v.si;return {u,w:-lx*v.si+lz*v.co-v.curve(u)};};
 for(let i=0;i<links.length;i++){
  const l=links[i],wall=walls[i];if(!wall)continue;const lot=v.lots[l.lot];if(!lot)continue;
  const before=K.counts();try{
  const {a,b,out,eave,y}=wall,len=Math.hypot(b[0]-a[0],b[2]-a[2]);if(len<2)continue;
  const along=[(b[0]-a[0])/len,(b[2]-a[2])/len],onWall=t=>[a[0]+along[0]*t,y,a[2]+along[1]*t],yaw=-Math.atan2(along[1],along[0]);
  if(l.pole){
   // Anchor on the wall nearest to the pole, kept off the corners, just under the eave.
   const p=l.pole,t=Math.max(.7,Math.min(len-.7,(p[0]-a[0])*along[0]+(p[2]-a[2])*along[1])),q=onWall(t),hy=y+eave-.35;
   const A=[q[0]+out[0]*.32,hy,q[2]+out[1]*.32];
   box('metal',q[0]+out[0]*.16,hy-.04,q[2]+out[1]*.16,.05,.05,.32,yaw,0x3a3a3a);tube('concrete',[A[0],hy-.06,A[2]],[A[0],hy+.06,A[2]],.03,0xe6e3dc,5);
   cable(p,A,.18+.004*Math.hypot(p[0]-A[0],p[2]-A[2]),.014,0x1d1c1b,7);
  }
  if(l.gas){
   const row=v.rows[l.gas.row],side=l.gas.side,[f0,f1]=l.gas.forbid;
   // Pick a point on the wall whose street position is clear of the gate and wicket.
   const ua=frame(a[0],a[2]).u,ub=frame(b[0],b[2]).u,cands=[.9,len-.9,len*.5,1.6,len-1.6].map(t=>({t,u:ua+(ub-ua)*t/len})).filter(c=>c.u<f0||c.u>f1);
   if(!cands.length)continue;const c=cands[0],W=onWall(c.t),h=l.gas.h,wu=frame(W[0],W[2]).u;
   const m=v.point(wu,v.rowAt(row,wu)+side*(row.width/2+l.gas.d)),my=ground(m.x,m.z);
   const P0=[m.x,my+h,m.z],P1=[W[0]+out[0]*.14,y+Math.max(h,1.6),W[2]+out[1]*.14],P2=[P1[0],y+1.35,P1[2]];
   const run=Math.hypot(P1[0]-P0[0],P1[2]-P0[2]);if(run<.5||run>40)continue;
   // Horizontal at the main's height (above the fence), then down the wall to the meter and into the wall.
   // One continuous pipe with elbows: from a tee on the main, across above the fence, down the wall, into it.
   const Pm=[P1[0],P0[1],P1[2]],Wq=[W[0],P2[1],W[2]],GASY=0xd8b21e;
   sweep('metal',Math.abs(Pm[1]-P2[1])>.05?[P0,Pm,P2,Wq]:[P0,Pm,Wq],.026,GASY,8,{R:.12,seg:4});
   tube('metal',[P0[0],P0[1]-.06,P0[2]],[P0[0],P0[1]+.06,P0[2]],.04,0xb59318,8,.04,true);
   // At the wall: a sleeve where it enters, a shut-off valve with a red lever, the regulator, and the meter in a
   // yellow steel cabinet with a door, louvres and a little window.
   const ox=out[0],oz=out[1],cx=P2[0]+ox*.08,cz=P2[2]+oz*.08,cy=P2[1]-.62;
   tube('metal',[W[0]+ox*.03,P2[1],W[2]+oz*.03],[W[0]-ox*.02,P2[1],W[2]-oz*.02],.045,0x8f9391,10,.045,true);
   tube('metal',[P2[0],P2[1]+.25,P2[2]],[P2[0],P2[1]+.37,P2[2]],.042,0xc9a01c,10,.042,true);box('metal',P2[0]+ox*.06,P2[1]+.3,P2[2]+oz*.06,.03,.025,.16,yaw,0xb02a22);
   tube('metal',[P2[0],P2[1]-.05,P2[2]],[P2[0],P2[1]-.2,P2[2]],.065,0x9a9c98,12,.065,true);tube('metal',[P2[0],P2[1]-.2,P2[2]],[P2[0],P2[1]-.26,P2[2]],.065,0x9a9c98,12,.02,true);
   box('metal',cx,cy-.25,cz,.42,.5,.24,yaw,0xc9a61c);box('metal',cx+ox*.125,cy-.23,cz+oz*.125,.36,.44,.012,yaw,0xd2b026);
   for(let k=0;k<4;k++)box('metal',cx+ox*.132,cy-.2+k*.035,cz+oz*.132,.2,.008,.006,yaw,0x6b5a1a);
   box('metal',cx+ox*.133,cy+.06,cz+oz*.133,.12,.06,.004,yaw,0x3c4448);box('metal',cx+ox*.132-Math.cos(yaw)*.13,cy-.05,cz+oz*.132+Math.sin(yaw)*.13,.02,.04,.01,yaw,0x2b2b2b);
   // Posts under the branch about every 3 m (not under the fence line): tube, base plate, cradle.
   for(let t=2.4;t<run-1.2;t+=3){const x=P0[0]+(Pm[0]-P0[0])*t/run,z=P0[2]+(Pm[2]-P0[2])*t/run,gy=ground(x,z);if(Math.abs(t-(lot.fence-l.gas.d))<.8)continue;
    box('concrete',x,gy-.18,z,.2,.2,.2,yaw,0x9f9b91);tube('metal',[x,gy,z],[x,P0[1]-.05,z],.022,0x4c4e50,8,.022,true);box('metal',x,P0[1]-.05,z,.04,.025,.12,yaw,0x4c4e50);}
  }
  }finally{K.since(before,i,attached);}
 }
 // attached: [link index, material, first vertex, vertex count] of what each link put on its house.
 const out=K.finish();Object.defineProperty(out,'attached',{value:attached,enumerable:false});return out;
}
// Shared deterministic placement for rendering and aircraft contact.
export function populateYard(world,v,life,yardArt,yard){
 const addProp=(kind,u,w,seed)=>{
  const pool=yardArt.filter(a=>a.kind===kind);if(!pool.length)return;
  const a=pool[Math.min(pool.length-1,Math.floor(seed*pool.length))],q=v.point(u,w);
  const list=yard.get(a)||[];list.push({...q,y:nearGroundHeight(world,q.x,q.z)-.035,angle:-v.angle+seed*Math.PI*2,scale:a.scale*(.85+.22*seed)});yard.set(a,list);
 };
 for(const lot of v.lots){
  if(!isHomestead(lot.kind))continue;
  const r=lot.style,side=lot.side,off=lot.width*.34,front=lot.front+side*((lot.fence??0)+Math.max(.8,(lot.setback-(lot.fence??0))*.45));
  if(r>.16)addProp('plant',lot.u-off,front,r);
  if(r>.60)addProp('plant',lot.u+off,front,1-r);
  if(r>.35&&r<.8)addProp('planter',lot.u+off,front,r);
  if(r>.83)addProp('seat',lot.u+off,front,r);
  if(r<.25)addProp('container',lot.u-off,lot.v+side*lot.depth*.26,r);
 }
 // Yard life placed by village-life: benches at the gates, barrels, gas cylinders, chairs, tables, bins, ladders.
 for(const p of life.props){
  if(p.kind==='car')continue;
  const pool=yardArt.filter(a=>a.kind===p.kind);if(!pool.length)continue;
  const a=pool[Math.min(pool.length-1,Math.floor(p.r*pool.length))],list=yard.get(a)||[];
  list.push({x:p.x,y:p.y-.02,z:p.z,angle:p.angle,scale:a.scale*(.94+.12*p.r)});yard.set(a,list);
 }
}
