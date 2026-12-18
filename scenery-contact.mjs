// Server-only, independent of camera LOD, frustum culling and client load order.
import {Vector3,Matrix4,Box3,LatheGeometry,Vector2} from 'three';
import {hasTile,elevation,vegetation} from './public/world-pack.mjs';
import {forestLists} from './public/scene-build.mjs';
import {nearGroundHeight,footingHeights,villageForTile,surfaceAt,fieldAt} from './public/countryside-layout.mjs';
import {visualFamily,selectVisual,visualSkirt} from './public/village-visual.mjs';
import {villageLife,houseLinks,populateYard} from './public/village-life.mjs';
import {PARKED_CARS} from './public/vehicle-art.mjs';
import {flightSweep,batches} from './flight-contact.mjs';
import {contactAssets} from './contact-assets.mjs';
import {buildStructure,applyBlast,collapse,newState,packState,unpackState,structureBoxes} from './public/structure.mjs';

// Damaged buildings (by id "tileX,tileZ,homeIndex"): their structure, state, and the triangles of what still
// stands, which replace the intact model in collision sweeps.
const damaged=new Map();

const identity=new Matrix4();
const matrix=(x,y,z,yaw,scale=1)=>new Matrix4().makeRotationY(yaw)
 .scale(new Vector3(scale,scale,scale)).setPosition(x,y,z);
function profile(points){
 const g=new LatheGeometry(points.map(p=>new Vector2(...p)),10).toNonIndexed();
 return batches(g.attributes.position.array,16);
}
// The leaf cards contain transparent areas; keep a tapered inner crown and a
// separate trunk so the gaps under and between crowns remain passable.
const trunk=profile([[0,0],[.021,0],[.013,.45],[.003,.78],[0,.78]]);
const crowns=[profile([[0,.32],[.16,.38],[.29,.57],[.26,.77],[.14,.91],[0,1]]),
 profile([[0,.13],[.18,.19],[.15,.45],[.095,.7],[0,1]]),
 profile([[0,.1],[.07,.14],[.1,.45],[.08,.8],[0,1]]),          // Lombardy poplar: narrow column
 profile([[0,.3],[.14,.36],[.2,.6],[.16,.85],[0,1]])];          // birch: light oval crown
function trees(sweep,list,k){
 const {min,max}=sweep.bounds;
 for(const p of list){
  const h=p.height??10+p.r*9,r=h*.3;
  if(p.y+h<min.y||p.y>max.y||p.x<min.x-r||p.x>max.x+r||p.z<min.z-r||p.z>max.z+r)continue;
  const m=matrix(p.x,p.y,p.z,p.s*Math.PI*2,h);
  sweep.mesh('tree',trunk,m);sweep.mesh('tree',crowns[k],m);
 }
}

