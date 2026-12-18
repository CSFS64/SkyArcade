// Structural model of a building for blast damage and collapse. Shared by the server (which decides what
// fails, so every player sees the same damage) and the client (which shows it and simulates the motion of
// what breaks off and falls with a physics engine).
//
// A building is split into elements in its own frame (x right, z back, y up from the base; the frame its
// model and footprint rectangles use):
//   wall   a bay of an outer wall, one storey high (facade, windows, balconies of that bay)
//   iwall  a bay of an inner bearing wall (cross walls every bay, a spine wall in deep buildings)
//   slab   a floor/ceiling panel over one bay of the plan
//   roof   a bay of a pitched roof
//   annex  a porch, wing or outbuilding part, one storey
// Loads follow simple rules that still give real collapse behaviour: walls stand on the walls below them
// (or span one missing bay as a lintel), floors rest on the walls under their edges (or cantilever one bay
// from a supported neighbour), a wall needs a floor or a neighbour to stay upright, the roof rests on the top
// walls. Whatever loses its load path falls; falling floors overload the floor they land on (pancaking).
//
// Blast: peak incident overpressure from scaled distance (Kinney-Graham), reflected on faces that see the
// charge, shielded by intact elements in between, accumulated over repeated blasts; glass breaks first.

export const TYPE=Object.freeze({wall:0,iwall:1,slab:2,roof:3,annex:4});
const TYPES=['wall','iwall','slab','roof','annex'];
// Material per building: wall thickness (m), density (kg/m³), wall capacity (effective kPa), inner wall
// capacity, slab capacity and thickness.
export const MATERIALS=Object.freeze({
 panel:{t:.3,rho:2400,wall:170,iwall:160,slab:240,slabT:.22,roof:14},
 brick:{t:.38,rho:1800,wall:75,iwall:60,slab:180,slabT:.22,roof:12},
 house:{t:.32,rho:1700,wall:60,iwall:40,slab:60,slabT:.2,roof:9},
 wood:{t:.15,rho:600,wall:22,iwall:18,slab:30,slabT:.18,roof:7}});
const P0=101.325;

export function hash01(a,b){let h=Math.imul(a|0,374761393)^Math.imul(b|0,668265263);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;}

// Which material a building is made of, from its asset.
export function buildingMaterial(assetId){
 if(/^sa-(panel|tower16)/.test(assetId))return 'panel';
 if(/^sa-(brick5|house2|school|clinic|club|council|church|elevator)/.test(assetId))return 'brick';
 if(/^sa-(shed|barn|store|hangar|kitchen)/.test(assetId))return 'wood';
 return 'house';
}

