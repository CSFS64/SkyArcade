import {BUILDING_ASSETS} from './building-assets.mjs';
import {SETTLEMENT_BY_ID,isPaved,isHomestead} from './settlement-catalog.mjs';
import {KIT_FOOTPRINTS} from './kit-footprints.mjs';
import {selectVisual,visualFamily} from './village-visual.mjs';
// Art direction for a fictional temperate landscape. No geographic data.
import { elevation, vegetation } from './world-pack.mjs';
export const clamp01=v=>Math.max(0,Math.min(1,v));
export const smooth=t=>t*t*(3-2*t);
export const mix=(a,b,t)=>a+(b-a)*t;
export function hash(x,z,s){let h=Math.imul(x,374761393)^Math.imul(z,668265263)^Math.imul(s,1274126177);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;}
export function noise(x,z,s){const i=Math.floor(x),j=Math.floor(z),u=smooth(x-i),v=smooth(z-j);return mix(mix(hash(i,j,s),hash(i+1,j,s),u),mix(hash(i,j+1,s),hash(i+1,j+1,s),u),v);}
export function fieldAt(p,x,z){const s=p.seed;const wx=x+(noise(x/650,z/650,s+81)-.5)*75,wz=z+(noise(x/650,z/650,s+82)-.5)*75;
 const a=wx/285,b=wz/285,i=Math.floor(a),j=Math.floor(b);let nearest=Infinity,second=Infinity,fx=0,fz=0;
 for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){const xx=i+dx,zz=j+dz,cx=xx+.16+.68*hash(xx,zz,s+90),cz=zz+.16+.68*hash(xx,zz,s+91),d=(a-cx)**2+(b-cz)**2;if(d<nearest){second=nearest;nearest=d;fx=xx;fz=zz;}else if(d<second)second=d;}
 return {fx,fz,gap:second-nearest};
}
// Belts follow selected parcel boundaries and low-lying banks. The same
// signal is used by the albedo and the decorative forest renderer.
export function shelterAt(p,x,z,field=fieldAt(p,x,z),h=elevation(p,x,z)){
 if(h<3)return 0;
 const width=.065+.045*noise(x/580,z/580,p.seed+140);
 const line=(1-smooth(clamp01(field.gap/width)))*smooth(clamp01((noise(x/440,z/440,p.seed+141)-.22)/.22));
 const bank=(1-smooth(clamp01((h-5)/15)))*.64*smooth(clamp01((h-3)/4));
 return Math.max(line,bank);
}
// Settlement layout after the post-war Eastern European pattern (fictional, seeded; no real places):
// street villages whose homestead strips run back from the street (house at the street, summer
// kitchen and barn behind, orchard, then long vegetable strips; neighbouring rows meet back to back),
// a centre with church, school, club, council and shops, and a collective-farm yard on the outskirts.
// Small towns add a panel-block micro-district, apartment blocks on the main street, a clinic, an
// industrial edge with a grain elevator, and denser private plots. Same outputs as before.
const TYPE_SPEC=Object.freeze({
 farmstead:{half:[50,95],extra:0,plotW:[32,44],plotD:[55,85],street:[3,3.8],villa:.08,setback:[3,6],verge:[2.5,3.5],farm:0},
 village:{half:[230,380],extra:1,plotW:[20,30],plotD:[70,110],street:[4.2,5.5],villa:.10,setback:[2.5,6],verge:[4,6.5],farm:.7},
 large:{half:[330,440],extra:2,plotW:[19,28],plotD:[65,100],street:[5,6.5],villa:.14,setback:[2.5,5],verge:[4,6],farm:.85},
 town:{half:[360,450],extra:2,plotW:[15,22],plotD:[42,62],street:[6.5,8],villa:.20,setback:[2,4],verge:[3,4],farm:.45}
});
const CENTRE=Object.freeze({
 farmstead:[],
 village:['sa-shop','sa-church','sa-club'],
 large:['sa-church','sa-school','sa-club','sa-shop','sa-council','sa-shop'],
 town:['sa-church','sa-school','sa-club','sa-shop','sa-council','sa-clinic','sa-shop','sa-shop']
});
export function settlementType(p,tx,tz){
 const k=p.seed+190,r=hash(tx,tz,k+15);
 return r<.14?'farmstead':r<.60?'village':r<.83?'large':'town';
}
// Settlement layouts are pure functions of the world and tile; props, ground cover, forest and terrain
// art all ask for the same tiles, so keep the recent ones.
const villageCache=new WeakMap();
export function villageForTile(p,tx,tz){
 if(p.generator!=='fictional-rolling-v1'||p.tiles?.[`${tx},${tz}`]?.albedo||p.tiles?.[`${tx},${tz}`]?.vegetation)return null;
 let cache=villageCache.get(p);if(!cache){cache=new Map();villageCache.set(p,cache);}
 const key=tx+','+tz+','+p.seed+','+p.tileSize;
 if(cache.has(key)){const v=cache.get(key);cache.delete(key);cache.set(key,v);return v;}
 const v=generateVillage(p,tx,tz);cache.set(key,v);if(cache.size>100)cache.delete(cache.keys().next().value);
 return v;
}
// Real footprint of the art that will stand on a plot (Blender kit, see kit-footprints.mjs), in the model
// frame: ground extents gw × gd centred at (gx, gz), bounds bw × bd (eaves), and the base rectangles.
// Houses resolve their visual variant exactly as the renderer does (family of the tile, roof seed).
export function artFootprint(p,family,asset,roof){
 let fp=null;
 if(asset.kind==='house'&&BUILDING_ASSETS.includes(asset)){const spec=selectVisual(family,{kind:'house',roof,assetId:asset.id},p.seed,true);if(spec)fp=KIT_FOOTPRINTS['kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound)];}
 else fp=KIT_FOOTPRINTS['sk-'+asset.id];
 if(!fp)return {gw:asset.width,gd:asset.depth,gx:0,gz:0,bw:asset.width,bd:asset.depth,rects:[[0,0,asset.width,asset.depth]]};
 const [x0,x1,z0,z1]=fp.ground;
 return {gw:x1-x0,gd:z1-z0,gx:(x0+x1)/2,gz:(z0+z1)/2,bw:Math.max(fp.w,x1-x0),bd:Math.max(fp.d,z1-z0),rects:fp.rects};
}
// Model origin for a ground-footprint centre q, given the final yaw (Object3D.rotation.y).
const originOf=(q,angle,fp)=>{const c=Math.cos(angle),s=Math.sin(angle);return {x:q.x-(c*fp.gx+s*fp.gz),z:q.z-(-s*fp.gx+c*fp.gz)};};
// Metres in the building frame. The tree plan and the service road
// must agree even on blocks with projecting entrance landings.
export function apartmentFront(rects){
 const bays=Math.max(1,Math.round(rects[0][2]/15));
 const front=Math.min(...rects.map(r=>r[1]-r[3]/2));
 const walk1=front-1,drive0=walk1-1,width=5.6;
 return {bays,front,walk1,drive0,drive1:drive0-width,width};
}

function generateVillage(p,tx,tz){
 const s=p.tileSize,k=p.seed+190,R=(i,j=0)=>hash(tx*37+i*17,tz*43+j*29,k+101+i),r=hash(tx,tz,k+15);
 if(s<1000||hash(tx,tz,k)>.58)return null;
 const type=settlementType(p,tx,tz),S=TYPE_SPEC[type],lerp=(a,t)=>a[0]+(a[1]-a[0])*t;
 const half=Math.min(lerp(S.half,R(1)),s*.23),laneWidth=lerp(S.street,R(2)),meanDepth=lerp(S.plotD,.5);
 // Streets. Parallel residential streets sit two plot depths apart so the gardens meet back to back.
 const rows=[{offset:0,start:-half,end:half,width:laneWidth,wave:0,phase:0,skew:0,depth:S.plotD[1],role:'street',main:true}];
 const spacing=2*meanDepth+lerp(S.street,.3)+6,microSide=R(5)<.5?-1:1;
 const extra=type==='village'?(R(3)<.45?1:0):S.extra;
 let microOffset=0;
 if(type==='town'){
  microOffset=microSide*(S.plotD[0]+62+18*R(6));
  rows.push({offset:microOffset,start:-half*(.42+.2*R(7)),end:half*(.42+.2*R(8)),width:7,wave:0,phase:0,skew:(R(19)-.5)*8,depth:70,role:'micro'});
 }
 for(let i=1;i<=extra;i++){
  const sign=type==='town'?-microSide:(i%2?(R(5,i)<.5?-1:1):0),side=sign||-Math.sign(rows[1]?.offset||1);
  const level=type==='town'?i:Math.ceil(i/2);
  rows.push({offset:side*level*spacing,start:-half*(.55+.37*R(7,i)),end:half*(.55+.37*R(8,i)),width:lerp(S.street,.15)*.85,wave:3+5*R(10,i),phase:Math.PI*2*R(11,i),skew:(R(19,i)-.5)*16,depth:S.plotD[1],role:'street'});
 }
 // Collective-farm yard beyond the gardens, and a town's industrial edge with the grain elevator.
 const outer=side=>Math.max(0,...rows.filter(q=>Math.sign(q.offset)===side||q.offset===0).map(q=>Math.abs(q.offset)));
 if(S.farm&&R(20)<S.farm){
  const side=type==='town'?-microSide:(R(21)<.5?-1:1),u0=(R(22)<.5?-1:1)*half*(.25+.35*R(23)),len=150+90*R(24);
  rows.push({offset:side*(outer(side)+meanDepth+85),start:u0-len/2,end:u0+len/2,width:4.2,wave:0,phase:0,skew:0,depth:95,role:'farm'});
 }
 if(type==='town'){
  const u0=(R(25)<.5?-1:1)*half*(.3+.3*R(26)),len=170+70*R(27);
  rows.push({offset:microSide*(Math.abs(microOffset)+125),start:u0-len/2,end:u0+len/2,width:6,wave:0,phase:0,skew:0,depth:60,role:'industry'});
 }
 rows.sort((a,b)=>a.offset-b.offset);
 const lanes=rows.map(q=>q.offset),spread=Math.max(...rows.map(q=>Math.abs(q.offset)+q.depth))+20;
 const bend=5+23*R(13),phase=Math.PI*2*R(14),bend2=3+11*R(15);
 const curve=u=>bend*Math.sin(u/half*Math.PI*.8+phase)+bend2*Math.sin(u/half*Math.PI*1.6+phase*.5);
 const rowAt=(row,u)=>row.offset+row.wave*Math.sin(u/half*Math.PI+row.phase)+row.skew*u/half;
 const homeRows=rows.filter(q=>q.role==='street'||q.role==='micro');
 const commonStart=Math.max(...homeRows.map(row=>row.start)),commonEnd=Math.min(...homeRows.map(row=>row.end));
 const cross=[],crossSpans=[],homeLo=Math.min(...homeRows.map(q=>q.offset)),homeHi=Math.max(...homeRows.map(q=>q.offset));
 if(homeRows.length>1){
  const count=type==='town'?3:type==='large'?2:1+(R(17)>.3?1:0);
  for(let c=0;c<count;c++)cross.push(commonStart+(commonEnd-commonStart)*((c+.5+(R(16,c)-.5)*.5)/count));
 }else if(type!=='farmstead')cross.push((R(16)-.5)*half*.6);
 for(const u of cross)crossSpans.push({u,lo:homeLo,hi:homeHi});
 // Lanes out to the farm yard and the industrial edge start at the main street.
 for(const row of rows)if(row.role==='farm'||row.role==='industry'){const u=(row.start+row.end)/2;cross.push(u);crossSpans.push({u,lo:Math.min(0,row.offset),hi:Math.max(0,row.offset)});}
 cross.sort((a,b)=>a-b);crossSpans.sort((a,b)=>a.u-b.u);
 const centreU=type==='farmstead'?Infinity:crossSpans.filter(c=>c.lo<=0&&c.hi>=0&&c.hi-c.lo<=homeHi-homeLo+1).map(c=>c.u).reduce((best,c)=>Math.abs(c)<Math.abs(best)?c:best,cross[0]??0);
 const centreHalf=type==='town'?115:type==='large'?90:55;
 for(let a=0;a<10;a++){
  const x=(tx+.35+.30*hash(tx+a*31,tz,k+1))*s,z=(tz+.35+.30*hash(tx,tz+a*31,k+2))*s;
  const angle=(hash(tx+a,tz,k+3)-.5)*Math.PI,co=Math.cos(angle),si=Math.sin(angle);
  const point=(u,v)=>({x:x+co*u-si*(v+curve(u)),z:z+si*u+co*(v+curve(u))});
  const samples=[point(-half,-spread),point(-half,spread),point(half,-spread),point(half,spread),point(0,-spread),point(0,spread),{x,z}];
  if(samples.some(q=>q.x<=tx*s+12||q.x>=(tx+1)*s-12||q.z<=tz*s+12||q.z>=(tz+1)*s-12))continue;
  const heights=samples.map(q=>elevation(p,q.x,q.z));
  if(Math.min(...heights)<15||Math.max(...heights)-Math.min(...heights)>42||vegetation(p,x,z)>.53)continue;
  const homes=[],lots=[],lotGroups=rows.map(()=>[[],[]]),gardenTrees=[];
  const inside=q=>q.x>tx*s+12&&q.x<(tx+1)*s-12&&q.z>tz*s+12&&q.z<(tz+1)*s-12;
  // Cross streets (with the widening where they meet the outer rows): is [ua,ub] × [va,vb] clear of them?
  const crossClear=(ua,ub,va,vb,margin=3)=>!crossSpans.some(c=>{const lo=c.lo-(c.lo<0?4:0),hi=c.hi+(c.hi>0?4:0);return ub>c.u-2.7-margin&&ua<c.u+2.7+margin&&Math.max(va,vb)>lo&&Math.min(va,vb)<hi;});
  // Distance from (u,v) to the nearest street surface edge (negative on it).
  const roadGap=(u,v)=>{let g=Infinity;for(const row of rows){if(u<row.start-4||u>row.end+4)continue;g=Math.min(g,Math.abs(v-rowAt(row,u))-row.width/2);}
   for(const c of crossSpans){const lo=c.lo-(c.lo<0?4:0),hi=c.hi+(c.hi>0?4:0);if(v>lo&&v<hi)g=Math.min(g,Math.abs(u-c.u)-2.7);}return g;};
  // Near a homestead fence line (front, sides, yard back)?
  const nearFence=(u,v,r)=>lots.some(l=>{if(l.fence==null)return false;const row=rows[l.rowIndex],d=(v-rowAt(row,u))*l.side-row.width/2,lu0=l.left??l.u-l.width/2,lu1=l.right??l.u+l.width/2,back=l.yardDepth??l.setback+l.houseDepth+14;
   if(u<lu0-r||u>lu1+r||d<l.fence-r||d>back+r)return false;return Math.abs(d-l.fence)<r||Math.abs(d-back)<r||Math.abs(u-lu0)<r||Math.abs(u-lu1)<r;});
  const pavementPlan=[],mainIndex=rows.findIndex(q=>q.main);
  // Pavements (concrete slabs; drawn by street life): both sides of a town's main and panel-block streets,
  // one side of a large village's centre stretch. d0..d1 from the road edge.
  const pavements=pavementPlan;
  if(type==='town'){for(const side of [-1,1])pavements.push({row:mainIndex,side,u0:rows[mainIndex].start+4,u1:rows[mainIndex].end-4,d0:.2,d1:2.4});
   const mi=rows.findIndex(q=>q.role==='micro');if(mi>=0)for(const side of [-1,1])pavements.push({row:mi,side,u0:rows[mi].start+2,u1:rows[mi].end-2,d0:.2,d1:2.0});}
  else if(type==='large'&&Number.isFinite(centreU))pavements.push({row:mainIndex,side:R(63)<.5?-1:1,u0:Math.max(rows[mainIndex].start+4,centreU-190),u1:Math.min(rows[mainIndex].end-4,centreU+190),d0:.2,d1:1.8});
  // Overhead heating mains along a town's panel-block street (drawn by street life): kept clear of trees.
  const mains=[];
  if(type==='town'){const mi=rows.findIndex(q=>q.role==='micro');if(mi>=0)mains.push({row:mi,side:R(64)<.5?-1:1,u0:rows[mi].start+8,u1:rows[mi].end-6,d:4.2});}
  const onPavement=(u,v)=>pavementPlan.some(q=>{const row=rows[q.row],d=(v-rowAt(row,u))*q.side-row.width/2;return u>q.u0-1&&u<q.u1+1&&d>q.d0-.8&&d<q.d1+.8;})||
   mains.some(q=>{const row=rows[q.row],d=(v-rowAt(row,u))*q.side-row.width/2;return u>q.u0-2&&u<q.u1+2&&Math.abs(d-q.d)<2.2;});
  // sp: species for the walking/impostor art (0 broadleaf, 2 Lombardy poplar, 3 birch; 1 pine is forest only).
  const tree=(u,v,height,seed,sp=0)=>{const q=point(u,v);if(!inside(q)||elevation(p,q.x,q.z)<14||gardenTrees.some(t=>Math.abs(t.x-q.x)<4.5&&Math.abs(t.z-q.z)<4.5))return;if(homes.some(h=>Math.abs(h.u-u)<h.w/2+2.5&&Math.abs(h.v-v)<h.d/2+2.5))return;
   if(roadGap(u,v)<1.2||nearFence(u,v,.75)||onPavement(u,v))return;gardenTrees.push({...q,height,sp,r:hash(Math.round(u*7),Math.round(v*7),k+41+seed),s:hash(Math.round(v*7),Math.round(u*7),k+42+seed)});};
  const yawAt=(row,u,side,jitter)=>-angle-Math.atan((curve(u+1)-curve(u-1)+rowAt(row,u+1)-rowAt(row,u-1))/2)+(side<0?Math.PI:0)+jitter;
  // Place one building. w/d: footprint along/away from the street; perp turns a block end-on to the street.
  const vergeOf=li=>lerp(S.verge,R(55,li));
  const family=visualFamily(p.seed,tx,tz);
  // World → village (u, v) and the ground corners of a footprint placed at origin with yaw (for curved roads,
  // where a building turned to the road is not aligned with the v offset).
  const toUV=(wx,wz)=>{const dx=wx-x,dz=wz-z,uu=dx*co+dz*si;return {u:uu,v:-dx*si+dz*co-curve(uu)};};
  const cornersUV=(fp,origin,yaw)=>{const c=Math.cos(yaw),sn=Math.sin(yaw),out=[];for(const [rx,rz,rw,rd] of fp.rects)for(const [sx,sz] of [[-1,-1],[1,-1],[1,1],[-1,1]]){const lx=rx+sx*rw/2,lz=rz+sz*rd/2;out.push(toUV(origin.x+c*lx+sn*lz,origin.z-sn*lx+c*lz));}return out;};
  const distOf=(row,side,c)=>(c.v-rowAt(row,c.u))*side-row.width/2;
  // Place one building by its real ground footprint (u along the street, v away from it); the model origin is
  // offset so the footprint lands where planned. Spacing between buildings uses the eaves.
  function place(li,side,u,asset,{kind,setback,lotW,lotD,perp=false,jitter=0,slope=3.5,style,seed,fence=null}){
   const row=rows[li],roof=R(30,seed),fp=artFootprint(p,family,asset,roof);
   const w=perp?fp.gd:fp.gw,d=perp?fp.gw:fp.gd,bw=perp?fp.bd:fp.bw,bd=perp?fp.bw:fp.bd;
   const street=rowAt(row,u),angle=yawAt(row,u,side,jitter)+(perp?Math.PI/2:0);
   // Push the building back until its nearest ground corner keeps the planned setback.
   let v=street+side*(row.width/2+setback+d/2),q=point(u,v),corners=cornersUV(fp,originOf(q,angle,fp),angle);
   for(let k=0;k<3;k++){const deficit=setback-Math.min(...corners.map(c=>distOf(row,side,c)));if(deficit<=.03)break;v+=side*deficit;q=point(u,v);corners=cornersUV(fp,originOf(q,angle,fp),angle);}
   if(!inside(q))return null;
   const heights=[point(u-w/2,v-d/2),point(u+w/2,v-d/2),point(u-w/2,v+d/2),point(u+w/2,v+d/2)].map(c=>elevation(p,c.x,c.z));
   if(elevation(p,q.x,q.z)<14||Math.max(...heights)-Math.min(...heights)>slope)return null;
   if(homes.some(h=>Math.abs(h.u-u)<(h.bw+bw)/2+1.2&&Math.abs(h.v-v)<(h.bd+bd)/2+1.2))return null;
   if(!crossClear(u-bw/2,u+bw/2,street,v+side*d/2,1.3))return null;
   const home={...originOf(q,angle,fp),u,v,w,d,bw,bd,mbw:fp.bw,mbd:fp.bd,h:asset.height,kind,assetId:asset.id,angle,roof,shed:false,tint:.86+.14*R(37,seed),rects:fp.rects};
   const neighbor=rows[li+side],available=neighbor?Math.abs(rowAt(neighbor,u)-street)*.5-row.width*.5-2:lotD;
   const depth=Math.max(setback+d+2,Math.min(available,lotD));
   // The plot stops short of a cross street (its side fence would stand on the road).
   let left=u-lotW/2,right=u+lotW/2;const far=street+side*(row.width/2+depth);
   for(const c of crossSpans){const lo=c.lo-(c.lo<0?4:0),hi=c.hi+(c.hi>0?4:0);if(Math.max(street,far)<lo||Math.min(street,far)>hi)continue;
    if(c.u<u&&c.u+3.5>left)left=c.u+3.5;if(c.u>u&&c.u-3.5<right)right=c.u-3.5;}
   if(right-left<w+1.5||corners.some(c=>c.u<left+.5||c.u>right-.5))return null;
   const houseBack=Math.max(...corners.map(c=>distOf(row,side,c)));
   const lot={u,v,row:street,side,width:right-left,left,right,depth,kind,setback,fence,front:street+side*row.width/2,style,houseDepth:d,houseWidth:w,houseBack,rowIndex:li};
   homes.push(home);lots.push(lot);lotGroups[li][side===1?1:0].push(lot);
   return {home,lot};
  }
  // Panel blocks, early brick blocks and two-storey post-war houses, all Blender-built (settlement-kit.py).
  const houses=BUILDING_ASSETS.filter(b=>b.kind==='house');
  const flat=(j,tall)=>{const q=R(31,j);if(tall&&q<.3)return SETTLEMENT_BY_ID[q<.11?'sa-panel9':q<.21?'sa-panel12':'sa-tower16'];if(q<.62)return SETTLEMENT_BY_ID[R(32,j)<.45?'sa-panel5s':'sa-panel5'];return SETTLEMENT_BY_ID[R(32,j)<.5?'sa-brick5':'sa-house2'];};
  const mixBrick=.32+.37*R(22),mixWood=.13+.19*R(23);
  const centreQueue={'-1':[],'1':[]};CENTRE[type].forEach((id,i)=>centreQueue[i%2?-1:1].push(SETTLEMENT_BY_ID[id]));
  for(let li=0;li<rows.length;li++)for(const side of [-1,1]){
   const row=rows[li];let cursor=row.start+6+8*R(20,li*3+side),i=0;
   while(cursor<row.end-8){
    const j=i+li*101+side*211,h=R(30,j),style=R(39,j);i++;
    if(row.role==='farm'||row.role==='industry'){
     // Barns end-on to the farm lane on the far side; sheds, stores and the water tower opposite.
     const farSide=Math.sign(row.offset)||1,list=row.role==='farm'?(side===farSide?['sa-barn','sa-barn','sa-barn','sa-barn','sa-barn']:['sa-hangar','sa-store','sa-tower','sa-store','sa-hangar']):(side===farSide?(i===1?['sa-elevator']:['sa-store','sa-store','sa-hangar']):['sa-hangar','sa-store','sa-hangar','sa-tower']);
     const asset=SETTLEMENT_BY_ID[list[row.role==='industry'&&side===farSide?(i-1)%list.length:(i-1)%list.length]],perp=asset.id==='sa-barn'||asset.id==='sa-store'&&row.role==='farm';
     const w=perp?asset.depth:asset.width,u=cursor+w/2;cursor+=w+10+10*R(33,j);
     if(u+w/2>row.end)break;
     place(li,side,u,asset,{kind:asset.kind,setback:6+4*R(35,j),lotW:w+10,lotD:(perp?asset.width:asset.depth)+20,perp,slope:4.5,style,seed:j});
     continue;
    }
    if(row.role==='micro'){
     // Free-standing blocks in greenery: five-storey blocks, some nine-storey ones, end-on or parallel.
     const asset=flat(j,true),perp=R(34,j)<.5;
     // The lot spans the whole gap to the next block: the estate is lawn and trees, not field.
     const w=perp?asset.depth:asset.width,gap=18+16*R(33,j),u=cursor+w/2;cursor+=w+gap;
     if(u+w/2>row.end)break;
     const placed=place(li,side,u,asset,{kind:'apartment',setback:8+10*R(35,j),lotW:w+gap+.5,lotD:70,perp,slope:5,style,seed:j});
     // Courtyard trees: limes, birches and poplars in front of and behind each block.
     if(placed)for(let t=0;t<9;t++){const back=t%3!==0,q=R(44,j*9+t),sp=q<.32?3:q<.52?2:0;tree(u+(R(40,j*9+t)-.5)*(w+14),placed.home.v+side*(back?placed.home.d/2+5+16*R(41,j*9+t):-(placed.home.d/2+11+4*R(43,j*9+t))),(7+7*R(42,j*9+t))*(sp===2?1.6:sp===3?1.15:1),j*9+t+20000,sp);}
     continue;
    }
    // Street: the centre gets public buildings, a town's main street gets apartment blocks near it.
    const centre=row.main&&Math.abs(cursor-centreU)<centreHalf;
    if(centre&&centreQueue[side].length){
     const asset=centreQueue[side][0],w=asset.width,u=cursor+w/2+3;
     if(Math.abs(u-centreU)<w/2+9){cursor=Math.max(cursor+1,centreU+10);continue;}
     cursor+=w+10+6*R(33,j);
     if(place(li,side,u,asset,{kind:asset.kind,setback:asset.kind==='church'?14:6+4*R(35,j),lotW:w+10,lotD:asset.depth+28,slope:5,style,seed:j})){
      centreQueue[side].shift();
      if(asset.kind==='church')for(let t=0;t<6;t++)tree(u+(t%2?1:-1)*(w/2+4),rowAt(row,u)+side*(row.width/2+6+t*7),(8+5*R(43,j*6+t))*(t>3?1.3:1),j*6+t,t>3?3:0);
     }
     continue;
    }
    if(row.main&&Math.abs(cursor-centreU)<9){cursor=Math.max(cursor+1,centreU+10);continue;}
    const urban=type==='town'&&row.main&&Math.abs(cursor-centreU)<centreHalf+170&&R(31,j)<.7;
    if(urban){
     const asset=flat(j,false),u=cursor+asset.width/2+4;cursor+=asset.width+14+10*R(33,j);
     if(u+asset.width/2>row.end)break;
     place(li,side,u,asset,{kind:'apartment',setback:7+5*R(35,j),lotW:asset.width+12,lotD:asset.depth+26,slope:5,style,seed:j});
     continue;
    }
    // Homestead strip: house near the street, outbuildings, orchard, vegetable strips to the back.
    const villa=R(36,j)<S.villa,asset=villa?SETTLEMENT_BY_ID['sa-villa']:houses[h<mixBrick||type==='town'&&h>=mixBrick+mixWood?0:h<mixBrick+mixWood?1:Math.min(houses.length-1,2)];
    const plotW=Math.max(asset.width+6,lerp(S.plotW,R(33,j))),u=cursor+plotW/2;cursor+=plotW;
    if(cursor>row.end-4||R(34,j)>.9)continue;
    // Verge (grass, poles, gas pipe, benches) between the road and the front fence; the house behind it.
    const fence=vergeOf(li)+(R(56,j)-.5)*.6,setback=fence+lerp(S.setback,R(35,j)),lotD=lerp(S.plotD,R(38,j));
    const placed=place(li,side,u,asset,{kind:villa?'villa':'house',setback,lotW:plotW,lotD,jitter:(.5-R(36,j+7))*.12,style,seed:j,fence});
    if(!placed)continue;
    const {lot}=placed,yard=setback+lot.houseDepth;
    lot.yardDepth=Math.max(yard,lot.houseBack)+14; // the yard fence; outbuildings extend it when they stand further back
    if(!villa&&asset.id!=='farm-house'){
     const left=R(44,j)<.5?-1:1,kitchen=SETTLEMENT_BY_ID['sa-kitchen'],shed=SETTLEMENT_BY_ID['sa-shed'];
     // dv: distance of the outbuilding's near side from the road edge; it stays inside the yard fence.
     const outbuilding=(a,du,dv,turn)=>{const fp=artFootprint(p,family,a,0),w=turn?fp.gd:fp.gw,d=turn?fp.gw:fp.gd,bw=turn?fp.bd:fp.bw,bd=turn?fp.bw:fp.bd;
      const uu=u+du,vv=rowAt(row,uu)+side*(row.width/2+dv+d/2),q=point(uu,vv);
      if(!inside(q)||homes.some(o=>Math.abs(o.u-uu)<(o.bw+bw)/2+.8&&Math.abs(o.v-vv)<(o.bd+bd)/2+.8))return;
      if(uu-bw/2<lot.left+.6||uu+bw/2>lot.right-.6||!crossClear(uu-bw/2,uu+bw/2,vv-d/2,vv+d/2,1.5))return;
      const angle=yawAt(row,uu,side,(.5-R(45,j))*.1)+(turn?Math.PI/2:0),origin=originOf(q,angle,fp),cs=cornersUV(fp,origin,angle);
      if(cs.some(c=>c.u<lot.left+.5||c.u>lot.right-.5||distOf(row,side,c)<lot.setback+lot.houseDepth+.8))return;
      homes.push({...origin,u:uu,v:vv,w,d,bw,bd,mbw:fp.bw,mbd:fp.bd,h:a.height,kind:'outbuilding',assetId:a.id,angle,roof:R(46,j),shed:true,tint:.86+.14*R(47,j),rects:fp.rects});
      lot.yardDepth=Math.max(lot.yardDepth,Math.max(...cs.map(c=>distOf(row,side,c)))+2.2);};
     const kw=artFootprint(p,family,kitchen,0).bw,sd=artFootprint(p,family,shed,0).bd;
     if(style>.15)outbuilding(kitchen,left*(plotW/2-kw/2-1.5),yard+2.5+3*R(48,j),false);
     if(style>.3&&lot.depth>yard+20)outbuilding(shed,-left*(plotW/2-sd/2-1.5),yard+6+6*R(49,j),true);
    }
    // Orchard behind the yard, a tree by the house, vegetable strips beyond (terrain mask).
    if(lot.depth>lot.yardDepth+10&&style>.12){
     const rowsOf=style>.55?3:2,cols=Math.max(1,Math.floor((plotW-4)/6.5));
     for(let a=0;a<rowsOf;a++)for(let b=0;b<cols;b++)if(R(50,j*13+a*5+b)<.82)tree(u+(b-(cols-1)/2)*6.5,rowAt(row,u)+side*(row.width/2+lot.yardDepth+3.5+a*6.5),4.2+3.2*R(51,j*13+a*5+b),j*13+a*5+b);
    }
    if(style>.6)tree(u+(R(52,j)-.5)*plotW*.6,rowAt(row,u)+side*(row.width/2+fence+Math.max(1.8,(setback-fence)*.5)),5.5+4*R(53,j),j+991);
    // A fruit tree, willow or lilac in front of the fence.
    // (clear of the gas main, which runs 0.45 m in front of the nearest fence of the street)
    if(R(57,j)<.24&&vergeOf(li)>3.2){const birch=R(64,j)<.3;tree(u+(R(58,j)-.5)*plotW*.7,rowAt(row,u)+side*(row.width/2+Math.min(vergeOf(li)-1.9,Math.max(1.3,fence*(.6+.25*R(59,j))))),(5+7*R(60,j))*(birch?1.3:1),j+5003,birch?3:0);}
   }
  }
  // Roadside poplars and limes along the main street of larger places: beyond the pavement, clear of fences.
  if(type==='large'||type==='town'){
   const main=rows[mainIndex];
   for(const side of [-1,1])for(let u=main.start+8,n=0;u<main.end-8;u+=11+5*R(60,n),n++){
    if(crossSpans.some(c=>Math.abs(c.u-u)<9&&c.lo<=0&&c.hi>=0)||lots.some(l=>l.rowIndex===mainIndex&&l.side===side&&Math.abs(l.u-u)<2.5))continue;
    const pave=pavements.find(q=>q.row===mainIndex&&q.side===side&&u>q.u0-1&&u<q.u1+1),d=pave?pave.d1+.9:1.8;
    const lot=lots.find(l=>l.rowIndex===mainIndex&&l.side===side&&u>l.left-.5&&u<l.right+.5);
    if(lot&&lot.fence!=null&&d>lot.fence-.9||lot&&lot.fence==null)continue;
    if(R(61,n+side*500)<.72){const poplar=R(63,n+side*500)<.58;tree(u,rowAt(main,u)+side*(main.width/2+d),poplar?17+7*R(62,n+side*500):9+6*R(62,n+side*500),7000+n+side*500,poplar?2:0);}
   }
  }
  // Use the *actual* entrance facade, including blocks turned end-on to
  // the street. The first planting pass above misses the main-street flats
  // and often projects trunks into the road on shallow frontages.
  for(const h of homes){
   if(h.kind!=='apartment'||!h.rects?.length)continue;
   const [cx,cz,w,d]=h.rects[0],c=Math.cos(h.angle),sn=Math.sin(h.angle);
   const key=Math.round(h.u*13+h.v*17);
   function shade(lx,lz,id){
    const {u,v}=toUV(h.x+c*lx+sn*lz,h.z-sn*lx+c*lz);
    const r=R(72,id),sp=r<.46?3:r<.86?0:2;
    tree(u,v,(8.5+4.5*R(73,id))*(sp===2?1.45:1),id+32000,sp);
   }
   // Keep the centre of each stair bay open. Where a service lane
   // fits, put trees on its outer verge, never in the parking strip.
   const {front,bays,drive1:edge}=apartmentFront(h.rects);
   const lot=lots.find(l=>l.u===h.u&&l.v===h.v);
   const path=lot&&pavements.find(q=>q.row===lot.rowIndex&&q.side===lot.side);
   // A bend can leave space at the centre and pinch the drive at
   // one end. Check both ends as well, allowing for the kerb.
   const narrow=[cx-w/2,cx,cx+w/2].some(lx=>{
    const {u,v}=toUV(h.x+c*lx+sn*edge,h.z-sn*lx+c*edge);
    return roadGap(u,v)<(path?path.d1+.2:1.2);
   });
   for(let i=0;i<=bays;i++){
    const id=key+i;
    if(R(70,id)<.21)continue;
    const lx=cx+(i/bays-.5)*w+(i===0?2:i===bays?-2:0)+1.6*(R(71,id)-.5);
    shade(lx,narrow?front-3.35-R(75,id)*.8:edge-1.7-R(74,id),id);
   }
   // A few crowns along two edges of the rear play lawn. Leave the
   // 15 × 13 m sand court, its benches and the path around the end open.
   for(const side of [-1,1]){
    const id=key+10+side;
    if(w>30)shade(cx+side*(11.8+R(76,id)*2),cz+d/2+7+7*R(77,id),id);
    if(R(78,id)>.24)shade(cx+side*(3+5*R(79,id)),cz+d/2+21+R(80,id)*3,id+20);
   }
  }
  // Shade occasional pairs of neighbouring cottages from inside
  // their fence. Keep the centre gate, utility verge and lane open.
  for(const lot of lots){
   if(lot.fence==null||lot.houseWidth<4||lot.width<16)continue;
   const id=Math.round(lot.u*17+lot.v*11);
   if(R(81,id)>.41)continue;
   const u=R(82,id)<.5?lot.left+1.4:lot.right-1.4;
   if(Math.abs(u-lot.u)<5)continue;
   const row=rows[lot.rowIndex],v=rowAt(row,u)+lot.side*(row.width/2+lot.fence+1.55+.7*R(83,id));
   tree(u,v,6+4.5*R(84,id),id+41000,R(85,id)<.4?3:0);
  }
  // Check both leaves of the gate and its side wicket after all lots
  // exist, including older verge trees planted before the adjoining lot.
  const blocksGate=(u,v)=>lots.some(l=>{
   if(l.fence==null||Math.abs(l.u-u)>3.8)return false;
   const row=rows[l.rowIndex],d=(v-rowAt(row,u))*l.side-row.width/2;
   return d>0&&d<Math.max(l.setback,l.fence+1);
  });
  // A building placed after a tree wins: drop trunks that ended up inside or against a footprint.
  for(let i=gardenTrees.length-1;i>=0;i--){const t=gardenTrees[i],tu=toUV(t.x,t.z);if(blocksGate(tu.u,tu.v)||homes.some(h=>Math.abs(h.u-tu.u)<h.w/2+1.2&&Math.abs(h.v-tu.v)<h.d/2+1.2))gardenTrees.splice(i,1);}
  const houseCount=homes.filter(q=>q.kind==='house'||q.kind==='villa').length;
  if(houseCount<(type==='farmstead'?2:8)||type==='town'&&!homes.some(q=>q.kind==='apartment'))continue;
  return {x,z,angle,co,si,half,spread,bend,curve,rowAt,rows,lanes,cross,crossSpans,laneWidth,type,centreU,homes,lots,lotGroups,gardenTrees,point,pavements:pavementPlan,mains};
 }return null;
}
export function villageMask(v,x,z){
 if(!v)return {lane:0,yard:0};
 const dx=x-v.x,dz=z-v.z,u=dx*v.co+dz*v.si,w=-dx*v.si+dz*v.co-v.curve(u);
 if(Math.abs(u)>v.half+10||Math.abs(w)>v.spread)return {lane:0,yard:0};
 let lane=0,yard=0,garden=0,court=0,paved=0;
 for(let ri=0;ri<v.rows.length;ri++){
  const row=v.rows[ri];
  const ends=1-smooth(clamp01(Math.max(row.start+8-u,u-row.end+8)/8));
  const offset=Math.abs(w-v.rowAt(row,u));
  lane=Math.max(lane,ends*(1-smooth(clamp01((offset-row.width/2)/2.5))));
  const street=v.rowAt(row,u),side=w>=street?1:-1,dist=offset-row.width/2,group=v.lotGroups[ri][side===1?1:0];
  let lo=0,hi=group.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(group[mid].u<u)lo=mid+1;else hi=mid;}
  for(let j=Math.max(0,lo-1);j<Math.min(group.length,lo+1);j++){
   const lot=group[j],edge=lot.left!=null?Math.max(lot.left-u,u-lot.right):Math.abs(u-lot.u)-lot.width*.5,front=lot.fence??0;
   const inside=(1-smooth(clamp01((edge+1)/3)))*(1-smooth(clamp01((dist-lot.depth+1)/4)))*smooth(clamp01((dist-front+1)/2));
   yard=Math.max(yard,inside);
   // The verge in front of a homestead's fence is village grass, not the surrounding field.
   if(lot.fence!=null)yard=Math.max(yard,.6*(1-smooth(clamp01((edge+1)/3)))*smooth(clamp01((dist+.5)/1.5))*(1-smooth(clamp01((dist-front)/1))));
   if(isHomestead(lot.kind)&&lot.style>.12){
    // Vegetable strips start behind the yard and orchard and run to the back of the plot.
    const rear=smooth(clamp01((dist-lot.setback-lot.houseDepth-(lot.depth>60?28:2))/3));
    const strips=.72+.28*Math.cos((u-lot.u)*Math.PI*.62);
    garden=Math.max(garden,inside*rear*strips);
   }
   if(isPaved(lot.kind))paved=Math.max(paved,inside);
   // Blocks of flats stand in lawn: their walks, drives and parking are street-life patches with kerbs.
   // Public and farm yards are paved or trodden.
   if(lot.kind==='apartment'){}
   else if(isPaved(lot.kind))court=Math.max(court,inside*(1-smooth(clamp01((dist-lot.houseDepth-lot.setback-12)/6)))*.85);
   else court=Math.max(court,inside*(1-smooth(clamp01((dist-lot.setback-1)/4)))*(.30+.55*lot.style));
  }
  yard=Math.max(yard,ends*.35*(1-smooth(clamp01((offset-row.width/2-3)/5))));
 }
 for(const {u:c,lo:l0,hi:h0} of v.crossSpans){
  const lo=l0-(l0<0?4:0),hi=h0+(h0>0?4:0);
  const span=1-smooth(clamp01(Math.max(lo-w,w-hi)/6));
  lane=Math.max(lane,span*(1-smooth(clamp01((Math.abs(u-c)-2.5)/2))));
 }
 return {lane,yard,garden:garden*(1-lane)*(1-paved),court:court*(1-lane)};
}

// Render-only fictional road ribbons. Shared edge coordinates are independent of
// loading order and map bounds. No vehicle navigation, collision or real map data.
const roadCache=new WeakMap();
const authored=(p,x,z)=>!!(p.tiles?.[`${x},${z}`]?.albedo||p.tiles?.[`${x},${z}`]?.vegetation);
export function scenicRoadEdge(p,axis,tx,tz){
 if(p.generator!=='fictional-rolling-v1'||p.tileSize<1000)return null;
 // axis x: boundary between west/east tiles; axis z: north/south.
 const ax=axis==='x',s=p.tileSize;
 if(authored(p,tx,tz)||authored(p,tx-(ax?1:0),tz-(ax?0:1)))return null;
 if(!ax&&hash(tx,tz,p.seed+820)>.54)return null;
 const t=.23+.54*hash(tx,tz,p.seed+(ax?821:822)),offset=t*s;
 return {x:tx*s+(ax?0:offset),z:tz*s+(ax?offset:0),width:ax?8:6.5,type:ax?0:hash(tx,tz,p.seed+829)<.48?1/3:2/3};
}
function scenicRoadTile(p,tx,tz){
 let cache=roadCache.get(p);if(!cache){cache=new Map();roadCache.set(p,cache);}
 const key=tx+','+tz;
 if(cache.has(key)){const cached=cache.get(key);cache.delete(key);cache.set(key,cached);return cached;}
 const s=p.tileSize,cell=128,bins=new Map(),ox=tx*s,oz=tz*s;
 const result={bins,ox,oz,cell,paths:[]};
 cache.set(key,result);if(cache.size>128)cache.delete(cache.keys().next().value);
 if(p.generator!=='fictional-rolling-v1'||authored(p,tx,tz)||s<1000)return result;
 const v=villageForTile(p,tx,tz),row=v?.rows.find(r=>r.offset===0);
 const hub={x:ox+s*(.43+.14*hash(tx,tz,p.seed+827)),z:oz+s*(.43+.14*hash(tx,tz,p.seed+828))};
 function add(a,b,width,type){
  const dx=b.x-a.x,dz=b.z-a.z,den=dx*dx+dz*dz;if(den<.001)return;
  const seg={a,dx,dz,den,width,type},pad=width*.5+7;
  for(let j=Math.floor((Math.min(a.z,b.z)-pad-oz)/cell);j<=Math.floor((Math.max(a.z,b.z)+pad-oz)/cell);j++)
   for(let i=Math.floor((Math.min(a.x,b.x)-pad-ox)/cell);i<=Math.floor((Math.max(a.x,b.x)+pad-ox)/cell);i++){
    const k=i+','+j,list=bins.get(k)||[];list.push(seg);bins.set(k,list);
   }
 }
 const edges=[
  [scenicRoadEdge(p,'x',tx,tz),1,0,-1],
  [scenicRoadEdge(p,'x',tx+1,tz),-1,0,1],
  [scenicRoadEdge(p,'z',tx,tz),0,1,0],
  [scenicRoadEdge(p,'z',tx,tz+1),0,-1,0]
 ];
 for(const [edge,nx,nz,side] of edges){
  if(!edge)continue;
  const inner={x:edge.x+nx*48,z:edge.z+nz*48};
  add(edge,inner,edge.width,edge.type);
  let end=hub,ex=0,ez=0;
  if(v&&row){
   const sign=side||((edge.x-v.x)*v.co+(edge.z-v.z)*v.si>=0?1:-1),u=sign>0?row.end:row.start;
   // Slight overlap with the existing village street at its end.
   end=v.point(u-sign*5,v.rowAt(row,u-sign*5));
   const ahead=v.point(u+sign*8,v.rowAt(row,u+sign*8)),len=Math.hypot(ahead.x-end.x,ahead.z-end.z)||1;
   ex=(ahead.x-end.x)/len;ez=(ahead.z-end.z)/len;
  }
  const len=Math.hypot(inner.x-end.x,inner.z-end.z),reach=Math.min(260,len*.32);
  if(!v){ex=(inner.x-end.x)/(len||1);ez=(inner.z-end.z)/(len||1);}
  const a={x:inner.x+nx*reach,z:inner.z+nz*reach},b={x:end.x+ex*reach,z:end.z+ez*reach};
  const n=Math.max(12,Math.ceil(len/20));let last=inner;const points=[edge,inner];
  for(let i=1;i<=n;i++){
   const t=i/n,q=1-t;
   const pt={x:q*q*q*inner.x+3*q*q*t*a.x+3*q*t*t*b.x+t*t*t*end.x,z:q*q*q*inner.z+3*q*q*t*a.z+3*q*t*t*b.z+t*t*t*end.z};
   add(last,pt,edge.width,edge.type);last=pt;points.push(pt);
  }
  result.paths.push({points,width:edge.width,type:edge.type,variation:hash(Math.round(edge.x),Math.round(edge.z),p.seed+830),phase:hash(Math.round(edge.x),Math.round(edge.z),p.seed+831)*7.5,flip:nx<0||nz<0});
 }
 return result;
}
export function scenicRoadPaths(p,tx,tz){return scenicRoadTile(p,tx,tz).paths;}
export function scenicRoadMask(p,x,z,h){
 if(p.generator!=='fictional-rolling-v1'||h<1||p.tileSize<1000)return {road:0,verge:0,type:0};
 const s=p.tileSize,tx=Math.floor(x/s),tz=Math.floor(z/s),r=scenicRoadTile(p,tx,tz);
 const segments=r.bins.get(Math.floor((x-r.ox)/r.cell)+','+Math.floor((z-r.oz)/r.cell));
 let road=0,verge=0,type=0;
 if(!segments)return {road,verge,type};
 for(const seg of segments){
  const t=clamp01(((x-seg.a.x)*seg.dx+(z-seg.a.z)*seg.dz)/seg.den);
  const d=Math.hypot(x-seg.a.x-t*seg.dx,z-seg.a.z-t*seg.dz),half=seg.width*.5;
  const core=1-smooth(clamp01((d-half)/3.5));
  if(core>road||(core===road&&core>0&&seg.type<type)){road=core;type=seg.type;}
  verge=Math.max(verge,1-smooth(clamp01((d-half-2)/5)));
 }
 const dry=smooth(clamp01((h-1)/5));return {road:road*dry,verge:verge*dry,type};
}

// Decorative materials only. No collision or navigation data.
export function villageRoadType(p,village){return hash(Math.floor(village.x/p.tileSize),Math.floor(village.z/p.tileSize),p.seed+236)>.7?1/3:0;}
export function surfaceAt(p,x,z,field,h,forest,village){
 const s=p.seed, {fx,fz,gap}=field;
 const kind=Math.min(5,Math.floor(hash(fx,fz,s+231)*6));
 const lane=villageMask(village,x,z);
 const selection=smooth(clamp01((noise(x/550,z/550,s+232)-.58)/.14));
 const dry=smooth(clamp01((h-5)/8))*(1-smooth(clamp01((forest-.18)/.45)));
 const track=selection*dry*(1-smooth(clamp01((gap-.008)/.021)));
 const verge=Math.max(selection*dry*(1-smooth(clamp01((gap-.024)/.035))),lane.yard*.23);
 const scenic=scenicRoadMask(p,x,z,h),road=Math.max(track,lane.lane,scenic.road);
 const roadType=lane.lane>0&&lane.lane>=Math.max(track,scenic.road)?villageRoadType(p,village):scenic.road>0&&scenic.road>=track?scenic.type:(hash(fx,fz,s+237)>.48?1:2/3);
 return {kind,road,roadType,verge:Math.max(road,verge,scenic.verge),yard:lane.yard,garden:lane.garden||0,court:lane.court||0};
}

// Terrain mesh vertices are sampled over and over (footings, fences, skirts, trees): cache them.
const gridCache=new WeakMap();
function gridHeight(world,n,i,j,step){
 let c=gridCache.get(world);if(!c){c=new Map();gridCache.set(world,c);}
 const key=(n*8192+i+4096)*8192+j+4096;let h=c.get(key);
 if(h===undefined){h=elevation(world,i*step,j*step);if(c.size>300000)c.clear();c.set(key,h);}
 return h;
}
export function nearGroundHeight(world,x,z,lod=0){
 const n=(['gentle','uplands','countryside'].includes(world.relief)?[96,48,24]:[64,32,16])[lod],step=world.tileSize/n;
 const i=Math.floor(x/step),j=Math.floor(z/step),u=x/step-i,v=z/step-j;
 const a=gridHeight(world,n,i,j,step),b=gridHeight(world,n,i,j+1,step),c=gridHeight(world,n,i+1,j,step);
 if(u+v<=1)return a+(c-a)*u+(b-a)*v;
 const d=gridHeight(world,n,i+1,j+1,step);return d+(b-d)*(1-u)+(c-d)*(1-v);
}

// Render-only footing: sample the actual rotated footprint on the active
// triangle mesh, not the analytic terrain or just the center.
export function footingHeights(world,x,z,width,depth,yaw,lod=0){
 const c=Math.cos(yaw),s=Math.sin(yaw),samples=[];
 for(const u of [-.5,0,.5])for(const v of [-.5,0,.5]){
  samples.push(nearGroundHeight(world,x+c*u*width+s*v*depth,z-s*u*width+c*v*depth,lod));
 }
 return {low:Math.min(...samples),high:Math.max(...samples),center:samples[4]};
}
