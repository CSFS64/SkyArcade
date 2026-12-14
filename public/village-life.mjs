import {approach} from './street-art.mjs';
// Street-level detail of a settlement for near tiles: fences and gates, concrete utility poles with
// sagging wires and service drops, street lamps, yellow above-ground gas pipes with arches over the
// gates and risers to each house, wells and woodpiles, plus placements for small props.
// Pure geometry data (no Three.js): batches of positions/normals/uvs/colours by material key.
// Generic, fictional; follows the common post-war pattern of villages in Ukraine and its neighbours.
import {nearGroundHeight,hash} from './countryside-layout.mjs';
import {isHomestead,SETTLEMENT_BY_ID} from './settlement-catalog.mjs';
import {BUILDING_ASSETS} from './building-assets.mjs';
import {makeClaims,rect,circle,segment,SOLID} from './placement.mjs';

const linear=hex=>[(hex>>16)&255,(hex>>8)&255,hex&255].map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;});
export const LIFE_MATERIALS=Object.freeze(['picket','sheet','chain','metal','concrete','wood','wire','lamp','slab','paver']);
// Texture tile sizes in metres (u along, v up) used by the materials' maps.
export const LIFE_TILES=Object.freeze({slab:[2.2,2.2],paver:[3,3],picket:[1,1.5],sheet:[1.15,2],chain:[.5,.5],wood:[2,1.5],concrete:[2,2],metal:[1,1],wire:[1,1]});
const PICKET_PAINT=[0x4f7a45,0x3f6a96,0x8a5a36,0xb9b3a4,0x9a4535,0xe0dccd,0x5c8f8a,0xc2b07a];
const SHEET_PAINT=[0x6e4330,0x35603f,0x35577f,0x7c3128,0xa3a8a6,0x5b5d5f];
const GAS=0xd8b21e;