// info: {asset, rects:[[x,z,w,d],...] (home frame), eave (top of the walls), top (highest point)}
export function buildStructure(info){
 const mat=MATERIALS[buildingMaterial(info.asset)],apartment=/^sa-/.test(info.asset)&&mat!=='wood';
 // Rounded inputs: server and client measure the same model and must arrive at the same elements.
 const q=v=>Math.round(v*100)/100;info={...info,eave:q(info.eave||3),top:q(info.top||info.eave||3)};
 const rects=(info.rects||[]).map(([x,z,w,d])=>({x:q(x),z:q(z),w:q(w),d:q(d)})).filter(r=>r.w>.5&&r.d>.5);
 if(!rects.length)return null;
 const main=rects.reduce((a,b)=>a.w*a.d>=b.w*b.d?a:b);
 const eave=Math.max(2.2,Math.min(info.eave||3,info.top||40));
 const y0=apartment?.7:Math.min(.6,eave*.15),fh0=apartment?2.8:2.9;
 const nf=Math.max(1,Math.round((eave-y0)/fh0)),fh=(eave-y0)/nf;
 const bay=apartment?3.2:2.9,nx=Math.max(1,Math.round(main.w/bay)),nz=Math.max(1,Math.round(main.d/bay));
 const sx=main.w/nx,sz=main.d/nz,x0=main.x-main.w/2,z0=main.z-main.d/2;
 // Panel blocks have flat roofs (what rises above the eave is parapet, machine rooms and masts).
 const flat=(info.top||eave)-eave<1.2||buildingMaterial(info.asset)==='panel';
 const els=[],index=new Map(),key=(...a)=>a.join(':');
 const add=(type,c,h,mass,cap,extra={})=>{const e={id:els.length,type,c,h,mass,cap,...extra};els.push(e);if(extra.key)index.set(extra.key,e.id);return e;};
 const storeyY=k=>[k===0?0:y0+k*fh,y0+(k+1)*fh];
 // Outer walls: sides 0 front (-z), 1 right (+x), 2 back (+z), 3 left (-x); segments run along the side.
 const sides=[{n:[0,-1],len:main.w,segs:nx},{n:[1,0],len:main.d,segs:nz},{n:[0,1],len:main.w,segs:nx},{n:[-1,0],len:main.d,segs:nz}];
 sides.forEach((sd,s)=>{
  const seg=sd.len/sd.segs;
  for(let i=0;i<sd.segs;i++)for(let k=0;k<nf;k++){
   const [ya,yb]=storeyY(k),u=-sd.len/2+(i+.5)*seg,t=mat.t;
   // centre: on the side, inset by half the thickness
   let cx,cz,hx,hz;
   if(s===0||s===2){cx=main.x+u;cz=main.z+sd.n[1]*(main.d/2-t/2);hx=seg/2;hz=t/2;}
   else{cx=main.x+sd.n[0]*(main.w/2-t/2);cz=main.z+u;hx=t/2;hz=seg/2;}
   const area=seg*(yb-ya);
   add(TYPE.wall,[cx,(ya+yb)/2,cz],[hx,(yb-ya)/2,hz],area*t*mat.rho*.75,mat.wall,{key:key('w',s,i,k),s,i,k,n:sd.n});
  }
 });
 // Floors: slab k sits at the top of storey k-1 (k = 1..nf; k = nf is the roof deck).
 for(let k=1;k<=nf;k++)for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
  const y=y0+k*fh,t=mat.slabT;
  add(TYPE.slab,[x0+(i+.5)*sx,y-t/2,z0+(j+.5)*sz],[sx/2,t/2,sz/2],sx*sz*t*(mat===MATERIALS.wood||mat===MATERIALS.house?700:2400),mat.slab,{key:key('s',i,j,k),i,j,k});
 }
 // Inner bearing walls: cross walls between bays (apartments every bay, houses one in the middle) and a
 // spine wall along deep buildings.
 const cross=[];for(let b=1;b<nx;b++)if(apartment||b===Math.round(nx/2))cross.push(b);
 const spine=main.d>9.5&&nz>=2?Math.round(nz/2):-1;
 for(let k=0;k<nf;k++){
  const [ya,yb]=storeyY(k),t=mat.t*.6;
  for(const b of cross)for(let j=0;j<nz;j++)add(TYPE.iwall,[x0+b*sx,(ya+yb)/2,z0+(j+.5)*sz],[t/2,(yb-ya)/2-mat.slabT/2,sz/2],sz*(yb-ya)*t*mat.rho*.85,mat.iwall,{key:key('x',b,j,k),b,j,k,axis:'x'});
  if(spine>0)for(let i=0;i<nx;i++)add(TYPE.iwall,[x0+(i+.5)*sx,(ya+yb)/2,z0+spine*sz],[sx/2,(yb-ya)/2-mat.slabT/2,t/2],sx*(yb-ya)*t*mat.rho*.85,mat.iwall,{key:key('z',i,spine,k),i,b:spine,k,axis:'z'});
 }
 // Pitched roof: one element per plan bay between the eave and the top.
 if(!flat){const top=info.top;
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++)add(TYPE.roof,[x0+(i+.5)*sx,(eave+top)/2,z0+(j+.5)*sz],[sx/2,(top-eave)/2,sz/2],sx*sz*45,mat.roof,{key:key('r',i,j),i,j});
 }
 // Annexes: everything outside the main block, one storey, carried by the ground.
 for(const r of rects)if(r!==main){
  const h=Math.min(eave,r.w*r.d<16?3.2:Math.min(eave,y0+fh*Math.max(1,Math.min(nf,2))));
  add(TYPE.annex,[r.x,h/2,r.z],[r.w/2,h/2,r.d/2],r.w*r.d*h*120,r.w*r.d<16?18:mat.wall*.6,{});
 }
 return {asset:info.asset,material:buildingMaterial(info.asset),els,index,nf,nx,nz,fh,y0,eave,top:info.top||eave,flat,main,sx,sz,x0,z0,cross,spine};
}

