// Crash explosion simulation (no rendering; crash-fx.mjs draws it). Reference: video of large ground
// explosions in daylight and LWIR. What it reproduces, in order:
//  flash; a fireball that grows to ~20 m within a second, bright yellow core, orange rim; black soot rolling
//  in from the edges after ~1.5 s while fire still shows inside; the hot cloud lifting into a rolling
//  mushroom cap (rising, turning inside out), a tan dust stem sucked up beneath it, a ground-hugging dust
//  surge pushed outward; dark debris on ballistic arcs, some trailing smoke; sparks; the cap drifting with
//  the wind, fading from black to grey-white and dissolving over minutes; fires burning on at the wreck.
// The surroundings shape all of it: walls stop and turn the fireball and the surge (they climb facades,
// run along streets, leave a shadow behind a building), roofs and wall hits change where it burns,
// building rubble turns the dust pale grey, ploughed fields brown, stubble straw, water throws spray.
// Deterministic from the crash record (seed, impact, environment), so every client sees the same blast and
// a late client can fast-forward it from its age.

export const KIND=Object.freeze({FIRE:0,SOOT:1,STEM:2,SURGE:3,TRAIL:4,FLAME:5,SMOKE:6,SPRAY:7,STEAM:8});
export const CAP_KINDS=new Set([KIND.FIRE,KIND.SOOT]);
// Dust colour (linear albedo) and how much dust the ground gives.
export const GROUND_DUST=Object.freeze({
 plough:{c:[.30,.245,.185],amount:1.15},stubble:{c:[.42,.37,.29],amount:1.1},grass:{c:[.30,.27,.22],amount:.7},
 yard:{c:[.35,.31,.25],amount:.95},forest:{c:[.24,.21,.17],amount:.6},road:{c:[.28,.27,.26],amount:.55},
 paved:{c:[.42,.41,.39],amount:.8},water:{c:[.75,.78,.80],amount:0}});
const RUBBLE=[.50,.48,.45]; // pulverised concrete and plaster
const SOOT=[.12,.115,.11]; // dark grey fuel smoke, not black; it pales to grey-white as it thins
export const LIFETIME_S=330;

// Independent, continuous shape parameters. The same crash keeps its outline
// across frame rates, while neighbouring crashes need not have the same axis.
function plumeShape(seed,hit,open){
 const random=rng(seed^0x5ac097),phase=random()*Math.PI*2;
 let x=0,z=0;
 for(let i=0;i<open.length;i++){
  const a=i*2*Math.PI/open.length,k=1-open[i]/60;
  x-=Math.cos(a)*k;z-=Math.sin(a)*k;
 }
 const wall=hit.surface==='wall';
 const axis=wall?Math.atan2(hit.n[2],hit.n[0])+Math.PI/2:
  Math.hypot(x,z)>1?Math.atan2(z,x)+.35*(random()-.5):phase;
 return {axis,phase,spread:(wall?.48:.14)+.23*random(),lean:random()*.38+.14,
  lift:.81+.31*random(),roll:.74+.5*random(),veil:18+random()*17};
}

// Optical weights for the renderer. A cloud can grow and become less opaque
// before individual parcels expire. Keep diffuse, optically thin edges alive.
export function opticalWeight(p){
 const age=p.age,tail=1-smooth(.52*p.life,p.life,age);
 let k=p.dens*tail*smooth(0,p.fadeIn??.12,age);
 if(CAP_KINDS.has(p.k))k*=.84/(1+Math.pow(age/15,2.48));
 if(p.k===KIND.SURGE)k*=.66/(1+age*.36);
 if(p.k===KIND.STEM)k*=1/(1+age*.08);
 if(p.k===KIND.SMOKE)k*=.84/(1+age*.07);
 return k;
}

export function rng(seed){let a=seed>>>0;return ()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
const lerp=(a,b,t)=>a+(b-a)*t,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
const mix3=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];

