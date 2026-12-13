// Street-level detail of a settlement for near tiles: fences and gates, concrete utility poles with
// sagging wires and service drops, street lamps, yellow above-ground gas pipes with arches over the
// gates and risers to each house, wells and woodpiles, plus placements for small props.
// Pure geometry data (no Three.js): batches of positions/normals/uvs/colours by material key.
// Generic, fictional; follows the common post-war pattern of villages in Ukraine and its neighbours.
import {nearGroundHeight,hash} from './countryside-layout.mjs';
import {isHomestead} from './settlement-catalog.mjs';

const linear=hex=>[(hex>>16)&255,(hex>>8)&255,hex&255].map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;});
export const LIFE_MATERIALS=Object.freeze(['picket','sheet','chain','metal','concrete','wood','wire']);
// Texture tile sizes in metres (u along, v up) used by the materials' maps.
export const LIFE_TILES=Object.freeze({picket:[1,1.5],sheet:[1.15,2],chain:[.5,.5],wood:[2,1.5],concrete:[2,2],metal:[1,1],wire:[1,1]});
const PICKET_PAINT=[0x4f7a45,0x3f6a96,0x8a5a36,0xb9b3a4,0x9a4535,0xe0dccd,0x5c8f8a,0xc2b07a];
const SHEET_PAINT=[0x6e4330,0x35603f,0x35577f,0x7c3128,0xa3a8a6,0x5b5d5f];
const GAS=0xd8b21e;