// ---------------------------------------------------------------- support
// alive: Uint8Array (1 intact). Returns ids of intact elements that have lost their load path.
export function unsupported(S,alive){
 const at=k=>{const id=S.index.get(k);return id!==undefined&&alive[id]?id:-1;};
 const sup=new Uint8Array(S.els.length);
 const wall=(s,i,k)=>at(`w:${s}:${i}:${k}`),slab=(i,j,k)=>at(`s:${i}:${j}:${k}`);
 const segs=s=>s===0||s===2?S.nx:S.nz;
 // Walls and inner walls, storey by storey from the ground up.
 for(let k=0;k<S.nf;k++){
  const direct=[];
  // An outer wall panel stands on the panel below it, or hangs on the edge of the floor at its foot.
  const edgeSlab=(s,i)=>s===0?slab(i,0,k):s===2?slab(i,S.nz-1,k):s===1?slab(S.nx-1,i,k):slab(0,i,k);
  for(let s=0;s<4;s++)for(let i=0;i<segs(s);i++){const id=wall(s,i,k);if(id<0)continue;
   const below=wall(s,i,k-1),floor=k>0?edgeSlab(s,i):-1;
   if(k===0||below>=0&&sup[below]||floor>=0&&sup[floor]===1)direct.push(id);}
  // Inner walls likewise: on the wall below, or standing on a floor (directly carried) at either side of their foot.
  const onFloor=(...ids)=>k>0&&ids.some(x=>x>=0&&sup[x]===1);
  for(const b of S.cross)for(let j=0;j<S.nz;j++){const id=at(`x:${b}:${j}:${k}`);if(id<0)continue;const below=at(`x:${b}:${j}:${k-1}`);
   if(k===0||below>=0&&sup[below]||onFloor(slab(b-1,j,k),slab(b,j,k)))direct.push(id);}
  if(S.spine>0)for(let i=0;i<S.nx;i++){const id=at(`z:${i}:${S.spine}:${k}`);if(id<0)continue;const below=at(`z:${i}:${S.spine}:${k-1}`);
   if(k===0||below>=0&&sup[below]||onFloor(slab(i,S.spine-1,k),slab(i,S.spine,k)))direct.push(id);}
  for(const id of direct)sup[id]=1;
  // A wall over a missing bay can span it as a lintel if both neighbours stand.
  for(let s=0;s<4;s++)for(let i=0;i<segs(s);i++){const id=wall(s,i,k);if(id<0||sup[id])continue;
   const a=wall(s,i-1,k),b=wall(s,i+1,k);if(a>=0&&b>=0&&sup[a]&&sup[b])sup[id]=2;}
  // Floors over this storey (slab k+1): on any supporting wall under their edges, or one bay from a
  // supported floor.
  const kk=k+1;
  for(let i=0;i<S.nx;i++)for(let j=0;j<S.nz;j++){const id=slab(i,j,kk);if(id<0)continue;
   const under=[];
   if(j===0)under.push(wall(0,i,k));if(j===S.nz-1)under.push(wall(2,i,k));if(i===S.nx-1)under.push(wall(1,j,k));if(i===0)under.push(wall(3,j,k));
   if(S.cross.includes(i))under.push(at(`x:${i}:${j}:${k}`));if(S.cross.includes(i+1))under.push(at(`x:${i+1}:${j}:${k}`));
   if(S.spine>0&&(j===S.spine||j===S.spine-1))under.push(at(`z:${i}:${S.spine}:${k}`));
   if(under.some(u=>u>=0&&sup[u]))sup[id]=1;
  }
  for(let i=0;i<S.nx;i++)for(let j=0;j<S.nz;j++){const id=slab(i,j,kk);if(id<0||sup[id])continue;
   for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){const n=slab(i+di,j+dj,kk);if(n>=0&&sup[n]===1){sup[id]=2;break;}}}
  // A wall needs something to keep it upright: the floor at its foot or over it, or a standing neighbour.
  for(let s=0;s<4;s++)for(let i=0;i<segs(s);i++){const id=wall(s,i,k);if(id<0||!sup[id])continue;
   const [a,b]=s===0?[[i,0],[i,0]]:s===2?[[i,S.nz-1],[i,S.nz-1]]:s===1?[[S.nx-1,i],[S.nx-1,i]]:[[0,i],[0,i]];
   const floors=[slab(a[0],a[1],k),slab(b[0],b[1],k+1)].filter(x=>x>=0);
   const neighbours=[wall(s,i-1,k),wall(s,i+1,k)].filter(x=>x>=0&&sup[x]);
   if(k>0&&!floors.length&&!neighbours.length)sup[id]=0;
  }
 }
 // Roof bays rest on the top walls or on a supported neighbour (two bays at most).
 for(const e of S.els)if(e.type===TYPE.roof&&alive[e.id]){
  const k=S.nf-1,{i,j}=e,under=[];
  if(j===0)under.push(wall(0,i,k));if(j===S.nz-1)under.push(wall(2,i,k));if(i===S.nx-1)under.push(wall(1,j,k));if(i===0)under.push(wall(3,j,k));
  for(const b of [i,i+1])if(S.cross.includes(b))under.push(at(`x:${b}:${j}:${k}`));
  under.push(slab(i,j,S.nf));
  if(under.some(u=>u>=0&&sup[u]))sup[e.id]=1;
 }
 for(let pass=0;pass<2;pass++)for(const e of S.els)if(e.type===TYPE.roof&&alive[e.id]&&!sup[e.id]){
  for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){const n=at(`r:${e.i+di}:${e.j+dj}`);if(n>=0&&sup[n]){sup[e.id]=1;break;}}}
 for(const e of S.els)if(e.type===TYPE.annex&&alive[e.id])sup[e.id]=1;
 const out=[];for(const e of S.els)if(alive[e.id]&&!sup[e.id])out.push(e.id);
 return out;
}