// ---------------------------------------------------------------- environment
// Boxes arrive as [cx,y0,cz,hx,height,hz,yaw] (village layout frame: world = c + R(yaw)·local).
export function prepareEnvironment(env){
 const boxes=(env?.boxes||[]).map(envBox);
 const trees=(env?.trees||[]).map(([x,y,z,h,sp])=>{const r=h*(sp===2?.12:sp===3?.2:.27);return {x,z,y,h,r,cy:y+h*(sp===2?.55:.62)};});
 // impact: the surfaces before the blast near the point (present when the blast broke into a building)
 const out={boxes,trees,ground:env?.ground in GROUND_DUST?env.ground:'grass',impact:env?.impact?env.impact.map(envBox):null,grid:null};
 indexEnvironment(out);
 return out;
}
// [cx,y0,cz,hx,height,hz,yaw,building id]
const envBox=([cx,y0,cz,hx,h,hz,yaw,bid])=>({cx,cz,y0,y1:y0+h,hx,hz,c:Math.cos(yaw),s:Math.sin(yaw),bid:bid??null});
// A broken building is many boxes: a coarse grid keeps the per-particle tests few.
function indexEnvironment(env){
 const boxes=env.boxes;env.grid=null;
 if(boxes.length<=24)return;
 const G=new Map(),C=8;
 for(const b of boxes){const ex=Math.abs(b.c)*b.hx+Math.abs(b.s)*b.hz,ez=Math.abs(b.s)*b.hx+Math.abs(b.c)*b.hz;
  for(let i=Math.floor((b.cx-ex)/C);i<=Math.floor((b.cx+ex)/C);i++)for(let j=Math.floor((b.cz-ez)/C);j<=Math.floor((b.cz+ez)/C);j++){const k=i*65536+j;let l=G.get(k);if(!l)G.set(k,l=[]);l.push(b);}}
 env.grid={G,C,stamp:0};boxes.forEach((b,i)=>{b.stamp=0;b.index=i;});
}
// What stands of a building changed after the explosion began (it broke, or a later blast broke it): the
// explosion's surroundings follow, so smoke and fire are never held by walls that are gone. Returns whether
// anything near the explosion changed.
export function replaceBuilding(st,bid,raw){
 const env=st.env,R=90,near=b=>Math.hypot(b.cx-st.C.x,b.cz-st.C.z)<R+Math.hypot(b.hx,b.hz);
 const had=env.boxes.some(b=>b.bid===bid),next=raw.map(q=>envBox([...q.slice(0,7),bid])).filter(near);
 if(!had&&!next.length)return false;
 env.boxes=env.boxes.filter(b=>b.bid!==bid).concat(next);indexEnvironment(env);
 // the facade the fire was held against: only while that very box still stands
 if(st.wall&&st.hit.box?.bid===bid){const h=st.hit.box;
  if(!next.some(b=>Math.abs(b.cx-h.cx)<.05&&Math.abs(b.cz-h.cz)<.05&&Math.abs(b.hx-h.hx)<.05&&Math.abs(b.hz-h.hz)<.05&&Math.abs(b.y1-h.y1)<.05))st.wall=null;}
 return true;
}
// Boxes that may touch the disc of radius r round (x, z).
function near(env,x,z,r){
 if(!env.grid)return env.boxes;
 r+=3;// a push can carry the point a little further
 const {G,C}=env.grid,i0=Math.floor((x-r)/C),i1=Math.floor((x+r)/C),j0=Math.floor((z-r)/C),j1=Math.floor((z+r)/C);
 if((i1-i0+1)*(j1-j0+1)>36)return env.boxes;
 const stamp=++env.grid.stamp,out=[];
 for(let i=i0;i<=i1;i++)for(let j=j0;j<=j1;j++){const l=G.get(i*65536+j);if(l)for(const b of l)if(b.stamp!==stamp){b.stamp=stamp;out.push(b);}}
 return out.length>1?out.sort((a,b)=>a.index-b.index):out;// the same order as the full list
}
const toLocal=(b,x,z)=>{const dx=x-b.cx,dz=z-b.cz;return [b.c*dx-b.s*dz,b.s*dx+b.c*dz];};
const toWorldDir=(b,lx,lz)=>[b.c*lx+b.s*lz,-b.s*lx+b.c*lz];
// Push a sphere (radius r) out of any box it overlaps. Returns the outward normal used, or null.
export function pushOut(env,p,r){
 let n=null;
 for(const b of near(env,p.x,p.z,r)){
  if(p.y-r>b.y1||p.y+r<b.y0)continue;
  const [lx,lz]=toLocal(b,p.x,p.z),ex=b.hx+r,ez=b.hz+r;
  if(Math.abs(lx)>=ex||Math.abs(lz)>=ez)continue;
  const dx=ex-Math.abs(lx),dz=ez-Math.abs(lz),dy=b.y1+r-p.y,db=p.y+r-b.y0;
  if(dy<dx&&dy<dz&&p.y>b.y1-1){p.y=b.y1+r;n=[0,1,0];continue;}
  // under a floor of a broken building (ordinary boxes stand on the ground)
  if(db<dx&&db<dz&&db<dy&&p.y<b.y0+1&&b.y0>.5){p.y=b.y0-r;n=[0,-1,0];continue;}
  if(dx<dz){const sx=Math.sign(lx)||1,[wx,wz]=toWorldDir(b,sx,0);p.x+=wx*dx;p.z+=wz*dx;n=[wx,0,wz];}
  else{const sz=Math.sign(lz)||1,[wx,wz]=toWorldDir(b,0,sz);p.x+=wx*dz;p.z+=wz*dz;n=[wx,0,wz];}
 }
 return n;
}
// Nearest finite facade. The first three values define the outward plane,
// followed by half-span, centre along the tangent (-nz,nx), and roof height.
export function nearestWall(env,p,range){
 let best=null,bd=range;
 for(const b of near(env,p.x,p.z,range)){
  if(p.y>b.y1+range||p.y<b.y0-range)continue;
  const dx=p.x-b.cx,dz=p.z-b.cz,lx=b.c*dx-b.s*dz,lz=b.s*dx+b.c*dz;
  const ox=Math.abs(lx)-b.hx,oz=Math.abs(lz)-b.hz,dist=Math.max(ox,oz);
  if(dist<=-1||dist>=bd)continue;
  const alongX=ox>=oz;
  const [nx,nz]=alongX?toWorldDir(b,Math.sign(lx)||1,0):toWorldDir(b,0,Math.sign(lz)||1);
  bd=Math.max(dist,0);
  best=[nx,nz,nx*b.cx+nz*b.cz+(alongX?b.hx:b.hz),alongX?b.hz:b.hx,nx*b.cz-nz*b.cx,b.y1];
 }
 return best;
}
// Distance along a horizontal ray to the first box face (Infinity if none within max).
export function rayBoxes(env,x,y,z,dx,dz,max){
 let best=max;
 for(const b of env.boxes){
  if(y<b.y0-.5||y>b.y1)continue;
  const [ox,oz]=toLocal(b,x,z),dlx=b.c*dx-b.s*dz,dlz=b.s*dx+b.c*dz;
  let t0=-Infinity,t1=Infinity;
  for(const [o,d,h] of [[ox,dlx,b.hx],[oz,dlz,b.hz]]){
   if(Math.abs(d)<1e-9){if(Math.abs(o)>h){t0=Infinity;break;}continue;}
   let a=(-h-o)/d,c=(h-o)/d;if(a>c)[a,c]=[c,a];t0=Math.max(t0,a);t1=Math.min(t1,c);
  }
  if(t0<=t1&&t1>0&&t0<best)best=Math.max(0,t0);
 }
 return best;
}
function roofEdge(b,x,z,dx,dz){
 const [u,v]=toLocal(b,x,z),du=b.c*dx-b.s*dz,dv=b.s*dx+b.c*dz;
 const exit=(q,d,h)=>Math.abs(d)<1e-7?Infinity:(Math.sign(d)*h-q)/d;
 return Math.max(0,Math.min(exit(u,du,b.hx),exit(v,dv,b.hz)));
}
// What the aircraft struck: open ground, a roof, a wall (with its outward normal), a tree, or water.
export function classifyImpact(ev,env,groundAt){
 const g=groundAt(ev.x,ev.z),p={x:ev.x,y:ev.y,z:ev.z};
 if(env.ground==='water'&&p.y<1.5)return {surface:'water',n:[0,1,0],p:{x:p.x,y:0,z:p.z}};
 for(const b of env.boxes){
  const [lx,lz]=toLocal(b,p.x,p.z);
  if(Math.abs(lx)>b.hx+1.6||Math.abs(lz)>b.hz+1.6||p.y<b.y0-1||p.y>b.y1+1.6)continue;
  if(p.y>b.y1-1.6&&Math.abs(lx)<b.hx+.3&&Math.abs(lz)<b.hz+.3)return {surface:'roof',n:[0,1,0],p:{x:p.x,y:b.y1,z:p.z},box:b};
  if(p.y-g<1.8&&ev.kind!=='building')continue;
  const ox=Math.abs(lx)-b.hx,oz=Math.abs(lz)-b.hz;
  const [nx,nz]=ox>oz?toWorldDir(b,Math.sign(lx)||1,0):toWorldDir(b,0,Math.sign(lz)||1);
  // Contact sits on the face: move it onto the plane.
  const lp=ox>oz?[Math.sign(lx)*b.hx,lz]:[lx,Math.sign(lz)*b.hz],[wx,wz]=toWorldDir(b,lp[0],lp[1]);
  return {surface:'wall',n:[nx,0,nz],p:{x:b.cx+wx,y:p.y,z:b.cz+wz},box:b};
 }
 if(ev.kind==='tree'&&p.y-g>2.5)return {surface:'tree',n:[0,1,0],p};
 const e=1.5,hx=groundAt(p.x+e,p.z)-groundAt(p.x-e,p.z),hz=groundAt(p.x,p.z+e)-groundAt(p.x,p.z-e);
 const n=[-hx/(2*e),1,-hz/(2*e)],l=Math.hypot(...n);
 return {surface:'ground',n:n.map(v=>v/l),p:{x:p.x,y:g,z:p.z}};
}
// Openness around the blast: distance to the nearest wall in 24 horizontal directions (for the shape of
// the surge and how much building rubble the dust carries).
export function openness(env,p,max=60){
 const out=[];for(let i=0;i<24;i++){const a=i/24*Math.PI*2;out.push(rayBoxes(env,p.x,p.y+2,p.z,Math.cos(a),Math.sin(a),max));}
 return out;
}