// Geometry kit shared by the worker (street life) and the main thread (house connections).
export function makeKit(world){
 const B={},ground=(x,z)=>nearGroundHeight(world,x,z,0);
 // Growable typed arrays per material (plain array pushes were the main cost).
 const batch=k=>B[k]??={n:0,cap:0,position:null,normal:null,uv:null,color:null};
 function reserve(t,add){if(t.n+add<=t.cap)return;const cap=Math.max(1024,(t.n+add)*2),grow=(a,w)=>{const b=new Float32Array(cap*w);if(a)b.set(a.subarray(0,t.n*w));return b;};t.position=grow(t.position,3);t.normal=grow(t.normal,3);t.uv=grow(t.uv,2);t.color=grow(t.color,3);t.cap=cap;}
 function tri(k,a,b,c,n,ua,ub,uc,col){
  // On opposite sides of a street the winding of a ribbon reverses.
  // Match its declared normal, including the vertical faces of kerbs.
  if(k==='slab'||k==='paver'||k==='concrete'){
   const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
   if((y*w-z*v)*n[0]+(z*u-x*w)*n[1]+(x*v-y*u)*n[2]<0){
    [b,c]=[c,b];[ub,uc]=[uc,ub];
   }
  }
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
 return {B,ground,tile,tri,quad,box,tube,cable,panel,finish};
}

export function villageLife(world,v,opts={}){
 const seed=world.seed,props=[],K=makeKit(world),{ground,tile,tri,quad,box,tube,cable,panel}=K;
 const H=(a,b,k)=>hash(Math.round(a*7.31),Math.round(b*3.17),seed+k);
 // Weeds near the camera: [x,y,z,rotation,scale,type] (0 nettle, 1 weed, 2 dandelion, 3 tall shrub).
 const weeds=[];const weed=(x,z,r,type,scale)=>weeds.push(x,ground(x,z)-.03,z,r*6.283,scale,type);
 const at=(row,u,d,side)=>v.point(u,v.rowAt(row,u)+side*(row.width/2+d));
 const rowYaw=(row,u)=>{const a=v.point(u-1,v.rowAt(row,u-1)),b=v.point(u+1,v.rowAt(row,u+1));return -Math.atan2(b.z-a.z,b.x-a.x);};
 const houseOf=new Map();for(const h of v.homes)if(h.kind==='house'||h.kind==='villa')houseOf.set(Math.round(h.u*10)+':'+Math.round(h.v*10),h);
 const homeFor=lot=>houseOf.get(Math.round(lot.u*10)+':'+Math.round(lot.v*10));
 const occupied=(u,vv,r)=>v.homes.some(h=>Math.abs(h.u-u)<h.w/2+r&&Math.abs(h.v-vv)<h.d/2+r);
 const gasified=hash(Math.round(v.x),Math.round(v.z),seed+701)<.82,town=v.type==='town';
 // Per-lot connection data for the main thread: {lot index, pole service point, gas main}.
 const links=new Map(),link=lot=>{let l=links.get(lot);if(!l){l={lot:v.lots.indexOf(lot),pole:null,gas:null};links.set(lot,l);}return l;};

 // ---- Occupancy: what stands where (see placement.mjs). Fixed things first; movable ones fit around them. ----
 const claims=makeClaims(),later=[];
 for(const row of v.rows)for(let u=row.start;u<row.end;u+=5){const ue=Math.min(row.end,u+5),um=(u+ue)/2,q=v.point(um,v.rowAt(row,um));claims.add('road',rect(q.x,q.z,ue-u+.6,row.width+.3,rowYaw(row,um)));}
 for(const c of v.crossSpans){const lo=c.lo-(c.lo<0?4:0),hi=c.hi+(c.hi>0?4:0);for(let w=lo;w<hi;w+=5){const a=v.point(c.u,w),b=v.point(c.u,Math.min(hi,w+5));claims.add('road',segment(a.x,a.z,b.x,b.z,5.4));}}
 const homeRects=h=>(h.rects||[[0,0,h.w,h.d]]).map(([x,z,w,d])=>{const c=Math.cos(h.angle),sn=Math.sin(h.angle);return rect(h.x+c*x+sn*z,h.z-sn*x+c*z,w,d,h.angle);});
 for(const h of v.homes)for(const sh of homeRects(h))claims.add('building',sh,h);
 for(const t of v.gardenTrees||[])claims.add('trunk',circle(t.x,t.z,.4));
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
     if(kk==='picket')box('wood',q.x,y,q.z,.09,h+.1,.09,yaw,0x6e5a44);else if(kk==='villa')box('concrete',q.x,y,q.z,.42,h+.25,.42,yaw,0x9b4f3c);else box('metal',q.x,y,q.z,.06,h+.05,.06,yaw,0x55575a);}};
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
   // Keep the way in clear: from the road through the gate and wicket into the driveway.
   {const skew=Math.abs(Math.sin(rowYaw(row,lot.u)+Math.atan2(v.si,v.co))),inner=Math.max(fd+.6,Math.min(fd+5.5,lot.setback-.4-2.1*skew)),gq=(uu,dd)=>at(row,uu,dd,side),c0=gq(lot.u,(inner-.2)/2),yaw=rowYaw(row,lot.u);claims.add('gateway',rect(c0.x,c0.z,gateB-gateA+.6,inner+.2,yaw),lot);
    const wq=gq((w0+w1)/2,(fd+1.6)/2);claims.add('gateway',rect(wq.x,wq.z,1.5,fd+1.8,yaw),lot);}
   // Weeds hug the fence on both sides (not across the gate), more where the owner cares less.
   const wild=.25+.6*(1-lot.style);
   for(let u=left;u<right;u+=.9){if(u>lo-.5&&u<hi+.5)continue;for(const off of [-.22,.3]){const r=H(u,lot.v+off,41);if(r>wild)continue;const q=at(row,u+(H(u,off,42)-.5)*.6,fd+off+(H(u,off,43)-.5)*.2,side),t=H(u,off,44);
    weed(q.x,q.z,H(u,off,45),t<.32?0:t<.62?1:t<.9?2:3,.7+.6*H(u,off,46));}}
   // Mailbox on the wicket post, bench outside the fence.
   if(H(lot.u,lot.v,16)<.45){const q=at(row,w1+wicketSide*.2,fd-.12,side);box('metal',q.x,ground(q.x,q.z)+1.05,q.z,.32,.42,.16,rowYaw(row,lot.u),[0x2e5b9a,0x3d6b3c,0x8a8d8f][Math.floor(H(lot.u,lot.v,17)*3)]);}
   if(H(lot.u,lot.v,18)<.32)later.push(()=>{const bu=lot.u-wicketSide*(gateHalf+1.6+H(lot.u,lot.v,19)*2),q=at(row,bu,fd-.55,side),yaw=rowYaw(row,bu);
    if(!fits(rect(q.x,q.z,1.7,.65,yaw)))return;claims.add('prop',rect(q.x,q.z,1.7,.65,yaw));props.push({kind:'seat',x:q.x,z:q.z,y:ground(q.x,q.z),angle:yaw+(side>0?Math.PI:0),r:H(lot.u,lot.v,20)});});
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
   const home=homeFor(lot),yd=fd+2;
   if(H(lot.u,lot.v,23)<.18)later.push(()=>{
    const wu=lot.u+(H(lot.u,lot.v,24)-.5)*(lot.width-6),wd=lot.setback+lot.houseDepth+3+4*H(lot.u,lot.v,25),vv=v.rowAt(row,wu)+side*(row.width/2+wd);
    {const q=v.point(wu,vv),y=ground(q.x,q.z),yaw=rowYaw(row,wu),sh=rect(q.x,q.z,2.0,1.9,yaw);if(!fits(sh,.3))return;claims.add('well',sh);
     tube('concrete',[q.x,y,q.z],[q.x,y+.85,q.z],.62,0xb4b0a6,10);
     for(const s of [-1,1]){const px=q.x+Math.cos(yaw)*s*.55,pz=q.z-Math.sin(yaw)*s*.55;box('wood',px,y,pz,.1,1.75,.1,yaw,0x6b5a46);}
     const c=Math.cos(yaw),s=Math.sin(yaw),rp=(lx,ly,lz)=>[q.x+c*lx+s*lz,y+ly,q.z-s*lx+c*lz],col=linear(0x7a4a32);
     for(const sd of [-1,1]){const n=[-s*sd*.6,.8,-c*sd*.6];quad('wood',rp(-.8,1.55,sd*.75),rp(.8,1.55,sd*.75),rp(.8,2.05,0),rp(-.8,2.05,0),n,[0,0],[1,0],[1,.4],[0,.4],col);}
     tube('wood',rp(-.55,1.15,0),rp(.55,1.15,0),.09,0x5d4c3a,8);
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
   const u0p=row.start+len*i/n+(i>0&&i<n?(hash(i,Math.round(row.offset),seed+703)-.5)*6:0);
   let u=null;
   for(const du of [0,1.2,-1.2,2.4,-2.4,3.6,-3.6,4.8,-4.8]){const uu=u0p+du;
    if(v.crossSpans.some(c=>Math.abs(c.u-uu)<5&&c.lo<=row.offset+1&&c.hi>=row.offset-1))continue;
    const qq=at(row,uu,d,sideA);if(claims.free(circle(qq.x,qq.z,.3),['road','building','trunk','fence','gateway','pole'],{margin:.15})){u=uu;break;}}
   if(u==null)continue;
   const q=at(row,u,d,sideA),y=ground(q.x,q.z),yaw=rowYaw(row,u),top=y+9.2;claims.add('pole',circle(q.x,q.z,.3));
   tube('concrete',[q.x,y-.2,q.z],[q.x,top,q.z],.13,0xb9b5aa,4,.085);
   // Cross-arm across the street direction with four insulators.
   const ax=Math.sin(yaw),az=Math.cos(yaw),arm=k=>[q.x+ax*k,top-.35,q.z+az*k];
   tube('metal',arm(-.8),arm(.8),.04,0x5a5c5e,4);
   const attach=[];for(const k of [-.7,-.25,.25,.7]){const p0=arm(k);tube('concrete',p0,[p0[0],p0[1]+.14,p0[2]],.035,0xe6e3dc,5);attach.push([p0[0],p0[1]+.14,p0[2]]);}
   const lamp=town?true:i%3===1;
   if(lamp){const base=[q.x,top-1.3,q.z],pt=at(row,u,d-1.6,sideA),end=[pt.x,base[1]+.45,pt.z];tube('metal',base,end,.03,0x4a4c4e,4);
    box('metal',end[0],end[1]-.12,end[2],.55,.14,.24,yaw,0x6a6d70);box('lamp',end[0],end[1]-.15,end[2],.42,.03,.17,yaw,0xffffff);props.push({kind:'lamp',x:end[0],y:end[1]-.15,z:end[2]});}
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
     const pts=[node(u0,0),node(u0,ph)];
     for(const [a0,a1,ah] of arches){if(a0<u0+.5||a1>u1-.5)continue;pts.push(node(a0,ph),node(a0,ah),node(a1,ah),node(a1,ph));}
     pts.push(node(u1,ph));
     for(let i=1;i<pts.length;i++)tube('metal',pts[i-1],pts[i],.033,GAS,6);
     // Underground riser: concrete base and a valve; an end cap.
     {const q=at(row,u0,d,s),y=ground(q.x,q.z);claims.add('pipe',circle(q.x,q.z,.35),'riser');box('concrete',q.x,y-.1,q.z,.55,.28,.55,rowYaw(row,u0),0xa9a59b);box('metal',q.x,y+.9,q.z,.12,.16,.12,rowYaw(row,u0),0xb02a22);
      const e=node(u1,ph);box('metal',e[0],e[1]-.05,e[2],.09,.09,.09,0,0x8a7a20);}
     // Posts: every ~5 m outside the arches, and one at each arch foot.
     const inArch=u=>arches.some(([a0,a1])=>u>a0-.35&&u<a1+.35);
     const blocked=(uu)=>{const q=at(row,uu,d,s);return !claims.free(circle(q.x,q.z,.15),['road','building','trunk','gateway','pole','pipe'],{margin:.1});};
     const post=(u,tag='post')=>{const q=at(row,u,d,s),y=ground(q.x,q.z);claims.add('pipe',circle(q.x,q.z,.15),tag);tube('metal',[q.x,y,q.z],[q.x,y+ph-.04,q.z],.022,0x4c4e50,5);box('concrete',q.x,y-.15,q.z,.22,.2,.22,0,0x9f9b91);box('metal',q.x,y+ph-.06,q.z,.14,.05,.1,rowYaw(row,u),0x4c4e50);};
     // Arch feet first (they carry the arches), then the line posts every ~5 m, nudged off anything in the way.
     const foot=(uu,dir)=>{for(let k=0;k<4;k++){const x=uu+dir*k*.4;if(!blocked(x))return post(x);}};
     for(const [a0,a1] of arches)if(a0>=u0+.5&&a1<=u1-.5){foot(a0-.3,-1);foot(a1+.3,1);}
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
     tube('metal',A,A2,.033,GAS,6);tube('metal',A2,Bt,.033,GAS,6);tube('metal',Bt,B2,.033,GAS,6);
     for(const [q,y] of [[a,ya],[b,yb]]){claims.add('pipe',circle(q.x,q.z,.2),'crossing');tube('metal',[q.x,y,q.z],[q.x,y+5.8,q.z],.03,0x4c4e50,5);box('concrete',q.x,y-.15,q.z,.3,.25,.3,0,0x9f9b91);}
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
 function pavement(row,s,u0,u1,d0,d1){
  for(let u=u0;u<u1;u+=2){
   const ue=Math.min(u1,u+2);if(v.crossSpans.some(c=>c.u>u-4&&c.u<ue+4&&c.lo<=row.offset+1&&c.hi>=row.offset-1))continue;
   const P=(uu,d,h)=>{const q=at(row,uu,d,s);return [q.x,ground(q.x,q.z)+h,q.z];};
   const a=P(u,d0,.08),b=P(ue,d0,.08),c=P(ue,d1,.07),dd=P(u,d1,.07),col=[1,1,1],len=ue-u,wid=d1-d0;
   quad('slab',a,b,c,dd,[0,1,0],[u/2.2,0],[(u+len)/2.2,0],[(u+len)/2.2,wid/2.2],[u/2.2,wid/2.2],col);
   {const m=at(row,(u+ue)/2,(d0+d1)/2,s);claims.add('pavement',rect(m.x,m.z,len,d1-d0+.2,rowYaw(row,(u+ue)/2)));}
   // Kerb: top and the face toward the road, from just below the ground to 15 cm.
   const k0=P(u,d0-.16,.16),k1=P(ue,d0-.16,.16),t0=P(u,d0,.16),t1=P(ue,d0,.16),f0=P(u,d0-.16,-.06),f1=P(ue,d0-.16,-.06),kc=[.78,.76,.72];
   quad('concrete',k0,k1,t1,t0,[0,1,0],[0,0],[len/2,0],[len/2,.08],[0,.08],kc);
   const nx=(k0[0]-t0[0])/.16,nz=(k0[2]-t0[2])/.16;quad('concrete',f0,f1,k1,k0,[nx,0,nz],[0,0],[len/2,0],[len/2,.11],[0,.11],kc);
  }
 }
 for(const pv of v.pavements||[])pavement(v.rows[pv.row],pv.side,pv.u0,pv.u1,pv.d0,pv.d1);
 // Forecourts of public buildings and the church: paving stones from the road to the entrance.
 for(const lot of v.lots){if(lot.kind!=='public'&&lot.kind!=='church')continue;const row=v.rows[lot.rowIndex],s=lot.side,w=Math.min(lot.houseWidth+4,lot.width-1),d1=Math.max(1,lot.setback+(opts.walk?.12:-.7));
  for(let u=lot.u-w/2;u<lot.u+w/2-.01;u+=2)for(let d=0;d<d1-.01;d+=2){const ue=Math.min(lot.u+w/2,u+2),de=Math.min(d1,d+2),P=(uu,dd)=>{const q=at(row,uu,dd,s);return [q.x,ground(q.x,q.z)+.06,q.z];};
   quad('paver',P(u,d),P(ue,d),P(ue,de),P(u,de),[0,1,0],[u/3,d/3],[ue/3,d/3],[ue/3,de/3],[u/3,de/3],[1,1,1]);
   const m=at(row,(u+ue)/2,(d+de)/2,s);claims.add('pavement',rect(m.x,m.z,ue-u,de-d,rowYaw(row,(u+ue)/2)));}}
 for(const h of v.homes){
  if(h.kind!=='apartment')continue;
  const spec=catalog(h.assetId);if(!spec)continue;
  // Real footprint: the wall line and the entrance porches (front at −z of the model).
  const wallRect=(h.rects||[[0,0,spec.width,spec.depth]])[0],W=wallRect[2],D=wallRect[3],x0=wallRect[0]-W/2,z0=wallRect[1]-D/2,zf=Math.min(...(h.rects||[wallRect]).map(q=>q[1]-q[3]/2));
  const f=frame(h),n=Math.max(1,Math.round(W/15)),r0=H(h.x,h.z,100);
  // Asphalt apron along the entrance side (cars may stand on it), benches and a bin at each entrance, parked cars.
  const A=f.P(x0-2,zf-4.6),Bp=f.P(x0+W+2,zf-4.6);strip('concrete',A.x,A.z,Bp.x,Bp.z,5,0x5d5d5b);
  for(let k=0;k<n;k++){const ex=x0+(k+.5)*W/n;
   for(const sx of [-1,1])if(H(h.x+k,sx,101)<.75)later.push(()=>{const q=f.P(ex+sx*2.4,zf-.9),sh=rect(q.x,q.z,1.7,.65,f.yaw);if(!fits(sh,.1))return;claims.add('prop',sh);props.push({kind:'seat',x:q.x,z:q.z,y:ground(q.x,q.z),angle:f.yaw+Math.PI,r:H(k,sx,102)});});
   later.push(()=>{const b=f.P(ex+3.3,zf-.8),sh=circle(b.x,b.z,.3);if(!fits(sh,.1))return;claims.add('prop',sh);tube('metal',[b.x,ground(b.x,b.z),b.z],[b.x,ground(b.x,b.z)+.65,b.z],.2,0x4f5a52,8,.24);});
  }
  for(let x=x0+1.5;x<x0+W-1;x+=2.7){const r=H(h.x+x,h.z,103);if(r>.55)continue;later.push(()=>{const q=f.P(x,zf-5.4),yaw=f.yaw+(r<.27?0:Math.PI),sh=carShape(q.x,q.z,yaw);if(!fits(sh,.15))return;claims.add('car',sh);props.push({kind:'car',x:q.x,z:q.z,y:ground(q.x,q.z),angle:yaw,r:H(x,h.z,104)});});}
  // Behind every other block: a playground with swings, a slide, a sandbox and a climbing frame; drying posts.
  if(r0<.55)later.push(()=>{const o=f.P(wallRect[0],z0+D+11.5),pg=rect(o.x,o.z,15,13,f.yaw);if(!fits(pg,.3))return;claims.add('fixture',pg);const yaw=f.yaw,c=Math.cos(yaw),s=Math.sin(yaw),L=(lx,ly,lz)=>[o.x+c*lx+s*lz,ground(o.x,o.z)+ly,o.z-s*lx+c*lz];
   const paint=[0xc0392b,0x2e86c1,0xf1c40f,0x27ae60][Math.floor(H(h.x,h.z,105)*4)];
   // Swing: A-frames and a top bar, two seats on chains.
   for(const sx of [-1.6,1.6]){tube('metal',L(sx,0,-.9),L(sx,2.3,0),.04,paint,5);tube('metal',L(sx,0,.9),L(sx,2.3,0),.04,paint,5);}
   tube('metal',L(-1.6,2.3,0),L(1.6,2.3,0),.045,paint,6);
   for(const sx of [-.7,.7]){tube('wire',L(sx-.2,2.3,0),L(sx-.2,.5,0),.008,0x444444,3);tube('wire',L(sx+.2,2.3,0),L(sx+.2,.5,0),.008,0x444444,3);const q=L(sx,.45,0);box('wood',q[0],q[1],q[2],.5,.05,.3,yaw,0x8a5a36);}
   // Slide: ladder posts and a chute.
   {const q=L(5,0,0);box('metal',q[0],q[1],q[2],.9,1.5,.9,yaw,paint);const top=L(5,1.5,.45),bot=L(5,.15,3.2);tube('metal',top,bot,.32,0xb8bcbf,6);}
   // Sandbox and a climbing dome of tubes.
   {const q=L(-5.5,0,1);for(const [dx,dz,w,d] of [[0,-1,2.6,.12],[0,1,2.6,.12],[-1.25,0,.12,2],[1.25,0,.12,2]]){const p=L(-5.5+dx,0,1+dz);box('wood',p[0],p[1],p[2],w,.28,d,yaw,0x9a7a55);}void q;}
   for(let i=0;i<6;i++){const a=i/6*Math.PI*2;tube('metal',L(0+Math.cos(a)*1.5,0,5+Math.sin(a)*1.5),L(0,2.1,5),.03,paint,4);}
   for(const k of [0,1])props.push({kind:'seat',...(q=>({x:q[0],y:q[1],z:q[2]}))(L(-3+6*k,0,-3)),angle:yaw,r:H(k,h.x,106)});
   for(const sx of [-6.5,-3])for(const sz of [-1.5,1.5]){const p=L(sx,0,sz+4.8);tube('metal',p,[p[0],p[1]+2.2,p[2]],.03,0x6b6f72,4);}
  });
  // Bin enclosure with three containers near the block end.
  if(H(h.x,h.z,107)<.6)later.push(()=>{const bx=x0+W+4.5,bz=zf-1.6,o=f.P(bx,bz),yaw=f.yaw,y=ground(o.x,o.z),sh=rect(o.x,o.z,5.2,2.8,yaw);if(!fits(sh,.2))return;claims.add('fixture',sh);
   box('concrete',o.x,y-.05,o.z,5,.15,2.6,yaw,0x9d998f);
   for(const k of [-1,0,1]){const q=f.P(bx+k*1.55,bz+.2);box('metal',q.x,ground(q.x,q.z)+.1,q.z,1.35,1.05,1.0,yaw,0x3f6b46);}
   const back=f.P(bx,bz+1.35);box('sheet',back.x,y,back.z,5,1.6,.05,yaw,0x6e7377);});
 }
 // A row of garages beyond the end of the panel-block street.
 const micro=v.rows.find(r=>r.role==='micro');
 if(micro){const side=H(micro.offset,v.x,110)<.5?-1:1,n=8+Math.floor(H(v.x,v.z,111)*8),u0=micro.end+12;
  const yaw=rowYaw(micro,u0),doors=[0x5b6b57,0x6d4b3a,0x506b8a,0x8c8f91,0x7a6a3a];
  for(let i=0;i<n;i++){const u=u0+i*3.3,q=at(micro,u,6,side),y=ground(q.x,q.z),back=at(micro,u,9,side),sh=rect(back.x,back.z,3.25,6,yaw);if(!fits(sh,.05))break;claims.add('fixture',sh);
   box('concrete',back.x,y-.3,back.z,3.25,2.9,6,yaw,0xb5b0a4);
   const d=at(micro,u,5.97,side);box('metal',d.x,y,d.z,2.6,2.2,.06,yaw,doors[Math.floor(H(u,i,112)*doors.length)]);
   if(H(u,i,113)<.25)later.push(()=>{const c=at(micro,u,3.1,side),cy=yaw+(side>0?0:Math.PI),cs=carShape(c.x,c.z,cy);if(!fits(cs,.1))return;claims.add('car',cs);props.push({kind:'car',x:c.x,z:c.z,y:ground(c.x,c.z),angle:cy,r:H(u,i,114)});});}
 }
 // Village centre: a concrete bus shelter on the main street and a war memorial obelisk.
 if(Number.isFinite(v.centreU)&&v.type!=='farmstead'){const main=v.rows.find(r=>r.main),s=H(v.x,v.z,120)<.5?-1:1;
  later.push(()=>{const dir=H(v.x,v.z,121)<.5?-1:1;let u=null,q=null;
   for(const k of [0,1,2,3,4,5,6,7]){const uu=v.centreU+dir*(28+10*H(v.x,v.z,122)+k*6)*(k%2?-1:1),qq=at(main,uu,2.2+.7,s),sh=rect(qq.x,qq.z,6.2,3.4,rowYaw(main,uu));if(claims.free(sh,SOLID.filter(k2=>k2!=='pavement'),{margin:.2})){u=uu;claims.add('fixture',sh);break;}}
   if(u==null)return;q=at(main,u,2.2,s);
   const y=ground(q.x,q.z),yaw=rowYaw(main,u),c=Math.cos(yaw),sn=Math.sin(yaw);
   const L=(lx,lz)=>({x:q.x+c*lx+sn*lz*s,z:q.z-sn*lx+c*lz*s});
   const back=L(0,1.4),left=L(-2.2,.7),right=L(2.2,.7),roof=L(0,.65);
   box('concrete',back.x,y,back.z,4.6,2.5,.15,yaw,0xd8d3c4);box('concrete',left.x,y,left.z,.15,2.5,1.5,yaw,0x6f9bbf);box('concrete',right.x,y,right.z,.15,2.5,1.5,yaw,0x6f9bbf);
   box('concrete',roof.x,y+2.5,roof.z,5,.18,1.9,yaw,0xc9c4b6);const bench=L(0,1.1);box('wood',bench.x,y+.42,bench.z,3.8,.06,.38,yaw,0x7d5a3c);
   const pad=L(0,.4);box('concrete',pad.x,y-.08,pad.z,6,.12,3.2,yaw,0x9f9b91);});
  later.push(()=>{const dir=H(v.x,v.z,123)<.5?-1:1;let q=null,u=null;
   for(const k of [0,1,2,3,4,5,6,7,8,9]){const uu=v.centreU+dir*(12+6*H(v.x,v.z,124)+k*5)*(k%2?-1:1);for(const dd of [3.2,4.5,6]){const qq=at(main,uu,dd,-s),sh=rect(qq.x,qq.z,5.2,5.2,rowYaw(main,uu));if(claims.free(sh,SOLID,{margin:.3})){q=qq;u=uu;claims.add('fixture',sh);break;}}if(q)break;}
   if(q){const y=ground(q.x,q.z),yaw=rowYaw(main,u);box('concrete',q.x,y-.1,q.z,4.2,.35,4.2,yaw,0xa9a59b);box('concrete',q.x,y+.25,q.z,1.6,1.2,1.6,yaw,0xcfcabd);
    tube('concrete',[q.x,y+1.45,q.z],[q.x,y+6.4,q.z],.5,0xe2ded2,4,.2);
    for(let i=0;i<5;i++){const a=i/5*Math.PI*2+Math.PI/2,b=a+Math.PI/5;tube('metal',[q.x,y+6.75,q.z],[q.x+Math.cos(a)*.35,y+6.75+Math.sin(a)*.35,q.z],.05,0xb0302a,3);void b;}
    for(const [dx,dz] of [[-1.6,1.9],[1.6,1.9],[-1.6,-1.9],[1.6,-1.9]]){weed(q.x+dx,q.z+dz,H(dx,dz,125),2,1.2);}}});
 }
 // Movable things last, so they fit around everything fixed.
 for(const f of later)f();
 // Scattered weeds and dandelions across the verges.
 for(const row of v.rows){if(row.role!=='street')continue;for(let u=row.start;u<row.end;u+=1.7)for(const s of [-1,1]){const r=H(u,s,52);if(r>.45)continue;const q=at(row,u+(H(u,s,53)-.5)*1.5,.6+2.6*H(u,s,54),s);weed(q.x,q.z,H(u,s,55),r<.3?2:1,.6+.6*H(u,s,56));}}
 let obstacles;
 if(opts.walk){
  // Transfer the same ground shapes that were used to build the visible tile.
  // Don't transfer the lot and model references from the placement audit.
  obstacles=claims.all.filter(c=>['fence','well','pole','pipe'].includes(c.kind)).map(c=>c.shape);
  const clear=['road','pavement','building','gateway','fixture'];
  let n=0;
  for(let i=0;i<weeds.length;i+=6){
   if(!claims.free(circle(weeds[i],weeds[i+2],.22),clear))continue;
   for(let k=0;k<6;k++)weeds[n++]=weeds[i+k];
  }
  weeds.length=n;
 }
 return {obstacles,links:[...links.values()].filter(l=>l.lot>=0),weeds:new Float32Array(weeds),batches:K.finish(),props,poles:pairs.reduce((a,b)=>a+b,0),gasified,...(opts.audit?{claims:claims.all}:{})};
}


// Connections of each house (main thread): the service drop from the pole bracket to a bracket on the
// street-facing wall, and the gas branch from the main to the wall with its riser and meter. walls:
// per link, the wall's ends in world space (a, b at ground level), outward normal and the eave height.
export function houseLinks(world,v,links,walls){
 const K=makeKit(world),{ground,box,tube,cable}=K;
 const frame=(x,z)=>{const lx=x-v.x,lz=z-v.z,u=lx*v.co+lz*v.si;return {u,w:-lx*v.si+lz*v.co-v.curve(u)};};
 for(let i=0;i<links.length;i++){
  const l=links[i],wall=walls[i];if(!wall)continue;const lot=v.lots[l.lot];if(!lot)continue;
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
   const Pm=[P1[0],P0[1],P1[2]];tube('metal',P0,Pm,.026,0xd8b21e,6);if(Math.abs(Pm[1]-P2[1])>.05)tube('metal',Pm,P2,.026,0xd8b21e,6);
   tube('metal',P2,[W[0],P2[1],W[2]],.026,0xd8b21e,6);box('metal',P2[0]+out[0]*.06,P2[1]-.42,P2[2]+out[1]*.06,.34,.4,.2,yaw,0xc9a61c);
   box('metal',P0[0],P0[1]-.05,P0[2],.1,.1,.1,yaw,0xb59318);
   // Posts under the branch about every 3 m (not under the fence line).
   for(let t=2.4;t<run-1.2;t+=3){const x=P0[0]+(Pm[0]-P0[0])*t/run,z=P0[2]+(Pm[2]-P0[2])*t/run,gy=ground(x,z);if(Math.abs(t-(lot.fence-l.gas.d))<.8)continue;tube('metal',[x,gy,z],[x,P0[1]-.03,z],.02,0x4c4e50,5);}
  }
 }
 return K.finish();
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