// ---------------------------------------------------------------- blast
// Peak incident overpressure (kPa) at scaled distance Z (m/kg^⅓), Kinney-Graham.
export function overpressure(Z){
 Z=Math.max(Z,.05);
 return P0*808*(1+(Z/4.5)**2)/(Math.sqrt(1+(Z/.048)**2)*Math.sqrt(1+(Z/.32)**2)*Math.sqrt(1+(Z/1.35)**2));
}
// Reflected pressure for a face seen at angle cosθ (normal incidence cos=1).
export function reflected(Ps,cos){
 const Pr=2*Ps*(7*P0+4*Ps)/(7*P0+Ps);
 return Ps+(Pr-Ps)*Math.max(0,cos)**2;
}
function segBox(ax,ay,az,bx,by,bz,c,h,shrink){
 let t0=0,t1=1;
 for(const [o,d,cc,hh] of [[ax,bx-ax,c[0],h[0]],[ay,by-ay,c[1],h[1]],[az,bz-az,c[2],h[2]]]){
  const lo=cc-hh+shrink,hi=cc+hh-shrink;if(lo>hi)return false;
  if(Math.abs(d)<1e-9){if(o<lo||o>hi)return false;continue;}
  let u=(lo-o)/d,v=(hi-o)/d;if(u>v)[u,v]=[v,u];t0=Math.max(t0,u);t1=Math.min(t1,v);if(t0>t1)return false;
 }
 return true;
}
// Apply a blast (charge W kg TNT-equivalent at (x,y,z) in the building frame) to the structure state.
// state: {alive:Uint8Array, glass:Uint8Array (1 = intact panes), acc:Float32Array damage}.
// Returns {failed:[[id, ratio]], glass:[ids broken], arrive:[id→seconds]}.
export function applyBlast(S,state,b){
 const W=Math.max(.5,b.W),W3=Math.cbrt(W),failed=[],glass=[];
 const reach=W3*45; // beyond ~Z 45 the pressure is under 1 kPa
 const near=S.els.filter(e=>state.alive[e.id]);
 for(const e of near){
  const dx=Math.max(Math.abs(b.x-e.c[0])-e.h[0],0),dy=Math.max(Math.abs(b.y-e.c[1])-e.h[1],0),dz=Math.max(Math.abs(b.z-e.c[2])-e.h[2],0);
  const R=Math.max(.3,Math.hypot(dx,dy,dz));if(R>reach)continue;
  const Z=R/W3,Ps=overpressure(Z);
  // Charge in contact or nearly: breach whatever it touches.
  if(Z<.45){failed.push([e.id,4]);continue;}
  let P=Ps;
  if(e.type===TYPE.wall){
   const tx=b.x-e.c[0],tz=b.z-e.c[2],l=Math.hypot(tx,b.y-e.c[1],tz)||1,cos=(tx*e.n[0]+tz*e.n[1])/l;
   P=cos>0?reflected(Ps,cos):Ps*(inside(S,b)?2.2:.45);
  }else if(e.type===TYPE.roof)P=Ps*(b.y>e.c[1]-e.h[1]?1.6:.9);
  else if(e.type===TYPE.annex)P=reflected(Ps,.6);
  // Shielding: intact elements between the charge and this one take the brunt.
  let blocks=0;
  const lo0=Math.min(b.x,e.c[0]),hi0=Math.max(b.x,e.c[0]),lo1=Math.min(b.y,e.c[1]),hi1=Math.max(b.y,e.c[1]),lo2=Math.min(b.z,e.c[2]),hi2=Math.max(b.z,e.c[2]);
  const glassy=e.type===TYPE.wall&&state.glass[e.id];
  // Not worth the line-of-sight test if even the unshielded load does nothing.
  if(R>1.2&&(P/e.cap>.35||glassy&&P>2.5))for(const o of near){if(o===e||!state.alive[o.id]||o.type===TYPE.roof)continue;
   if(o.c[0]+o.h[0]<lo0||o.c[0]-o.h[0]>hi0||o.c[1]+o.h[1]<lo1||o.c[1]-o.h[1]>hi1||o.c[2]+o.h[2]<lo2||o.c[2]-o.h[2]>hi2)continue;
   if(segBox(b.x,b.y,b.z,e.c[0],e.c[1],e.c[2],o.c,o.h,.05)){blocks++;if(blocks>=3)break;}}
  P*=blocks===0?1:blocks===1?.28:blocks===2?.1:.04;
  // Glass panes in an outer wall bay break at a few kPa (each bay its own strength).
  if(e.type===TYPE.wall&&state.glass[e.id]){
   const tx=b.x-e.c[0],tz=b.z-e.c[2],cos=(tx*e.n[0]+tz*e.n[1])/(Math.hypot(tx,b.y-e.c[1],tz)||1);
   const Pg=(cos>0?reflected(Ps,cos):Ps*.5)*(blocks?.35:1),cap=2.5+5*hash01(e.id,S.els.length);
   if(Pg>cap){state.glass[e.id]=0;glass.push(e.id);}
  }
  const r=P/e.cap;
  if(r>.35){state.acc[e.id]+=r*r;if(state.acc[e.id]>=1)failed.push([e.id,Math.min(6,r)]);}
 }
 for(const [id] of failed){state.alive[id]=0;state.glass[id]=0;}
 return {failed,glass};
}
function inside(S,b){const m=S.main;return Math.abs(b.x-m.x)<m.w/2&&Math.abs(b.z-m.z)<m.d/2&&b.y>0&&b.y<S.eave;}