// ---------------------------------------------------------------- explosion
// Size of a crash's explosion (1 = the reference blast) and its TNT-equivalent charge for structural damage:
// ~160 kg surface burst at S = 1, which gives a fireball of ~20 m and breaks windows out to ~100 m.
// Dust thrown up by broken or collapsing building parts (destruction.mjs), joining an explosion's cloud.
export function addDust(st,x,y,z,{size=4,vx=0,vy=1,vz=0,amount=1}={}){
 const R=st.seedR;
 st.parts.push({k:KIND.SURGE,x,y,z,vx,vy,vz,size:size*.5,grow:size*(1.5+R()),growTau:2.4,life:28+34*R(),age:0,dens:.55*amount,heat:0,cool:1,cap:0,capTo:0,
  drag:1.3,buoy:.25,rot:R()*6.283,spin:(R()-.5)*.6,var:Math.floor(R()*16),albEnd:null,albT:60,fadeIn:.15,hug:0,warm:0,alb:RUBBLE.map(v=>v*(.88+.2*R()))});
}
export function blastScale(ev){const R=rng(ev.seed||1),speed=Math.hypot(ev.vx||0,ev.vy||0,ev.vz||0)||30;return lerp(.85,1.15,R())*clamp(.85+speed/220,.9,1.15);}
export const blastCharge=ev=>160*blastScale(ev)**3;
export function createExplosion(ev,{groundAt,quality=1,windAt=()=>[0,0,0]}){
 const R=rng(ev.seed||1),env=prepareEnvironment(ev.env),hit=classifyImpact(ev,env.impact?{...env,boxes:env.impact}:env,groundAt);
 // A wall that the blast broke through no longer holds the fire back: no facade constraint then.
 const breached=env.impact&&hit.box&&!env.boxes.some(b=>Math.abs(b.cx-hit.box.cx)<.05&&Math.abs(b.cz-hit.box.cz)<.05&&Math.abs(b.hx-hit.box.hx)<.05&&Math.abs(b.hz-hit.box.hz)<.05);
 const speed=Math.hypot(ev.vx||0,ev.vy||0,ev.vz||0)||30,vh=[(ev.vx||0)/speed,(ev.vy||0)/speed,(ev.vz||0)/speed];
 const S=lerp(.85,1.15,R())*clamp(.85+speed/220,.9,1.15),q=clamp(quality,.25,1.5);/* = blastScale(ev) */
 const N=hit.n,P=hit.p;
 const open=openness(env,P),near=Math.min(...open),closed=open.filter(d=>d<25).length/open.length;
 const dust=GROUND_DUST[env.ground];
 // Building rubble whitens the dust the closer and the more enclosed the blast is.
 const rubble=hit.surface==='roof'||hit.surface==='wall'?.85:clamp(closed*1.4+(near<12?.35:0),0,.9);
 const dustC=mix3(dust.c,RUBBLE,rubble),dustAmount=hit.surface==='roof'?.35:hit.surface==='wall'?.85:hit.surface==='tree'?.55:dust.amount+rubble*.4;
 const water=hit.surface==='water';
 const C={x:P.x+N[0]*2*S+vh[0]*1.5,y:P.y+N[1]*2*S,z:P.z+N[2]*2*S+vh[2]*1.5};
 const shape=plumeShape(ev.seed,hit,open);
 // A facade has a finite span. The constraint must end at the corner and
 // at the eaves, even on a rotated building.
 let wall=null;
 if(hit.surface==='wall'&&!breached){
  const b=hit.box,tx=-N[2],tz=N[0];
  const alongX=Math.abs(tx*b.c-tz*b.s)>.5,half=alongX?b.hx:b.hz;
  wall={nx:N[0],nz:N[2],tx,tz,half,cx:b.cx,cz:b.cz,top:b.y1,
   depth:2*(alongX?b.hz:b.hx)};
 }
 pushOut(env,C,.4);
 const st={ev,env,hit,S,C,N,P,shape,wall,lowDrift:{x:0,z:0},flow:null,t:0,parts:[],debris:[],sparks:[],fires:[],cap:{x:C.x,y:C.y,z:C.z,vy:0,r:10*S},
  dustC,dustAmount,water,rubble,closed,open,light:{x:C.x,y:C.y,z:C.z,i:0},seedR:R,windAt,groundAt,spawn:[],done:false,trailAcc:0};
 const add=o=>{st.parts.push(Object.assign({age:0,dens:.8,heat:0,cool:1,cap:0,capTo:0,drag:1,buoy:0,grow:0,growTau:1,
  rot:R()*6.283,spin:(R()-.5)*.6,var:Math.floor(R()*16),albEnd:null,albT:60,fadeIn:.08,hug:0,warm:0},o));};
 const unit=()=>{const u=R()*2-1,a=R()*6.283,s=Math.sqrt(1-u*u);return [s*Math.cos(a),u,s*Math.sin(a)];};
 const hemi=()=>{let d=unit();const k=d[0]*N[0]+d[1]*N[1]+d[2]*N[2];if(k<0)d=d.map((v,i)=>v-2*k*N[i]);return d;};
 // Fireball: a detonation, not a deflagration. Hot puffs are thrown out at 100-200 m/s and braked hard by the
 // air, so the fireball reaches nearly full size within ~0.2 s (reference: full size in the first video frames),
 // then swells slowly, rises and cools into soot.
 const nFire=Math.round(200*q);
 for(let i=0;i<nFire;i++){
  const d=hemi(),k=Math.pow(R(),.6),a=Math.atan2(d[2],d[0]);
  const lobe=Math.cos(2*(a-shape.axis))*shape.spread+.19*Math.sin(3*a+shape.phase);
  const sp=(95+95*k)*S*(1+lobe*.5);
  // A dive carries the fireball forward along the ground; a wall hit spreads it along the wall.
  const dv=[d[0]+vh[0]*.35,d[1]+Math.max(0,vh[1])*.35,d[2]+vh[2]*.35];
  add({k:KIND.FIRE,x:C.x+d[0]*1.5,y:C.y+d[1]*1.5,z:C.z+d[2]*1.5,vx:dv[0]*sp,vy:dv[1]*sp*.85+3,vz:dv[2]*sp,size:(4.5+3*R())*S,grow:(8.5+4.5*R())*S,growTau:.12,
   life:(70+50*R())*(water?.8:1),heat:1,cool:(1.3+1.5*(1-k))*lerp(.85,1.15,R()),drag:3.6,buoy:2.5,dens:.85+.15*R(),alb:SOOT.slice(),
   albEnd:[.56+.08*R(),.56+.08*R(),.55+.08*R()],albT:shape.veil*lerp(.65,1.2,R()),capTo:1,capAt:lerp(.5,1.8,R()),born:R()*.12});
 }
 // Soot wrapping the fireball from its edges (1.5-3.5 s in the reference).
 const nSoot=Math.round(210*q);
 for(let i=0;i<nSoot;i++){
  add({k:KIND.SOOT,born:lerp(.25,2.6,Math.pow(R(),.8)),life:(75+50*R()),size:(5+3*R())*S,grow:(9+5*R())*S,growTau:1.5,heat:.35*R(),cool:.6,
   drag:2,buoy:1,dens:.7+.25*R(),alb:SOOT.slice(),albEnd:[.56+.08*R(),.56+.08*R(),.55+.08*R()],albT:shape.veil*lerp(.7,1.25,R()),capTo:1,capAt:.1,ring:true,x:C.x,y:C.y,z:C.z,vx:0,vy:0,vz:0});
 }
 // Dust stem drawn up under the cap.
 {
  const nStem=Math.round(215*q*(water?.7:clamp(dustAmount,.4,1.3)));
  const sx=wall?P.x+wall.nx*2.4:P.x,sz=wall?P.z+wall.nz*2.4:P.z;
  for(let i=0;i<nStem;i++){const a=R()*6.283,r=(1+6*Math.sqrt(R()))*S;
   const reach=rayBoxes(env,sx,P.y+1,sz,Math.cos(a),Math.sin(a),r);
   const off=Math.max(0,(hit.surface==='roof'?Math.min(reach,roofEdge(hit.box,sx,sz,Math.cos(a),Math.sin(a))):reach)-.3);
   add({k:KIND.STEM,born:lerp(.12,21,Math.pow(R(),1.52)),x:sx+Math.cos(a)*off,z:sz+Math.sin(a)*off,y:0,vx:0,vy:0,vz:0,size:(5+3*R())*S,grow:(14+7*R())*S,growTau:1.9,
    life:lerp(45,95,R()),drag:1.2,buoy:0,dens:(water?.45:.5)*(.7+.3*R()),alb:water?[.78,.8,.82]:dustC.map(v=>v*lerp(.9,1.1,R())),albEnd:null,stem:true});}
 }
 // Shock front: the dust it lifts marks a ring racing outwards (~230 m/s at first, slowing within a second),
 // stopped where a wall stands in the way (the dust is thrown up the wall instead), then left to billow and drift.
 {
  const Rmax=(water?60:74)*S,tau=.32,ox=hit.surface==='wall'?C.x+N[0]*2:P.x,oz=hit.surface==='wall'?C.z+N[2]*2:P.z;
  const gY=hit.surface==='ground'||hit.surface==='water'||hit.surface==='roof'?P.y:groundAt(ox,oz);
  const groundOrigin=groundAt(ox,oz);
  const amount=water?.8:hit.surface==='roof'?.45:clamp(dustAmount,.4,1.4),nSurge=Math.round(170*q*amount);
  for(let i=0;i<nSurge;i++){
   let a=R()*6.283;
   if(wall){
    // Dust at the base fans out along both sides of the facade.
    const side=R()*2-1;
    a=Math.atan2(wall.nz,wall.nx)+Math.sign(side)*Math.sqrt(Math.abs(side))*Math.PI*.5;
   }
   // Sample the actual direction. Adjacent rays can fall on different
   // sides of a corner. Vary the apron with slope and correlated lobes.
   const dx=Math.cos(a),dz=Math.sin(a);
   const slope=(groundAt(ox+dx*14,oz+dz*14)-groundOrigin)/14;
   // Keep roof dust on its own deck at emission. Once airborne it
   // can drift past the edge, rather than originating on the street below.
   const roof=hit.surface==='roof';
   const edge=roof?roofEdge(hit.box,ox,oz,dx,dz):Infinity;
   const fan=wall ? .48+.49*Math.abs(dx*wall.tx+dz*wall.tz) : 1;
   const limit=Math.min(edge,Rmax*fan*clamp(.66+.17*Math.sin(a*3+shape.phase)+.09*Math.sin(a*7-shape.axis)-slope*.7,.32,1));
   const bd=rayBoxes(env,ox,gY+1.5,oz,dx,dz,Rmax);
   let r=limit*Math.pow(R(),1.55);const blocked=r>bd-1;
   if(blocked)r=Math.max(0,bd-.7-R()*Math.min(4,bd*.5));
   const born=-tau*Math.log(1-Math.min(.97,r/Rmax)),front=(Rmax-r)/tau;
   const near=1-r/Rmax;
   add({k:KIND.SURGE,born,x:ox+dx*r,z:oz+dz*r,y:(hit.surface==='roof'?gY:water?0:groundAt(ox+dx*r,oz+dz*r))+.8,vx:dx*(blocked?0:front*.055),vy:blocked?front*.039+2+4*R():1+2.5*R(),vz:dz*(blocked?0:front*.055),
    size:(2.5+2*R())*S*(.7+.6*near),grow:(8+7*R())*S*(.75+.6*near),growTau:2.5,life:lerp(28,70,R()),drag:1.1,buoy:blocked?.4:-.2,
    dens:(water?.5:.58)*(.65+.35*R())*(.7+.5*near),alb:water?[.85,.87,.9]:dustC.map(v=>v*lerp(.88,1.1,R())),hug:blocked||roof?0:1});
  }
 }
 // Water: a white spray dome and steam instead of the dust.
 if(water){
  const nSpray=Math.round(110*q);
  for(let i=0;i<nSpray;i++){const d=hemi(),sp=(18+40*R())*S;
   add({k:KIND.SPRAY,born:R()*.2,x:C.x,y:.5,z:C.z,vx:d[0]*sp*.5,vy:Math.abs(d[1])*sp+8,vz:d[2]*sp*.5,size:(2+2*R())*S,grow:(6+4*R())*S,growTau:1,life:lerp(3,7,R()),drag:.6,buoy:-9.81,dens:.65,alb:[.88,.9,.92],fall:true});}
 }
 // Debris: dark chunks on ballistic arcs; rubble near buildings, clods in fields, branches under trees.
 // Where the blast really broke a building, its pieces are the building's own (destruction.mjs): only the
 // wreck and a little ground are thrown here.
 const broke=(ev.damage||[]).some(d=>d.failed?.length);
 const nDeb=Math.round((broke?45:170+90*rubble)*q);
 const debCol=hit.surface==='tree'||env.ground==='forest'?[.16,.11,.07]:broke?[.1,.095,.09]:dustC.map(v=>v*.55);
 for(let i=0;i<nDeb;i++){
  const d=hemi(),el=lerp(.12,1,Math.pow(R(),.7)),sp=lerp(30,115,Math.pow(R(),1.4))*Math.sqrt(S);
  const h=[d[0],0,d[2]],hl=Math.hypot(h[0],h[2])||1;
  const up=hit.surface==='wall'?[N[0]*.7+d[0]*.5,el,N[2]*.7+d[2]*.5]:[h[0]/hl*(1-el*.6),el+.15,h[2]/hl*(1-el*.6)];
  const big=R()<.08,sz=big?lerp(.4,1,R()):R()<.6?lerp(.04,.14,R()):lerp(.14,.35,R());
  st.debris.push({x:C.x,y:C.y,z:C.z,vx:up[0]*sp+vh[0]*6,vy:up[1]*sp,vz:up[2]*sp+vh[2]*6,size:sz,drag:big?.02:lerp(.05,.2,R()),
   rx:R()*6,ry:R()*6,rz:R()*6,spin:[(R()-.5)*14,(R()-.5)*14,(R()-.5)*14],shape:Math.floor(R()*3),
   col:R()<.6?debCol:(R()<.5?SOOT:[.09,.085,.08]),trail:sz>.12&&R()<.046,burn:0,heat:1,rest:false,age:0,born:R()*.05});
  const last=st.debris[st.debris.length-1];if(last.burn&&sz>.25)last.trail=true;
 }
 // Sparks: short bright streaks thrown far.
 const nSpark=Math.round(34*q);
 for(let i=0;i<nSpark;i++){const d=hemi(),sp=lerp(40,115,R());st.sparks.push({x:C.x,y:C.y,z:C.z,vx:d[0]*sp,vy:d[1]*sp+5,vz:d[2]*sp,life:lerp(.35,1.6,R()),age:-R()*.12,heat:1});}
 // Fires: the burning wreck (on the roof, at the foot of the wall, on the ground, in the crown) and a burning
 // patch where it struck a wall.
 // (Lingering fires are switched off for now: only the fireball burns.)
 const fire=()=>{};
 const wreckDur=lerp(140,260,R());
 if(hit.surface==='roof')fire(P.x,P.y,P.z,3.5*S,wreckDur,1);
 else if(hit.surface==='wall'){
  const fx=P.x+N[0]*2.5,fz=P.z+N[2]*2.5;fire(fx,groundAt(fx,fz),fz,3.2*S,wreckDur,1);
  fire(P.x+N[0]*.6,P.y,P.z+N[2]*.6,2*S,lerp(50,110,R()),.55);
 }else if(hit.surface==='tree'){fire(P.x,P.y,P.z,2.5*S,lerp(30,70,R()),.6);fire(P.x,groundAt(P.x,P.z),P.z,3*S,wreckDur*.8,.9);}
 else if(!water)fire(C.x,groundAt(C.x,C.z),C.z,3.2*S,wreckDur,1);
 return st;
}