export function villageLife(world,v,opts={}){
 const seed=world.seed,B={},props=[],ground=(x,z)=>nearGroundHeight(world,x,z,0);
 // Weeds near the camera: [x,y,z,rotation,scale,type] (0 nettle, 1 weed, 2 dandelion, 3 tall shrub).
 const weeds=[];const weed=(x,z,r,type,scale)=>weeds.push(x,ground(x,z)-.03,z,r*6.283,scale,type);
 // Growable typed arrays per material (plain array pushes were the main cost).
 const batch=k=>B[k]??={n:0,cap:0,position:null,normal:null,uv:null,color:null};
 function reserve(t,add){if(t.n+add<=t.cap)return;const cap=Math.max(1024,(t.n+add)*2),grow=(a,w)=>{const b=new Float32Array(cap*w);if(a)b.set(a.subarray(0,t.n*w));return b;};t.position=grow(t.position,3);t.normal=grow(t.normal,3);t.uv=grow(t.uv,2);t.color=grow(t.color,3);t.cap=cap;}
 const H=(a,b,k)=>hash(Math.round(a*7.31),Math.round(b*3.17),seed+k);
 function tri(k,a,b,c,n,ua,ub,uc,col){
  const t=batch(k);reserve(t,3);const i=t.n,P=t.position,N=t.normal,U=t.uv,C=t.color;t.n+=3;
  let o=i*3;P[o]=a[0];P[o+1]=a[1];P[o+2]=a[2];P[o+3]=b[0];P[o+4]=b[1];P[o+5]=b[2];P[o+6]=c[0];P[o+7]=c[1];P[o+8]=c[2];
  for(let j=0;j<9;j+=3){N[o+j]=n[0];N[o+j+1]=n[1];N[o+j+2]=n[2];C[o+j]=col[0];C[o+j+1]=col[1];C[o+j+2]=col[2];}
  o=i*2;U[o]=ua[0];U[o+1]=ua[1];U[o+2]=ub[0];U[o+3]=ub[1];U[o+4]=uc[0];U[o+5]=uc[1];
 }
 function quad(k,a,b,c,d,n,ua,ub,uc,ud,col){tri(k,a,b,c,n,ua,ub,uc,col);tri(k,a,c,d,n,ua,uc,ud,col);}
 const tile=k=>LIFE_TILES[k]||[1,1];
 // Box with yaw (rotation about y, like Object3D.rotation.y), base at y; metric UVs.
 function box(k,x,y,z,w,h,d,yaw,hex){
  const c=Math.cos(yaw),s=Math.sin(yaw),col=linear(hex),[tu,tv]=tile(k);
  const P=(lx,ly,lz)=>[x+c*lx+s*lz,y+ly,z-s*lx+c*lz],N=(nx,ny,nz)=>[c*nx+s*nz,ny,-s*nx+c*nz];
  const X=w/2,Z=d/2;
  const faces=[[[-X,0,Z],[X,0,Z],[X,h,Z],[-X,h,Z],[0,0,1],w,h],[[X,0,-Z],[-X,0,-Z],[-X,h,-Z],[X,h,-Z],[0,0,-1],w,h],
   [[X,0,Z],[X,0,-Z],[X,h,-Z],[X,h,Z],[1,0,0],d,h],[[-X,0,-Z],[-X,0,Z],[-X,h,Z],[-X,h,-Z],[-1,0,0],d,h],
   [[-X,h,Z],[X,h,Z],[X,h,-Z],[-X,h,-Z],[0,1,0],w,d]];
  for(const [a,b,cc,dd,n,fw,fh] of faces)quad(k,P(...a),P(...b),P(...cc),P(...dd),N(...n),[0,0],[fw/tu,0],[fw/tu,fh/tv],[0,fh/tv],col);
 }
 // Open tube between two points (pipes, wires, poles).
 function tube(k,p,q,r,hex,sides=6,r2=r){
  const d=[q[0]-p[0],q[1]-p[1],q[2]-p[2]],len=Math.hypot(...d);if(len<1e-4)return;const a=d.map(x=>x/len);
  const ref=Math.abs(a[1])<.9?[0,1,0]:[1,0,0];
  let u=[a[1]*ref[2]-a[2]*ref[1],a[2]*ref[0]-a[0]*ref[2],a[0]*ref[1]-a[1]*ref[0]];const ul=Math.hypot(...u);u=u.map(x=>x/ul);
  const w=[a[1]*u[2]-a[2]*u[1],a[2]*u[0]-a[0]*u[2],a[0]*u[1]-a[1]*u[0]],col=linear(hex);
  for(let i=0;i<sides;i++){
   const t0=i/sides*Math.PI*2,t1=(i+1)/sides*Math.PI*2,n0=u.map((x,j)=>Math.cos(t0)*x+Math.sin(t0)*w[j]),n1=u.map((x,j)=>Math.cos(t1)*x+Math.sin(t1)*w[j]);
   const A=p.map((x,j)=>x+n0[j]*r),Bp=p.map((x,j)=>x+n1[j]*r),C=q.map((x,j)=>x+n1[j]*r2),D=q.map((x,j)=>x+n0[j]*r2),nm=n0.map((x,j)=>(x+n1[j])/2);
   quad(k,A,Bp,C,D,nm,[i/sides,0],[(i+1)/sides,0],[(i+1)/sides,len],[i/sides,len],col);
  }
 }
 // Sagging cable between two points (parabolic approximation of a catenary).
 function cable(p,q,sag,r=.012,hex=0x23211f,segments=8){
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
 const at=(row,u,d,side)=>v.point(u,v.rowAt(row,u)+side*(row.width/2+d));
 const rowYaw=(row,u)=>{const a=v.point(u-1,v.rowAt(row,u-1)),b=v.point(u+1,v.rowAt(row,u+1));return -Math.atan2(b.z-a.z,b.x-a.x);};
 const houseOf=new Map();for(const h of v.homes)if(h.kind==='house'||h.kind==='villa')houseOf.set(Math.round(h.u*10)+':'+Math.round(h.v*10),h);
 const homeFor=lot=>houseOf.get(Math.round(lot.u*10)+':'+Math.round(lot.v*10));
 const occupied=(u,vv,r)=>v.homes.some(h=>Math.abs(h.u-u)<h.w/2+r&&Math.abs(h.v-vv)<h.d/2+r);
 const gasified=hash(Math.round(v.x),Math.round(v.z),seed+701)<.82;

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
   const left=lot.u-lot.width/2+.15,right=lot.u+lot.width/2-.15,depth=Math.min(lot.depth-1,lot.setback+lot.houseDepth+(villa?6:14));
   // Gate (double leaf, about 3.2 m) on the driveway and a wicket beside it.
   const gateHalf=1.6,wicketSide=H(lot.u,lot.v,15)<.5?-1:1,w0=lot.u+wicketSide*(gateHalf+.15),w1=w0+wicketSide*1.0;
   const gateA=lot.u-gateHalf,gateB=lot.u+gateHalf,lo=Math.min(gateA,w0,w1)-.12,hi=Math.max(gateB,w0,w1)+.12;
   const run=(u1,d1,u2,d2,kk=key,h=height,c=paint)=>{const a=at(row,u1,d1,side),b=at(row,u2,d2,side);return panel(kk,a.x,a.z,b.x,b.z,h,c,{lift:kk==='picket'?.08:.03});};
   const posts=(u1,d1,u2,d2,kk,h)=>{const len=Math.hypot(u2-u1,d2-d1),n=Math.max(1,Math.round(len/2.5));for(let i=0;i<=n;i++){const u=u1+(u2-u1)*i/n,d=d1+(d2-d1)*i/n,q=at(row,u,d,side),y=ground(q.x,q.z),yaw=rowYaw(row,u);
     if(kk==='picket')box('wood',q.x,y,q.z,.09,h+.1,.09,yaw,0x6e5a44);else if(kk==='villa')box('concrete',q.x,y,q.z,.42,h+.25,.42,yaw,0x9b4f3c);else box('metal',q.x,y,q.z,.06,h+.05,.06,yaw,0x55575a);}};
   // Front: fence, gate leaves (slightly taller, with a gap), wicket.
   run(left,fd,lo,fd);run(hi,fd,right,fd);posts(left,fd,lo,fd,type,height);posts(hi,fd,right,fd,type,height);
   const gh=height+(type==='picket'?.1:0);
   run(gateA+.04,fd,lot.u-.02,fd,key,gh);run(lot.u+.02,fd,gateB-.04,fd,key,gh);run(Math.min(w0,w1)+.04,fd,Math.max(w0,w1)-.04,fd,key,gh);
   for(const u of [gateA-.06,gateB+.06,w1+wicketSide*.06]){const q=at(row,u,fd,side);box(type==='villa'?'concrete':'metal',q.x,ground(q.x,q.z),q.z,type==='villa'?.42:.1,gh+.25,type==='villa'?.42:.1,rowYaw(row,u),type==='villa'?0x9b4f3c:0x3e3f41);}
   gates.push({row,side,u:lot.u,fd,gateA,gateB,lot});
   // Weeds hug the fence on both sides (not across the gate), more where the owner cares less.
   const wild=.25+.6*(1-lot.style);
   for(let u=left;u<right;u+=.9){if(u>lo-.5&&u<hi+.5)continue;for(const off of [-.22,.3]){const r=H(u,lot.v+off,41);if(r>wild)continue;const q=at(row,u+(H(u,off,42)-.5)*.6,fd+off+(H(u,off,43)-.5)*.2,side),t=H(u,off,44);
    weed(q.x,q.z,H(u,off,45),t<.32?0:t<.62?1:t<.9?2:3,.7+.6*H(u,off,46));}}
   // Mailbox on the wicket post, bench outside the fence.
   if(H(lot.u,lot.v,16)<.45){const q=at(row,w1+wicketSide*.2,fd-.12,side);box('metal',q.x,ground(q.x,q.z)+1.05,q.z,.32,.42,.16,rowYaw(row,lot.u),[0x2e5b9a,0x3d6b3c,0x8a8d8f][Math.floor(H(lot.u,lot.v,17)*3)]);}
   if(H(lot.u,lot.v,18)<.32){const bu=lot.u-wicketSide*(gateHalf+1.6+H(lot.u,lot.v,19)*2),q=at(row,bu,fd-.55,side);props.push({kind:'seat',x:q.x,z:q.z,y:ground(q.x,q.z),angle:rowYaw(row,bu)+(side>0?Math.PI:0),r:H(lot.u,lot.v,20)});}
   // Sides: the same fence near the street, then often chain-link or a low picket to the back of the yard.
   const sideKey=type==='sheet'&&H(lot.u,lot.v,21)<.5?'chain':key,sideH=sideKey==='chain'?1.5:height;
   const prev=group[k-1],needLeft=!prev||Math.abs(prev.u+prev.width/2-(lot.u-lot.width/2))>1||!isHomestead(prev.kind);
   for(const [u,doIt] of [[right,true],[left,needLeft]])if(doIt){
    const mid=Math.min(depth,fd+4);run(u,fd,u,mid);run(u,mid,u,depth,sideKey,sideH,sideKey==='chain'?0x8d918f:paint);posts(u,fd,u,depth,sideKey==='chain'?'chain':type,sideH);
   }
   // Back of the yard, toward the garden.
   if(H(lot.u,lot.v,22)<.7)run(left,depth,right,depth,'picket',1.1,type==='picket'?paint:0xb9b3a4);
   // Yard: well, woodpile and small props.
   const home=homeFor(lot),yd=fd+2;
   if(H(lot.u,lot.v,23)<.18){
    const wu=lot.u+(H(lot.u,lot.v,24)-.5)*(lot.width-6),wd=lot.setback+lot.houseDepth+3+4*H(lot.u,lot.v,25),vv=v.rowAt(row,wu)+side*(row.width/2+wd);
    if(!occupied(wu,vv,2)){const q=v.point(wu,vv),y=ground(q.x,q.z),yaw=rowYaw(row,wu);
     tube('concrete',[q.x,y,q.z],[q.x,y+.85,q.z],.62,0xb4b0a6,10);
     for(const s of [-1,1]){const px=q.x+Math.cos(yaw)*s*.55,pz=q.z-Math.sin(yaw)*s*.55;box('wood',px,y,pz,.1,1.75,.1,yaw,0x6b5a46);}
     const c=Math.cos(yaw),s=Math.sin(yaw),rp=(lx,ly,lz)=>[q.x+c*lx+s*lz,y+ly,q.z-s*lx+c*lz],col=linear(0x7a4a32);
     for(const sd of [-1,1]){const n=[-s*sd*.6,.8,-c*sd*.6];quad('wood',rp(-.8,1.55,sd*.75),rp(.8,1.55,sd*.75),rp(.8,2.05,0),rp(-.8,2.05,0),n,[0,0],[1,0],[1,.4],[0,.4],col);}
     tube('wood',rp(-.55,1.15,0),rp(.55,1.15,0),.09,0x5d4c3a,8);
    }
   }
   if(H(lot.u,lot.v,26)<.3){
    const su=lot.u+(H(lot.u,lot.v,27)<.5?-1:1)*(lot.width/2-1.1),sd=fd+3+5*H(lot.u,lot.v,28),vv=v.rowAt(row,su)+side*(row.width/2+sd);
    if(!occupied(su,vv,1)){const q=v.point(su,vv),y=ground(q.x,q.z),yaw=rowYaw(row,su)+Math.PI/2;
     for(let i=0;i<4;i++)box('wood',q.x,y+i*.3,q.z,.95-.05*i,.3,2.2+.6*H(lot.u,lot.v,29),yaw,i%2?0x8b6b4b:0x9a7a55);}
   }
   // Yard clutter for the props pool (barrels, gas cylinder, plastic chair, table, ladder, bins).
   for(let i=0;i<3;i++){const p=H(lot.u,lot.v,30+i);if(p>.55)continue;
    const kind=['barrel','gas','chair','table','bin','ladder','barrel','chair'][Math.floor(H(lot.u,lot.v,40+i)*8)];
    const pu=lot.u+(H(lot.u,lot.v,50+i)-.5)*(lot.width-4),pd=yd+1.5+(lot.setback+lot.houseDepth+4-yd)*H(lot.u,lot.v,60+i),vv=v.rowAt(row,pu)+side*(row.width/2+pd);
    if(occupied(pu,vv,.8))continue;const q=v.point(pu,vv);props.push({kind,x:q.x,z:q.z,y:ground(q.x,q.z),angle:H(lot.u,lot.v,70+i)*Math.PI*2,r:H(lot.u,lot.v,80+i)});}
   lot.home=home;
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
   const u=row.start+len*i/n+(i>0&&i<n?(hash(i,Math.round(row.offset),seed+703)-.5)*6:0);
   if(v.crossSpans.some(c=>Math.abs(c.u-u)<5&&c.lo<=row.offset+1&&c.hi>=row.offset-1))continue;
   const q=at(row,u,d,sideA),y=ground(q.x,q.z),yaw=rowYaw(row,u),top=y+9.2;
   tube('concrete',[q.x,y-.2,q.z],[q.x,top,q.z],.13,0xb9b5aa,4,.085);
   // Cross-arm across the street direction with four insulators.
   const ax=Math.sin(yaw),az=Math.cos(yaw),arm=k=>[q.x+ax*k,top-.35,q.z+az*k];
   tube('metal',arm(-.8),arm(.8),.04,0x5a5c5e,4);
   const attach=[];for(const k of [-.7,-.25,.25,.7]){const p0=arm(k);tube('concrete',p0,[p0[0],p0[1]+.14,p0[2]],.035,0xe6e3dc,5);attach.push([p0[0],p0[1]+.14,p0[2]]);}
   const lamp=i%3===1;
   if(lamp){const dir=-sideA,base=[q.x,top-1.3,q.z],outer=[q.x+dir*-ax*0,base[1]+.35,q.z],pt=at(row,u,d-1.6,sideA);const end=[pt.x,base[1]+.45,pt.z];tube('metal',base,end,.03,0x4a4c4e,4);box('metal',end[0],end[1]-.12,end[2],.55,.14,.24,yaw,0x6a6d70);props.push({kind:'lamp',x:end[0],y:end[1]-.12,z:end[2]});void outer;}
   poles.push({u,attach,q,y,top});
   for(let k=0;k<4;k++){const a=k*1.57+H(u,k,47),rr=.25+.3*H(u,k,48);weed(q.x+Math.cos(a)*rr,q.z+Math.sin(a)*rr,H(u,k,49),H(u,k,50)<.5?0:1,.8+.5*H(u,k,51));}
  }
  for(let i=1;i<poles.length;i++){const a=poles[i-1],b=poles[i],span=Math.hypot(a.q.x-b.q.x,a.q.z-b.q.z);if(span>70)continue;for(let k=0;k<4;k++)cable(a.attach[k],b.attach[k],.012*span+.2);}
  // Service drops from the nearest pole to each house's street-side eave (crossing the street when needed).
  for(const s of [-1,1])for(const lot of groupsOf(s)){
   if(!isHomestead(lot.kind)||!poles.length)continue;
   const home=lot.home||homeFor(lot);if(!home)continue;
   const pole=poles.reduce((best,p)=>Math.abs(p.u-lot.u)<Math.abs(best.u-lot.u)?p:best,poles[0]);if(Math.abs(pole.u-lot.u)>30)continue;
   const front=v.rowAt(row,home.u)+s*(row.width/2+lot.setback+.2),eu=home.u+(H(lot.u,lot.v,90)-.5)*home.w*.6,q=v.point(eu,front),y=ground(q.x,q.z)+3.1;
   const from=pole.attach[s===sideA?(s>0?3:0):(s>0?2:1)];
   cable(from,[q.x,y,q.z],.25+.004*Math.hypot(from[0]-q.x,from[2]-q.z),.014,0x1d1c1b,6);
   box('metal',q.x,y-.1,q.z,.08,.2,.08,0,0x3a3a3a);
  }
  // Gas: a pipe on supports along each side's fences, arching over every gate, with a branch and riser
  // to each house; occasional high crossings of the street join both sides.
  if(gasified&&row.role==='street'){
   for(const s of [-1,1]){
    const g=groupsOf(s).filter(l=>isHomestead(l.kind)&&l.fence!=null);if(g.length<2)continue;
    const pd=l=>l.fence-.35,ph=2.15;
    let prev=null;
    const node=(u,d,h)=>{const q=at(row,u,d,s);return [q.x,ground(q.x,q.z)+h,q.z];};
    for(const lot of g){
     const gate=gates.find(x=>x.lot===lot),d=pd(lot),a=lot.u-lot.width/2,b=lot.u+lot.width/2;
     const pts=[node(a,d,ph)];
     if(gate){const g0=Math.min(gate.gateA,gate.gateB)-.6,g1=Math.max(gate.gateA,gate.gateB)+.6;pts.push(node(g0,d,ph),node(g0,d,4.3),node(g1,d,4.3),node(g1,d,ph));}
     pts.push(node(b,d,ph));
     if(prev&&Math.hypot(prev[0]-pts[0][0],prev[2]-pts[0][2])<4)tube('metal',prev,pts[0],.032,GAS,5);
     for(let i=1;i<pts.length;i++)tube('metal',pts[i-1],pts[i],.032,GAS,5);
     prev=pts.at(-1);
     // Supports every ~6 m, never inside the gate opening.
     for(let u=a+1;u<b-.5;u+=6){if(gate&&u>Math.min(gate.gateA,gate.gateB)-1&&u<Math.max(gate.gateA,gate.gateB)+1)continue;const p=node(u,d,0);box('metal',p[0],p[1],p[2],.05,ph,.05,rowYaw(row,u),0x4c4e50);}
     // Branch into the yard and down the house wall to the meter.
     const home=lot.home||homeFor(lot);
     if(home){const bu=lot.u+(gate?Math.sign(home.u-gate.u||1)*(gate.gateB-gate.u+1.4):2),p0=node(bu,d,ph),wallD=lot.setback-.15,p1=node(bu,wallD,ph),p2=node(bu,wallD,1.2);
      tube('metal',p0,p1,.025,GAS,5);tube('metal',p1,p2,.025,GAS,5);box('metal',p2[0],p2[1]-.25,p2[2],.32,.4,.2,rowYaw(row,bu),0xc9a61c);}
    }
   }
   for(let u=row.start+60;u<row.end-60;u+=150+hash(Math.round(u),Math.round(row.offset),seed+704)*60){
    const a=at(row,u,2.5,-1),b=at(row,u,2.5,1),ya=ground(a.x,a.z),yb=ground(b.x,b.z);
    const A=[a.x,ya+2.15,a.z],Bq=[b.x,yb+2.15,b.z],A2=[a.x,ya+5.6,a.z],B2=[b.x,yb+5.6,b.z];
    tube('metal',A,A2,.035,GAS,5);tube('metal',A2,B2,.035,GAS,5);tube('metal',B2,Bq,.035,GAS,5);
   }
  }
  pairs.push(poles.length);
 }
 for(const t of Object.values(B)){t.position=t.position.slice(0,t.n*3);t.normal=t.normal.slice(0,t.n*3);t.uv=t.uv.slice(0,t.n*2);t.color=t.color.slice(0,t.n*3);delete t.cap;}
  // Scattered weeds and dandelions across the verges.
 for(const row of v.rows){if(row.role!=='street')continue;for(let u=row.start;u<row.end;u+=1.7)for(const s of [-1,1]){const r=H(u,s,52);if(r>.45)continue;const q=at(row,u+(H(u,s,53)-.5)*1.5,.6+2.6*H(u,s,54),s);weed(q.x,q.z,H(u,s,55),r<.3?2:1,.6+.6*H(u,s,56));}}
 return {weeds:new Float32Array(weeds),batches:B,props,poles:pairs.reduce((a,b)=>a+b,0),gasified};
}