// After a blast: everything that falls, in stages (seconds after the blast). Falling floors land on the floor
// below them in their bay; if what lands is heavier than that floor can take, it goes too.
export function collapse(S,state,t0=.25){
 const stages=[];let t=t0,guard=0;
 let falling=unsupported(S,state.alive);
 while(falling.length&&guard++<60){
  for(const id of falling){state.alive[id]=0;state.glass[id]=0;}
  stages.push([+t.toFixed(2),falling]);
  // Debris load per plan bay: falling slabs and roof (and walls over that bay) land on the highest intact
  // floor below them.
  const load=new Map();
  for(const id of falling){const e=S.els[id];
   const i=e.type===TYPE.wall?(e.s===0||e.s===2?e.i:e.s===1?S.nx-1:0):e.i??Math.floor((e.c[0]-S.x0)/S.sx);
   const j=e.type===TYPE.wall?(e.s===0?0:e.s===2?S.nz-1:e.i):e.j??Math.floor((e.c[2]-S.z0)/S.sz);
   if(i===undefined||j===undefined)continue;
   const k=e.k??S.nf,key=i+':'+j,l=load.get(key)||{m:0,k:Infinity};l.m+=e.mass*(e.type===TYPE.wall?.35:1);l.k=Math.min(l.k,k);load.set(key,l);}
  const next=new Set();
  for(const [key,l] of load){const [i,j]=key.split(':').map(Number);
   for(let k=Math.min(S.nf,l.k);k>=1;k--){const id=S.index.get(`s:${i}:${j}:${k}`);if(id===undefined||!state.alive[id])continue;
    const e=S.els[id];if(e.c[1]>=S.y0+l.k*S.fh+.5)continue;
    // dynamic factor ~2 for a storey-high drop; a floor carries ~3 times its own weight
    if(l.m*2>e.mass*3.2)next.add(id);
    break;}
  }
  for(const id of next){state.alive[id]=0;state.glass[id]=0;}
  falling=[...next,...unsupported(S,state.alive)];
  t+=.75;
 }
 return stages;
}