// The weather vector is already in m/s. Ease from sheltered ground to
// open air without the previous high-altitude speed multiplier.
function windFactor(h){return .22+.58*(1-Math.exp(-Math.max(0,h)/42));}

function followFacade(st,p,dt){
 const {wall:w,P}=st;
 const height=p.y-w.top;
 if(height>7)return;
 const across=(p.x-w.cx)*w.tx+(p.z-w.cz)*w.tz;
 const gap=(p.x-P.x)*w.nx+(p.z-P.z)*w.nz;
 if(Math.abs(across)>w.half||gap>12||gap< -w.depth)return;
 const edge=1-smooth(w.half-2,w.half,Math.abs(across));
 const near=(1-smooth(2,12,Math.abs(gap)))*edge;
 if(p.k===KIND.SURGE){
  // Keep the low skirt separate from the rising column.
  const along=(p.x-P.x)*w.tx+(p.z-P.z)*w.tz;
  const slide=Math.tanh(along*.6)*near*6*Math.exp(-p.age/2)*dt;
  p.vx+=w.tx*slide;p.vz+=w.tz*slide;
  return;
 }
 const carried=CAP_KINDS.has(p.k);
 if(!carried&&p.k!==KIND.STEM&&p.k!==KIND.SMOKE)return;
 const normal=p.vx*w.nx+p.vz*w.nz;
 const climb=near*(1-smooth(-1,3,height));
 // Suppress motion into the wall. Lift the hot part and keep a narrow
 // column feeding it. A soft turn over the top releases it to the wind.
 const strength=carried?Math.exp(-p.age/4):.52;
 const k=1-Math.exp(-dt*3*climb);
 const lift=carried?9:5;
 p.vy+=Math.max(0,lift*strength-p.vy)*k;
 const turn=near*smooth(-.5,2,height)*(1-smooth(2,7,height));
 const dv=(clamp((2.1-gap)*.85,-3,2)-normal)*k-6*turn*dt;
 p.vx+=dv*w.nx;p.vz+=dv*w.nz;
}