// Use the same four contact patches as the moving/parked vehicle renderers.
function carMatrix(world,asset,x,z,yaw,parked){
 const fx=Math.sin(yaw),fz=Math.cos(yaw),hl=parked?1.3:asset.length*.31;
 const hw=parked?.75:asset.kind==='truck'?1:.78;
 const sample=(l,w)=>nearGroundHeight(world,x+fx*l+fz*w,z+fz*l-fx*w);
 const fl=sample(hl,-hw),fr=sample(hl,hw),bl=sample(-hl,-hw),br=sample(-hl,hw);
 const f=new Vector3(fx*2*hl,(fl+fr-bl-br)/2,fz*2*hl).normalize();
 const side=new Vector3(fz*2*hw,(fr+br-fl-bl)/2,-fx*2*hw);
 const up=new Vector3().crossVectors(f,side).normalize();side.crossVectors(up,f);
 return new Matrix4().makeBasis(side,up,f).multiply(matrix(0,0,0,asset.yaw,asset.scale))
  .setPosition(x,(fl+fr+bl+br)/4+(parked?.02:.045),z);
}
function traffic(world,sweep,cars,assets){
 for(const [id,x,z,yaw,ex,ez,eyaw] of cars){
  const a=assets.vehicles.get(id);if(!a)continue;
  const m=carMatrix(world,a,x,z,yaw,false),end=carMatrix(world,a,ex,ez,eyaw,false);
  const delta=new Vector3().setFromMatrixPosition(end).sub(new Vector3().setFromMatrixPosition(m));
  sweep.mesh('vehicle',a.triangles,m,delta,Math.atan2(Math.sin(eyaw-yaw),Math.cos(eyaw-yaw)));
 }
}
function settlement(world,v,tx,tz,assets){
 const family=visualFamily(world.seed,tx,tz),items=[],placed=new Map(),street=[],skirts=[];
 const add=(type,a,m)=>{
  const size=a.size;
  const box=(a.localBox?a.localBox.clone():new Box3(new Vector3(-size.x/2,0,-size.z/2),new Vector3(size.x/2,size.y,size.z/2))).applyMatrix4(m);
  items.push({type,box,m,triangles:a.triangles});
 };
 for(const h of v.homes){
  const spec=selectVisual(family,h,world.seed,true);
  const key=spec?'kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound):'sk-'+h.assetId;
  const a=assets.buildings.get(key);if(!a)continue;
  const scale=a.scale??1,w=Math.max(a.size.x,a.size.z)*scale,d=Math.min(a.size.x,a.size.z)*scale;
  const foot=footingHeights(world,h.x,h.z,w,d,h.angle,0);
  const y=spec?.wing?foot.center-.10:foot.high-.07;
  const m=matrix(h.x,y,h.z,h.angle+(a.yaw??0),scale);
  add('building',a,m);items[items.length-1].bid=tx+','+tz+','+v.homes.indexOf(h);
  const c=Math.cos(h.angle),s=Math.sin(h.angle);
  const transform=(x,z)=>({x:h.x+c*x+s*z,z:h.z-s*x+c*z});
  if(h.kind!=='outbuilding')for(const [x,z,w,d] of h.rects){
   const b=visualSkirt({x,z,w,d},y+.012,(x,z)=>nearGroundHeight(world,x,z),transform);
   for(const i of b.indices)skirts.push(...b.vertices.slice(3*i,3*i+3));
  }
  const f=a.front||{x0:-w/2+.35,x1:w/2-.35,z:-d/2+.3,eave:a.size.y*scale*.5};
  const anchor=x=>{const q=transform(x,f.z);return [q.x,y,q.z];};
  placed.set(h,{a:anchor(f.x0),b:anchor(f.x1),out:[-s,-c],eave:f.eave,y});
 }
 const life=villageLife(world,v);
 const walls=life.links.map(l=>{
  const lot=v.lots[l.lot];
  return placed.get(v.homes.find(h=>(h.kind==='house'||h.kind==='villa')&&Math.abs(h.u-lot.u)<.01&&Math.abs(h.v-lot.v)<.01));
 });
 for(const group of [life.batches,houseLinks(world,v,life.links,walls)])for(const [k,b] of Object.entries(group)){
  street.push({type:k==='wire'?'wire':'street',triangles:batches(b.position,48)});
 }
 street.push({type:'building',triangles:batches(new Float32Array(skirts))});
 for(const p of life.props)if(p.kind==='car'){
  const id=PARKED_CARS[Math.min(PARKED_CARS.length-1,Math.floor(p.r*PARKED_CARS.length))];
  const a=assets.vehicles.get(id);
  if(a)add('parked_vehicle',a,carMatrix(world,a,p.x,p.z,p.angle,true));
 }
 for(const p of life.props){const a=assets.props?.get(p.kind);if(a)add('prop',a,matrix(p.x,p.y,p.z,p.angle,1));}
 const yard=new Map();
 populateYard(world,v,life,assets.yard,yard);
 for(const [a,positions] of yard)for(const p of positions)add('prop',a,matrix(p.x,p.y,p.z,p.angle,p.scale));
 return sweep=>{
  for(const item of items)if(sweep.bounds.intersectsBox(item.box))sweep.mesh(item.type,damaged.get(item.bid)?.triangles??item.triangles,item.m);
  for(const group of street)sweep.mesh(group.type,group.triangles,identity);
 };
}
function terrain(world,sweep){
 const {min,max}=sweep.bounds,step=world.tileSize/(['gentle','uplands','countryside'].includes(world.relief)?96:64);
 const points=[];
 for(let i=Math.floor(min.x/step);i<=Math.floor(max.x/step);i++)for(let j=Math.floor(min.z/step);j<=Math.floor(max.z/step);j++){
  const a=[i*step,elevation(world,i*step,j*step),j*step];
  const b=[i*step,elevation(world,i*step,(j+1)*step),(j+1)*step];
  const c=[(i+1)*step,elevation(world,(i+1)*step,j*step),j*step];
  const d=[(i+1)*step,elevation(world,(i+1)*step,(j+1)*step),(j+1)*step];
  points.push(...a,...b,...c,...b,...d,...c);
 }
 if(min.y<=0)points.push(min.x,0,min.z,max.x,0,min.z,min.x,0,max.z,max.x,0,min.z,max.x,0,max.z,min.x,0,max.z);
 sweep.mesh('terrain',batches(new Float64Array(points)));
}
export async function makeSceneryContact(world){
 const assets=await contactAssets(),cache=new Map();
 function getTown(v,x,z){
  const key=x+','+z;
  const check=cache.get(key)??settlement(world,v,x,z,assets);
  cache.delete(key);cache.set(key,check);
  if(cache.size>6)cache.delete(cache.keys().next().value);
  return check;
 }
 function contact(from,to,cars=[]){
  const sweep=flightSweep(from,to),{min,max}=sweep.bounds,s=world.tileSize;
  terrain(world,sweep);
  const area={x0:min.x-7,x1:max.x+7,z0:min.z-7,z1:max.z+7};
  for(let x=Math.floor(area.x0/s);x<=Math.floor(area.x1/s);x++)for(let z=Math.floor(area.z0/s);z<=Math.floor(area.z1/s);z++){
   if(!hasTile(world,x,z))continue;
   const key=x+','+z,v=villageForTile(world,x,z);
   // An image mask replaces generated trees. Never hit an invisible procedural tree.
   if(!world.tiles?.[key]?.vegetation){
    const lists=forestLists(world,{x,z,lod:0},null,area);
    for(let k=0;k<lists.length;k++)trees(sweep,lists[k],k);
   }
   if(!v||!v.homes.some(h=>h.x>=min.x-75&&h.x<=max.x+75&&h.z>=min.z-75&&h.z<=max.z+75))continue;
   getTown(v,x,z)(sweep);
  }
  traffic(world,sweep,cars,assets);
  return sweep.hit();
 }
 // What stands around a crash: building blocks as oriented boxes [cx,y0,cz,hx,height,hz,yaw] (one per footprint
 // rectangle, same placement and height as the rendered art), trees [x,y,z,height,species], and the ground
 // the explosion throws up. Everything the client needs to shape the blast; computed once per crash.
 contact.environment=(p,R=75)=>{
  const s=world.tileSize,boxes=[],trees=[],r2=R*R;
  const area={x0:p.x-R,x1:p.x+R,z0:p.z-R,z1:p.z+R};
  let village=null;
  for(let x=Math.floor(area.x0/s);x<=Math.floor(area.x1/s);x++)for(let z=Math.floor(area.z0/s);z<=Math.floor(area.z1/s);z++){
   if(!hasTile(world,x,z))continue;const key=x+','+z;
   if(!world.tiles?.[key]?.vegetation){const lists=forestLists(world,{x,z,lod:0},null,area);
    for(let k=0;k<lists.length;k++)for(const t of lists[k]){const dx=t.x-p.x,dz=t.z-p.z;if(dx*dx+dz*dz<r2)trees.push([+t.x.toFixed(2),+t.y.toFixed(2),+t.z.toFixed(2),+(t.height??10+t.r*9).toFixed(2),k]);}}
   const v=villageForTile(world,x,z);if(!v)continue;
   const family=visualFamily(world.seed,x,z);
   for(let hi=0;hi<v.homes.length;hi++){const h=v.homes[hi];
    if(Math.hypot(h.x-p.x,h.z-p.z)>R+60)continue;
    // A damaged building: what still stands of it, so the blast flows through the breaches.
    const dmg=damaged.get(x+','+z+','+hi);
    if(dmg&&dmg.state.alive.some(v=>!v)){const c=Math.cos(dmg.angle),sn=Math.sin(dmg.angle);
     for(const [lx,ly,lz,hx,hh,hz] of structureBoxes(dmg.S,dmg.state.alive)){const cx=dmg.x+c*lx+sn*lz,cz=dmg.z-sn*lx+c*lz;
      if(Math.hypot(cx-p.x,cz-p.z)>R+Math.hypot(hx,hz))continue;
      boxes.push([+cx.toFixed(2),+(dmg.y+ly).toFixed(2),+cz.toFixed(2),+hx.toFixed(2),+hh.toFixed(2),+hz.toFixed(2),+dmg.angle.toFixed(4),x+','+z+','+hi]);}
     continue;}
    const spec=selectVisual(family,h,world.seed,true);
    const a=assets.buildings.get(spec?'kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound):'sk-'+h.assetId);if(!a)continue;
    const scale=a.scale??1,w=Math.max(a.size.x,a.size.z)*scale,d=Math.min(a.size.x,a.size.z)*scale;
    const foot=footingHeights(world,h.x,h.z,w,d,h.angle,0),y=spec?.wing?foot.center-.10:foot.high-.07;
    const top=(a.localBox?a.localBox.max.y:a.size.y)*scale,c=Math.cos(h.angle),sn=Math.sin(h.angle);
    for(const [rx,rz,rw,rd] of (h.rects?.length?h.rects:[[0,0,w,d]])){
     const cx=h.x+c*rx+sn*rz,cz=h.z-sn*rx+c*rz,ext=Math.hypot(rw,rd)/2;
     if(Math.hypot(cx-p.x,cz-p.z)>R+ext)continue;
     boxes.push([+cx.toFixed(2),+y.toFixed(2),+cz.toFixed(2),+(rw/2).toFixed(2),+top.toFixed(2),+(rd/2).toFixed(2),+h.angle.toFixed(4),x+','+z+','+hi]);// last: the building's id
    }
   }
  }
  const tx=Math.floor(p.x/s),tz=Math.floor(p.z/s);village=hasTile(world,tx,tz)?villageForTile(world,tx,tz):null;
  const g=elevation(world,p.x,p.z);let ground='grass';
  if(g<.3)ground='water';
  else{
   const forest=vegetation(world,p.x,p.z),f=surfaceAt(world,p.x,p.z,fieldAt(world,p.x,p.z),g,forest,village);
   ground=f.road>.4?'road':f.court>.25||f.yard>.65&&village?.type==='town'?'paved':forest>.6?'forest':f.yard>.4?'yard':f.kind===2?'plough':f.kind===1?'stubble':'grass';
  }
  return {boxes,trees,ground};
 };
 // Building structure in its own frame (same frame as its model and footprint): needs the model's eave and top.
 function structureFor(bid,h,key,a,y){
  const d=damaged.get(bid);if(d)return d;
  if(!/^kit-|^sk-sa-/.test(key))return null;
  const S=buildStructure({asset:key.startsWith('sk-')?key.slice(3):key,rects:h.rects?.length?h.rects:[[0,0,a.size.x,a.size.z]],eave:a.front?.eave??a.size.y*.7,top:a.size.y});
  return S&&{S,state:newState(S),y,bid,angle:h.angle+(a.yaw??0),x:h.x,z:h.z,triangles:null};
 }
 function standing(d){
  // Twelve triangles per element still standing, in the building frame.
  const out=[];
  for(const e of d.S.els){if(!d.state.alive[e.id])continue;const [cx,cy,cz]=e.c,[hx,hy,hz]=e.h;
   const p=(i,j,k)=>[cx+i*hx,cy+j*hy,cz+k*hz];
   for(const [a,b,c,dd] of [[p(-1,-1,-1),p(1,-1,-1),p(1,1,-1),p(-1,1,-1)],[p(-1,-1,1),p(-1,1,1),p(1,1,1),p(1,-1,1)],[p(-1,-1,-1),p(-1,1,-1),p(-1,1,1),p(-1,-1,1)],
    [p(1,-1,-1),p(1,-1,1),p(1,1,1),p(1,1,-1)],[p(-1,1,-1),p(1,1,-1),p(1,1,1),p(-1,1,1)],[p(-1,-1,-1),p(-1,-1,1),p(1,-1,1),p(1,-1,-1)]])out.push(...a,...b,...c,...a,...c,...dd);}
  return batches(new Float32Array(out),32);
 }
 // A blast (charge W kg TNT-equivalent at p): damage every building in reach. Returns what changed, per
 // building: broken glass, elements broken by the blast (with how far over their strength), the collapse
 // that follows in stages, and the packed state.
 // Every building as it was (the hourly restoration).
 contact.restore=()=>damaged.clear();
 contact.snapshot=list=>{
  for(const {bid,asset:key,state} of list||[]){
   if(damaged.get(bid)?.packed===state)continue;
   const [x,z,i]=bid.split(',').map(Number),h=villageForTile(world,x,z)?.homes[i],a=assets.buildings.get(key);
   if(!h||!a)continue;
   const d=structureFor(bid,h,key,a,0);if(!d)continue;
   d.state=unpackState(d.S,state);d.packed=state;
   d.triangles=d.state.alive.includes(0)?standing(d):null;
   damaged.set(bid,d);
  }
 };
 contact.blast=(p,W)=>{
  const s=world.tileSize,reach=Math.cbrt(W)*24,out=[];
  for(let x=Math.floor((p.x-reach)/s);x<=Math.floor((p.x+reach)/s);x++)for(let z=Math.floor((p.z-reach)/s);z<=Math.floor((p.z+reach)/s);z++){
   if(!hasTile(world,x,z))continue;const v=villageForTile(world,x,z);if(!v)continue;
   const family=visualFamily(world.seed,x,z);
   v.homes.forEach((h,i)=>{
    if(Math.hypot(h.x-p.x,h.z-p.z)>reach+40)return;
    const spec=selectVisual(family,h,world.seed,true),key=spec?'kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound):'sk-'+h.assetId;
    const a=assets.buildings.get(key);if(!a)return;
    const scale=a.scale??1,w=Math.max(a.size.x,a.size.z)*scale,dd=Math.min(a.size.x,a.size.z)*scale;
    const foot=footingHeights(world,h.x,h.z,w,dd,h.angle,0),y=spec?.wing?foot.center-.10:foot.high-.07;
    const bid=x+','+z+','+i,d=structureFor(bid,h,key,a,y);if(!d)return;
    const c=Math.cos(d.angle),sn=Math.sin(d.angle),dx=p.x-h.x,dz=p.z-h.z;
    const r=applyBlast(d.S,d.state,{x:c*dx-sn*dz,y:p.y-y,z:sn*dx+c*dz,W});
    const stages=collapse(d.S,d.state);
    if(!r.failed.length&&!r.glass.length&&!stages.length)return;
    damaged.set(bid,d);if(r.failed.length||stages.length)d.triangles=standing(d);
    out.push({bid,asset:key,glass:r.glass,failed:r.failed.map(([id,q])=>[id,+q.toFixed(2)]),stages,state:packState(d.S,d.state)});
   });
  }
  return out;
 };
 contact.warm=p=>{
  const x=Math.floor(p.x/world.tileSize),z=Math.floor(p.z/world.tileSize);
  const v=villageForTile(world,x,z);
  if(v&&v.homes.some(h=>Math.hypot(h.x-p.x,h.z-p.z)<300))getTown(v,x,z);
 };
 return contact;
}