export function newState(S){return {alive:new Uint8Array(S.els.length).fill(1),glass:new Uint8Array(S.els.length).fill(1),acc:new Float32Array(S.els.length)};}
// Compact state for the wire: alive and glass bits, base64.
export function packState(S,st){
 const n=S.els.length,bytes=new Uint8Array(Math.ceil(n/4));
 for(let i=0;i<n;i++)bytes[i>>2]|=(st.alive[i]?1:0)<<((i&3)*2)|(st.glass[i]?2:0)<<((i&3)*2);
 let s='';for(const b of bytes)s+=String.fromCharCode(b);
 return typeof btoa==='function'?btoa(s):Buffer.from(bytes).toString('base64');
}
export function unpackState(S,text){
 const n=S.els.length,st=newState(S);
 const raw=typeof atob==='function'?atob(text):Buffer.from(text,'base64').toString('binary');
 for(let i=0;i<n;i++){const v=(raw.charCodeAt(i>>2)>>((i&3)*2))&3;st.alive[i]=v&1;st.glass[i]=v&2?1:0;}
 return st;
}
export const typeName=t=>TYPES[t];

// What still stands, as few boxes as possible (building frame): runs of intact wall panels per side, intact
// floor areas per level, inner wall runs, roof bays, annexes. [cx,y0,cz,hx,height,hz] each. For the shape of
// an explosion around a damaged building: smoke and fire pass through what is broken.
export function structureBoxes(S,alive){
 const out=[],els=S.els;
 // grid: (a,b) -> element id or -1; greedy rectangles over intact cells
 const merge=(na,nb,at)=>{const used=new Uint8Array(na*nb);
  for(let b=0;b<nb;b++)for(let a=0;a<na;a++){const id=at(a,b);if(id<0||!alive[id]||used[b*na+a])continue;
   let a1=a;while(a1+1<na){const n=at(a1+1,b);if(n<0||!alive[n]||used[b*na+a1+1])break;a1++;}
   let b1=b;grow:while(b1+1<nb){for(let q=a;q<=a1;q++){const n=at(q,b1+1);if(n<0||!alive[n]||used[(b1+1)*na+q])break grow;}b1++;}
   let lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
   for(let y=b;y<=b1;y++)for(let x=a;x<=a1;x++){used[y*na+x]=1;const e=els[at(x,y)];for(let c=0;c<3;c++){lo[c]=Math.min(lo[c],e.c[c]-e.h[c]);hi[c]=Math.max(hi[c],e.c[c]+e.h[c]);}}
   out.push([(lo[0]+hi[0])/2,lo[1],(lo[2]+hi[2])/2,(hi[0]-lo[0])/2,hi[1]-lo[1],(hi[2]-lo[2])/2]);
  }};
 const id=k=>{const v=S.index.get(k);return v===undefined?-1:v;};
 for(let s=0;s<4;s++)merge(s===0||s===2?S.nx:S.nz,S.nf,(i,k)=>id(`w:${s}:${i}:${k}`));
 for(let k=1;k<=S.nf;k++)merge(S.nx,S.nz,(i,j)=>id(`s:${i}:${j}:${k}`));
 for(const b of S.cross)merge(S.nz,S.nf,(j,k)=>id(`x:${b}:${j}:${k}`));
 if(S.spine>0)merge(S.nx,S.nf,(i,k)=>id(`z:${i}:${S.spine}:${k}`));
 if(!S.flat)merge(S.nx,S.nz,(i,j)=>id(`r:${i}:${j}`));
 for(const e of els)if(e.type===TYPE.annex&&alive[e.id])out.push([e.c[0],e.c[1]-e.h[1],e.c[2],e.h[0],2*e.h[1],e.h[2]]);
 return out;
}