function stepOnce(st,dt){
 const R=st.seedR,{S,C,env,groundAt}=st,t=st.t+dt,cap=st.cap,weather=st.windAt(t);
 const w=st.flow??=[weather[0],0,weather[2]],response=1-Math.exp(-dt/1.6);
 w[0]+=(weather[0]-w[0])*response;w[2]+=(weather[2]-w[2])*response;
 // A new weather sample only changes future drift, never past travel.
 st.lowDrift.x+=w[0]*dt*windFactor(4);st.lowDrift.z+=w[2]*dt*windFactor(4);
 // Cap: rises fast at first, then settles at a few hundred metres; carried by the wind; keeps spreading.
 const {shape}=st;
 const vy=11.8*S*shape.lift*(t/(t+1.15))*Math.exp(-t/23);
 cap.vy=vy;cap.y+=vy*dt;
 const cw=windFactor(cap.y-groundAt(cap.x,cap.z))*smooth(0,8,t);
 cap.x+=w[0]*cw*dt;cap.z+=w[2]*cw*dt;
 if(st.wall&&cap.y<st.wall.top+1)pushOut(env,cap,.75);
 cap.r=S*(10+30*(1-Math.exp(-t/6))+.3*t);
 const om=shape.roll*.94*Math.exp(-t/10),fireR=S*(4+9*(1-Math.exp(-t/.45)));
 const relax=smooth(3,16,t),ax=Math.cos(shape.axis),az=Math.sin(shape.axis);
 let heatSum=0;
 for(const p of st.parts){
  if(p.born!==undefined){if(t<p.born)continue;
   if(p.age===0&&p.ring){const d=(()=>{const u=R()*2-1,a=R()*6.283,s=Math.sqrt(1-u*u);return [s*Math.cos(a),Math.abs(u)*.8+.1,s*Math.sin(a)];})();
    const r=fireR*(.89+shape.spread*Math.cos(2*(Math.atan2(d[2],d[0])-shape.axis))*.72);
    const reach=Math.min(r,rayBoxes(env,cap.x,cap.y,cap.z,d[0],d[2],r));
    p.x=cap.x+d[0]*reach;p.y=Math.max(cap.y,C.y)+d[1]*fireR*.8;p.z=cap.z+d[2]*reach;p.vx=d[0]*6;p.vy=d[1]*6+vy;p.vz=d[2]*6;}
   if(p.age===0&&p.stem){p.y=(st.hit.surface==='roof'?st.P.y:st.water?0:groundAt(p.x,p.z))+p.size*.3;}}
  p.age+=dt;if(p.age>p.life){p.dead=true;continue;}
  const gh=p.y-groundAt(p.x,p.z),wf=windFactor(gh);
  // Cooling, puff growth, drag towards the (height-scaled) wind.
  if(p.heat>0){p.initialHeat??=p.heat;p.heat=p.initialHeat*Math.exp(-Math.pow(p.age/p.cool,1.7));heatSum+=p.heat*(p.k===KIND.FIRE?1:.3);}
  p.size+= (p.grow-p.size)*(1-Math.exp(-dt/p.growTau));p.grow+=dt*S*(p.k===KIND.SURGE?.3:p.k===KIND.STEM?.25:p.k===KIND.FIRE||p.k===KIND.SOOT?1.1+1.2*relax:p.k===KIND.SMOKE?.35:.15)*Math.exp(-p.age/45);
  const dr=(1-Math.exp(-p.drag*dt))*(1-p.cap);
  p.vx+=(w[0]*wf-p.vx)*dr*(p.k===KIND.FIRE&&p.age<1?.15:1);p.vz+=(w[2]*wf-p.vz)*dr*(p.k===KIND.FIRE&&p.age<1?.15:1);if(p.k!==KIND.STEM)p.vy-=p.vy*dr;
  // The blast wave's own momentum dies within a fraction of a second.
  if(p.k===KIND.FIRE&&p.age<.4){const b=Math.exp(-12*dt);p.vx*=b;p.vy*=b;p.vz*=b;}
  else if(p.k===KIND.FIRE&&p.age<1){p.vx*=Math.exp(-3.2*dt);p.vz*=Math.exp(-3.2*dt);}
  p.vy+=(p.buoy*(.3+p.heat))*dt;
  // Joining the cap: move with it and roll in its vortex ring.
  if(p.capTo>0&&p.age>(p.capAt??0))p.cap=Math.min(p.capTo,p.cap+dt/1.2);
  if(p.cap>0){
   const rx=p.x-cap.x,rz=p.z-cap.z,rh=Math.hypot(rx,rz)||1e-3,ux=rx/rh,uz=rz/rh,hy=(p.y-cap.y)/.7;
   const side=ux*ax+uz*az;
   const ring=cap.r*(.51+.40*shape.spread*(2*side*side-1)+.08*Math.sin(3*Math.atan2(uz,ux)+shape.phase));
   const pr=rh-ring,dist=Math.hypot(pr,hy)||1e-3;
   // poloidal roll: up through the middle, out over the top, down the outside, in along the bottom
   let vr=om*hy,vv=-om*pr*.7;
   // keep the cloud together around the ring core
   const pull=Math.max(0,dist-cap.r*.45)*.6*(1-relax);vr-=pr/dist*pull;vv-=hy/dist*pull*.7;
   // As the roll dies the upper and lower layers drift apart. Release
   // the circular constraint so the old cloud frays into wind-stretched strands.
   const shear=relax*clamp(hy/150,-.12,.12),drift=cw+shear;
   const lean=shape.lean*Math.exp(-t/18);
   // Once the roll has died the cloud no longer holds together: it spreads out from its centre and each
   // parcel wanders off on its own, thinning like a smoke ring rather than staying a lump.
   const spread=relax*Math.min(4,.05*Math.hypot(rh,hy)+.6),wx=Math.sin(p.rot*1.7+p.var),wz=Math.cos(p.rot*1.3+p.var*.7);
   const tvx=ux*vr*(1-relax)+w[0]*drift+ax*lean*3+relax*1.1*wx+ux*spread,
    tvz=uz*vr*(1-relax)+w[2]*drift+az*lean*3+relax*1.1*wz+uz*spread,
    tvy=vv*(1-relax)+vy*(1+side*lean)+relax*hy*.03;
   const k=1-Math.exp(-dt*2.2*p.cap);p.vx+=(tvx-p.vx)*k;p.vy+=(tvy-p.vy)*k;p.vz+=(tvz-p.vz)*k;
  }
  if(p.k===KIND.STEM){
   // Inflow under the cap: drawn towards the axis and up, thinning out once the cap has gone high.
   const u=clamp((p.y-st.P.y)/Math.max(1,cap.y-st.P.y),0,1);
   const rx=lerp(C.x,cap.x,u)-p.x,rz=lerp(C.z,cap.z,u)-p.z,rh=Math.hypot(rx,rz)||1e-3,below=cap.y-cap.r*.32-p.y;
   const lift=below>0?(vy*.88+2+below*.14)*Math.exp(-t/45):0;
   const inr=Math.max(0,rh-cap.r*.22)*.25*Math.exp(-t/40);
   const k=1-Math.exp(-dt*1.5);p.vx+=(rx/rh*inr+w[0]*wf-p.vx)*k;p.vz+=(rz/rh*inr+w[2]*wf-p.vz)*k;p.vy+=(lift-p.vy)*k;
   // reaching the cap, it becomes part of it
   if(t>3&&u>.64&&below<cap.r*.2&&p.capTo===0){p.capTo=.6;p.capAt=0;}
  }
  if(p.hug){
   // Density current: stays low, follows the slope downhill.
   const e=2,g0=groundAt(p.x,p.z),gx=(groundAt(p.x+e,p.z)-g0)/e,gz=(groundAt(p.x,p.z+e)-g0)/e;
   p.vx-=gx*6*dt*Math.exp(-p.age/10);p.vz-=gz*6*dt*Math.exp(-p.age/10);
   const target=(st.water?0:g0)+p.size*.19+p.age*.04;p.vy+=((target-p.y)*1.2-p.vy)*(1-Math.exp(-dt*2));
  }
  if(p.k===KIND.SMOKE){const rise=(4.5*Math.exp(-p.age/18)+.6)*(p.warm?1:.5);p.vy+=(rise-p.vy)*(1-Math.exp(-dt*1.5));}
  // Turbulence: slow, smooth per-particle wander.
  const ph=p.rot*3.1,tw=(p.k===KIND.FIRE||p.k===KIND.SOOT?2.2:1.2)*S;
  p.vx+=Math.sin(t*.7+ph)*tw*dt;p.vz+=Math.cos(t*.6+ph*1.3)*tw*dt;p.vy+=Math.sin(t*.5+ph*.7)*tw*.5*dt;
  if(st.wall)followFacade(st,p,dt);
  p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.rot+=p.spin*dt*Math.exp(-p.age/20);
  // Ground and buildings: gas slides along walls and climbs them; nothing goes below ground.
  const r=Math.min(3,p.size*.19),gnd=(st.water?0:groundAt(p.x,p.z))+r*.6;
  if(p.y<gnd){p.y=gnd;if(p.vy<0)p.vy*=-.1;}
  if(env.boxes.length){const n=pushOut(env,p,r);if(n){const vn=p.vx*n[0]+p.vy*n[1]+p.vz*n[2];if(vn<0){p.vx-=vn*n[0];p.vy-=vn*n[1];p.vz-=vn*n[2];if(n[1]===0)p.vy+=-vn*.45;}}}
  if(p.k===KIND.SPRAY&&p.vy<=0&&p.y<=gnd+.1)p.dead=true;
  // Colour ages: soot turns grey-white as it thins out in the sky.
  if(p.albEnd){const a=smooth(7,p.albT,p.age);p.cur=mix3(p.alb,p.albEnd,a);}else p.cur=p.alb;
 }
 if(st.parts.some(p=>p.dead))st.parts=st.parts.filter(p=>!p.dead);
 // Debris: ballistic with drag, bounce, tumble, settle.
 for(const d of st.debris){
  if(t<d.born)continue;d.age+=dt;
  if(d.burn)d.heat=Math.max(0,1-d.age/d.burn);else d.heat=Math.max(0,1-d.age/4);
  if(d.rest)continue;
  const sp=Math.hypot(d.vx,d.vy,d.vz),k=d.drag*sp*dt*.05;d.vx-=d.vx*k;d.vy-=d.vy*k;d.vz-=d.vz*k;d.vy-=9.81*dt;
  d.x+=d.vx*dt;d.y+=d.vy*dt;d.z+=d.vz*dt;d.rx+=d.spin[0]*dt;d.ry+=d.spin[1]*dt;d.rz+=d.spin[2]*dt;
  const g=groundAt(d.x,d.z)+d.size*.3;
  if(st.water&&d.y<0){d.rest=true;d.heat=0;continue;}
  if(d.y<g){d.y=g;if(Math.abs(d.vy)<2.5&&sp<5){d.rest=true;d.vx=d.vy=d.vz=0;
}
   else{d.vy=-d.vy*.3;d.vx*=.55;d.vz*=.55;d.spin=d.spin.map(s=>s*.6);}}
  if(env.boxes.length){const n=pushOut(env,d,d.size*.5);if(n){const vn=d.vx*n[0]+d.vy*n[1]+d.vz*n[2];if(vn<0){d.vx-=1.4*vn*n[0];d.vy-=1.4*vn*n[1];d.vz-=1.4*vn*n[2];d.vx*=.6;d.vz*=.6;}}}
  for(const tr of env.trees){const dx=d.x-tr.x,dz=d.z-tr.z,dy=(d.y-tr.cy)/1.4;if(dx*dx+dz*dz+dy*dy<tr.r*tr.r){d.vx*=Math.exp(-4*dt);d.vz*=Math.exp(-4*dt);d.vy*=Math.exp(-2*dt);}}
  // Smoke trail behind fast pieces: a history of points drawn as a continuous ribbon.
  if(d.trail&&d.age<4&&sp>5){d.tacc=(d.tacc??0)+dt;if(d.tacc>.035){d.tacc=0;(d.hist??=[]).push({x:d.x,y:d.y,z:d.z,t:st.t+dt,h:d.heat});if(d.hist.length>90)d.hist.shift();}}
 }
 for(const d of st.debris)if(d.hist)while(d.hist.length&&st.t-d.hist[0].t>5.5)d.hist.shift();
 for(const s of st.sparks){s.age+=dt;if(s.age<0)continue;const k=.8*dt;s.vx-=s.vx*k;s.vy-=s.vy*k+9.81*dt;s.vz-=s.vz*k;s.x+=s.vx*dt;s.y+=s.vy*dt;s.z+=s.vz*dt;s.heat=Math.max(0,1-s.age/s.life);
  const g=groundAt(s.x,s.z);if(s.y<g){s.y=g;s.vy*=-.25;s.vx*=.4;s.vz*=.4;}}
 if(st.sparks.length&&t>2)st.sparks=st.sparks.filter(s=>s.age<s.life);
 // Fires: flames licking up and a smoke column that pales as the fire dies down to a smoulder.
 let fireI=0;
 for(const f of st.fires){
  f.age+=dt;if(f.age>f.dur+120)continue;
  const life=f.age/f.dur,power=f.power*(f.age<f.dur?(1-smooth(.55,1,life))*(.75+.25*Math.sin(f.age*2.3+f.phase)):0);
  fireI+=power*(.93+.07*Math.sin(t*6+f.phase)*Math.sin(t*3.1));
  f.acc+=dt*power*24;
  while(f.acc>=1){f.acc-=1;const a=R()*6.283,r=f.r*Math.sqrt(R());
   st.parts.push({k:KIND.FLAME,x:f.x+Math.cos(a)*r,y:f.y+.3,z:f.z+Math.sin(a)*r,vx:0,vy:2.5+3*R(),vz:0,size:(1.2+1.8*R())*(.5+.5*f.power)*Math.sqrt(f.r/3),grow:(2.6+2*R())*Math.sqrt(f.r/3),growTau:.5,
    life:.55+.6*R(),age:0,dens:.75,heat:1,cool:.6+.4*R(),cap:0,capTo:0,drag:2,buoy:4,rot:R()*6,spin:(R()-.5)*2,var:Math.floor(R()*16),alb:[.05,.045,.04],albEnd:null,hug:0,warm:0});}
  const smokeRate=f.age<f.dur?(.6+3*power):1.2*Math.exp(-(f.age-f.dur)/50);
  f.sacc+=dt*smokeRate*(st.parts.length>3200?.3:1);
  while(f.sacc>=1){f.sacc-=1;const pale=smooth(.35,1.05,life);
   const c=lerp(.14,.55,pale)*lerp(.9,1.1,R());
   st.parts.push({k:KIND.SMOKE,x:f.x+(R()-.5)*f.r,y:f.y+1.5,z:f.z+(R()-.5)*f.r,vx:0,vy:3+3*R(),vz:0,size:(2+1.5*R())*Math.sqrt(f.r/2),grow:(8+6*R())*Math.sqrt(f.r/3),growTau:6,
    life:lerp(28,60,R()),age:0,dens:lerp(.55,.32,pale),heat:.25*power,cool:2,cap:0,capTo:0,drag:.7,buoy:1.3*(1-pale*.5),rot:R()*6,spin:(R()-.5)*.4,var:Math.floor(R()*16),
    alb:[c,c*.98,c*.95],albEnd:[c+.18,c+.18,c+.17],albT:40,hug:0,warm:1});}
 }
 // Light of the blast: a flash, then the fireball, then the fires.
 const flash=Math.exp(-t/.05)*8;
 const ember=st.fires[0],settle=smooth(1.5,4,t);
 st.light.i=flash+Math.min(4,heatSum/18)+fireI*.9;
 st.light.x=lerp(C.x,ember?.x??C.x,settle);
 st.light.y=lerp(C.y,ember?ember.y+2:C.y,settle);
 st.light.z=lerp(C.z,ember?.z??C.z,settle);
 st.t=t;
 if(t>LIFETIME_S&&!st.parts.length)st.done=true;
}

