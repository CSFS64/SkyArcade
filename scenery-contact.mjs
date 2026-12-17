// Server-only, independent of camera LOD, frustum culling and client load order.
import {Vector3,Matrix4,Box3,LatheGeometry,Vector2,Quaternion} from 'three';
import {hasTile,elevation,vegetation} from './public/world-pack.mjs';
import {forestLists} from './public/scene-build.mjs';
import {nearGroundHeight,footingHeights,villageForTile,surfaceAt,fieldAt} from './public/countryside-layout.mjs';
import {visualFamily,selectVisual,visualSkirt} from './public/village-visual.mjs';
import {villageLife,houseLinks,populateYard} from './public/village-life.mjs';
import {PARKED_CARS} from './public/vehicle-art.mjs';
import {flightSweep,sceneryRay,batches} from './flight-contact.mjs';
import {contactAssets} from './contact-assets.mjs';
import {buildingKey,makeFracture,roofPanels,roofPanelPose,supportsVillageFracture,toWorld} from './public/building-damage.mjs';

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
function settlement(world,v,tx,tz,assets,damage){
 const family=visualFamily(world.seed,tx,tz),items=[],placed=new Map(),street=[],skirts=[];
 const add=(type,a,m,building=null)=>{
  const size=a.size;
  const box=(a.localBox?a.localBox.clone():new Box3(new Vector3(-size.x/2,0,-size.z/2),new Vector3(size.x/2,size.y,size.z/2))).applyMatrix4(m);
  items.push({type,box,m,triangles:a.triangles,building,fracture:null});
 };
 for(const h of v.homes){
  const spec=selectVisual(family,h,world.seed,true);
  const key=spec?'kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound):'sk-'+h.assetId;
  const a=assets.buildings.get(key);if(!a)continue;
  const scale=a.scale??1,w=Math.max(a.size.x,a.size.z)*scale,d=Math.min(a.size.x,a.size.z)*scale;
  const foot=footingHeights(world,h.x,h.z,w,d,h.angle,0);
  const y=spec?.wing?foot.center-.10:foot.high-.07;
  const m=matrix(h.x,y,h.z,h.angle+(a.yaw??0),scale);
  const f0=a.front;
  // Only base-game single-body village houses have this support layout.
  let b=null;
  if(h.kind==='house'&&supportsVillageFracture(spec,a.baseRects?.[0])&&f0&&f0.z<-.5){
   b={id:buildingKey(h.x,h.z),x:h.x,y,z:h.z,yaw:h.angle,x0:f0.x0,x1:f0.x1,z0:f0.z,z1:a.baseRects[0].z*2-f0.z,eave:f0.eave,h:f0.eave+5.3*spec.roofH+.1};
   b.floor=Math.max(...[-1,0,1].map(i=>{const [x,,z]=toWorld(b,0,0,i*(b.z1+.85));return nearGroundHeight(world,x,z)-y;}));
  }
  add('building',a,m,b);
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
  for(const item of items){
   const d=item.building&&damage.get(item.building.id);
   if(!d){if(sweep.bounds.intersectsBox(item.box))sweep.mesh(item.type,item.triangles,item.m,undefined,0,item.building);continue;}
   if(!sweep.bounds.intersectsBox(item.box.clone().expandByScalar(8)))continue;
   if(item.fracture?.d!==d){
    const wall=[],roof=roofPanels(d).map(p=>({p,points:[]})),emit=a=>(...q)=>{for(const p of q)a.push(...p);};
    const divide=makeFracture(d,d.cuts),wallEmit=emit(wall),roofEmit=(a,b,c,id)=>roof[id].points.push(...a,...b,...c);
    for(const {positions:p} of item.triangles)for(let i=0;i<p.length;i+=9)divide([Array.from(p.subarray(i,i+3)),Array.from(p.subarray(i+3,i+6)),Array.from(p.subarray(i+6,i+9))],wallEmit,roofEmit);
    item.fracture={d,wall:batches(new Float32Array(wall),24),roof:roof.map(({p,points})=>({p,triangles:batches(new Float32Array(points),24)}))};
   }
   sweep.mesh('building',item.fracture.wall,item.m,undefined,0,item.building);
   const now=Date.now();
   for(const {p,triangles} of item.fracture.roof){
    const pose=roofPanelPose(d,p.id,now);
    let m=item.m;
    if(pose){
     const rotation=new Matrix4().makeRotationFromQuaternion(new Quaternion(...pose.q));
     rotation.setPosition(...pose.center);
     m=item.m.clone().multiply(rotation).multiply(new Matrix4().makeTranslation(...p.center.map(n=>-n)));
    }
    sweep.mesh(pose?'roof_debris':'building',triangles,m,undefined,0,pose?null:item.building);
   }
  }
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
 const assets=await contactAssets(),cache=new Map(),damage=new Map();
 function getTown(v,x,z){
  const key=x+','+z;
  const check=cache.get(key)??settlement(world,v,x,z,assets,damage);
  cache.delete(key);cache.set(key,check);
  if(cache.size>6)cache.delete(cache.keys().next().value);
  return check;
 }
 function contact(from,to,cars=[],pointRay=false){
  const sweep=pointRay?sceneryRay(from,to):flightSweep(from,to),{min,max}=sweep.bounds,s=world.tileSize;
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
 contact.setDamage=(list)=>{
  const old=new Map(damage);damage.clear();
  for(const d of list){const prev=old.get(d.id);damage.set(d.id,prev?.version===d.version?prev:d);}
 };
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
   for(const h of v.homes){
    if(Math.hypot(h.x-p.x,h.z-p.z)>R+60)continue;
    const spec=selectVisual(family,h,world.seed,true);
    const a=assets.buildings.get(spec?'kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound):'sk-'+h.assetId);if(!a)continue;
    const scale=a.scale??1,w=Math.max(a.size.x,a.size.z)*scale,d=Math.min(a.size.x,a.size.z)*scale;
    const foot=footingHeights(world,h.x,h.z,w,d,h.angle,0),y=spec?.wing?foot.center-.10:foot.high-.07;
    const top=(a.localBox?a.localBox.max.y:a.size.y)*scale,c=Math.cos(h.angle),sn=Math.sin(h.angle);
    for(const [rx,rz,rw,rd] of (h.rects?.length?h.rects:[[0,0,w,d]])){
     const cx=h.x+c*rx+sn*rz,cz=h.z-sn*rx+c*rz,ext=Math.hypot(rw,rd)/2;
     if(Math.hypot(cx-p.x,cz-p.z)>R+ext)continue;
     boxes.push([+cx.toFixed(2),+y.toFixed(2),+cz.toFixed(2),+(rw/2).toFixed(2),+top.toFixed(2),+(rd/2).toFixed(2),+h.angle.toFixed(4)]);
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
 contact.warm=p=>{
  const x=Math.floor(p.x/world.tileSize),z=Math.floor(p.z/world.tileSize);
  const v=villageForTile(world,x,z);
  if(v&&v.homes.some(h=>Math.hypot(h.x-p.x,h.z-p.z)<300))getTown(v,x,z);
 };
 return contact;
}