// Fixed event-time ticks keep emission order independent of redraw cadence.
// Limit catch-up work after a hidden tab or a late join.
// The state before the last tick, so a renderer can draw any time in between (see interpolate).
function remember(st){
 for(const p of st.parts){
  p.px=p.x;p.py=p.y;p.pz=p.z;p.ps=p.size;
  if(CAP_KINDS.has(p.k)){p.prevRot=p.rot;p.prevHeat=p.heat;}
 }
 for(const d of st.debris){d.px=d.x;d.py=d.y;d.pz=d.z;}
 for(const s of st.sparks){s.px=s.x;s.py=s.y;s.pz=s.z;}
 st.capPrev={x:st.cap.x,y:st.cap.y,z:st.cap.z};st.prevT=st.t;
}
// Fraction of the last tick to draw at render time `age` (one tick behind, always between two states).
// Spread over the next tick's length, so a change of tick rate never holds the picture still.
const tickDt=t=>t<4-1e-6?1/60:t<20-1e-6?1/30:t<90-1e-6?.1:.25;
export function tickBlend(st,age){return st.lastDt?Math.max(0,Math.min(1,(age-st.t)/tickDt(st.t))):1;}
export function advance(st,target,limit=4000){
 let steps=0;
 while(steps<limit){
  const t=st.t,dt=t<4-1e-6?1/60:t<20-1e-6?1/30:t<90-1e-6?.1:.25;
  if(t+dt>target+1e-6)break;
  remember(st);stepOnce(st,dt);st.lastDt=dt;
  steps++;
 }
 st.lastSteps=steps;
 return st;
}
