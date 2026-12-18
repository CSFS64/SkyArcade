import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStructure,applyBlast,collapse,newState,packState,unpackState,unsupported,overpressure,TYPE,buildingMaterial} from '../public/structure.mjs';
import {makeCrashEvents} from '../crash-events.mjs';
import {blastCharge} from '../public/crash-sim.mjs';

const panel=()=>buildStructure({asset:'sa-panel9',rects:[[0,0,41.6,13]],eave:25.9,top:28});
const house=()=>buildStructure({asset:'sa-house1',rects:[[0,0,9,8]],eave:3.4,top:6.4});
const blast=(S,st,x,y,z,W=200)=>{const r=applyBlast(S,st,{x,y,z,W});return {...r,stages:collapse(S,st)};};

test('an intact building stands',()=>{
 for(const S of [panel(),house()])assert.deepEqual(unsupported(S,newState(S).alive),[]);
});

test('materials follow the building type',()=>{
 assert.equal(buildingMaterial('sa-panel9'),'panel');assert.equal(buildingMaterial('sa-school'),'brick');assert.equal(buildingMaterial('sa-barn'),'wood');
 assert.equal(panel().flat,true);
});

test('overpressure falls with scaled distance',()=>{
 let last=Infinity;for(const Z of [.5,1,2,5,10,20,40]){const P=overpressure(Z);assert.ok(P<last);last=P;}
 assert.ok(overpressure(40)<3&&overpressure(1)>500);
});

test('glass breaks well beyond structural damage',()=>{
 const S=panel(),st=newState(S),r=blast(S,st,0,1,-6.5-25);
 assert.equal(r.failed.filter(([id])=>S.els[id].type!==TYPE.annex).length,0);
 assert.ok(r.glass.length>20);
});

test('a close blast breaks the near facade and not the far side',()=>{
 const S=panel(),st=newState(S),r=blast(S,st,0,1,-6.5-5);
 assert.ok(r.failed.length>10);
 for(const [id] of r.failed){const e=S.els[id];if(e.type===TYPE.wall)assert.notEqual(e.s,2,'back wall survived');}
});

test('what is left standing is supported, and the same blast gives the same result',()=>{
 const run=()=>{const S=panel(),st=newState(S);blast(S,st,-6,9.5,-2,400);return {S,st,packed:packState(S,st)};};
 const a=run(),b=run();
 assert.equal(a.packed,b.packed);
 assert.deepEqual(unsupported(a.S,a.st.alive),[]);
});

test('repeated blasts keep adding damage',()=>{
 const S=panel(),st=newState(S);
 const count=()=>st.alive.reduce((n,a)=>n+(a?0:1),0);
 blast(S,st,0,1,-6.5-8);const one=count();
 blast(S,st,0,1,-6.5-8);const two=count();
 blast(S,st,0,1,-6.5-8,800);const three=count();
 assert.ok(one>0&&two>=one&&three>two,`${one} ${two} ${three}`);
});

test('blasts in different places damage different parts',()=>{
 const S=panel(),a=newState(S),b=newState(S);
 blast(S,a,-15,1,-10);blast(S,b,15,1,-10);
 const lost=st=>new Set(S.els.filter(e=>!st.alive[e.id]).map(e=>e.id));
 const A=lost(a),B=lost(b);let shared=0;for(const id of A)if(B.has(id))shared++;
 assert.ok(A.size>0&&B.size>0&&shared<Math.min(A.size,B.size)/2);
});

test('losing the ground floor brings down what stood on it',()=>{
 const S=house(),st=newState(S);
 for(const e of S.els)if(e.k===0&&(e.type===TYPE.wall||e.type===TYPE.iwall))st.alive[e.id]=0;
 const stages=collapse(S,st);
 assert.ok(stages.length>0);
 for(const e of S.els)if(e.type===TYPE.roof)assert.equal(st.alive[e.id],0);
});

test('state packs and unpacks',()=>{
 const S=panel(),st=newState(S);blast(S,st,0,1,-10);
 const back=unpackState(S,packState(S,st));
 assert.deepEqual([...back.alive],[...st.alive]);assert.deepEqual([...back.glass],[...st.glass]);
});

test('crash records carry the building damage and newer clients get snapshots',async()=>{
 const calls=[];
 const ce=makeCrashEvents({environment:async()=>({boxes:[],trees:[],ground:'paved'}),blast:async(p,W)=>{calls.push(W);return [{bid:'1,2,0',asset:'sk-sa-panel9',glass:[1],failed:[],stages:[],state:'AA'}];},now:()=>1000});
 const ev=await ce.record({x:0,y:100,z:0,vx:30,vy:-40,vz:0,kind:'building'});
 assert.equal(calls.length,1);assert.ok(Math.abs(calls[0]-blastCharge(ev))<1e-6);
 assert.equal(ev.damage[0].bid,'1,2,0');
 const all=ce.damageSince(-1);assert.equal(all.damage.length,1);
 assert.equal(ce.damageSince(all.damageSeq).damage.length,0);
});

import {structureBoxes} from '../public/structure.mjs';
import {fracture,makeSoup,pushVertex} from '../public/fracture.mjs';
import {createExplosion} from '../public/crash-sim.mjs';

test('what stands is described by few boxes that cover exactly the intact elements',()=>{
 const S=panel(),st=newState(S);
 const intact=structureBoxes(S,st.alive);assert.ok(intact.length<40,'intact block: '+intact.length);
 blast(S,st,-6,9.5,-2,400);
 const boxes=structureBoxes(S,st.alive);
 const inside=(b,p)=>Math.abs(p[0]-b[0])<=b[3]+1e-6&&p[1]>=b[1]-1e-6&&p[1]<=b[1]+b[4]+1e-6&&Math.abs(p[2]-b[2])<=b[5]+1e-6;
 for(const e of S.els){const covered=boxes.some(b=>inside(b,e.c));assert.equal(covered,!!st.alive[e.id],e.key||'annex');}
});

test('a fractured element keeps all of its surface and its volume in its pieces',()=>{
 const layout=[{name:'position',size:3},{name:'normal',size:3}],soup=makeSoup(layout,6);
 for(let i=0;i<16;i++)for(let j=0;j<14;j++){const x=-1.6+i*.2,y=j*.2,P=(a,b)=>Float32Array.of(a,b,-.151,0,0,-1);
  for(const v of [P(x,y),P(x,y+.2),P(x+.2,y+.2),P(x,y),P(x+.2,y+.2),P(x+.2,y)])pushVertex(soup,v);}
 const area=s=>{let a=0;const d=s.data,st=s.stride;for(let t=0;t<s.count;t+=3){const A=t*st,B=A+st,C=B+st,u=[d[B]-d[A],d[B+1]-d[A+1],d[B+2]-d[A+2]],v=[d[C]-d[A],d[C+1]-d[A+1],d[C+2]-d[A+2]];
  a+=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;}return a;};
 const box={c:[0,1.4,0],h:[1.58,1.38,.13]};
 for(const seed of [1,2,3]){
  const pieces=fracture(box,new Map([['facade',soup]]),{count:6,seed,thin:2,coreKey:'core'});
  assert.ok(pieces.length>=4);
  let a=0,vol=0;for(const p of pieces){a+=area(p.parts.get('facade')||{count:0,data:[],stride:6});
   const s=p.parts.get('core'),d=s.data;for(let t=0;t<s.count;t+=3){const q=t*6,A=[d[q],d[q+1],d[q+2]],B=[d[q+6],d[q+7],d[q+8]],C=[d[q+12],d[q+13],d[q+14]];
    vol+=(A[0]*(B[1]*C[2]-B[2]*C[1])-A[1]*(B[0]*C[2]-B[2]*C[0])+A[2]*(B[0]*C[1]-B[1]*C[0]))/6;}}
  assert.ok(Math.abs(a-area(soup))<1e-3,'surface '+a);
  assert.ok(Math.abs(vol-8*1.58*1.38*.13)<1e-3,'volume '+vol);
 }
});

test('a blast that broke into a building is not held back by the wall it broke',()=>{
 const wall=[0,0,0,20,25,6.5,0];// a block whose front face is at z=-6.5
 const ev={id:'x',seed:3,x:0,y:9,z:-6.6,vx:0,vy:-20,vz:40,kind:'building'};
 const intact=createExplosion({...ev,env:{boxes:[wall],trees:[],ground:'paved'}},{groundAt:()=>0});
 assert.equal(intact.hit.surface,'wall');assert.ok(intact.wall,'facade constraint while the wall stands');
 // after the blast: the front wall gone round the point (only the rest of the block)
 const after=[[0,0,2,20,25,4.5,0],[-14,0,-5.5,6,25,1,0],[14,0,-5.5,6,25,1,0]];
 const broke=createExplosion({...ev,env:{boxes:after,trees:[],ground:'paved',impact:[wall]},damage:[{failed:[[1,3]]}]},{groundAt:()=>0});
 assert.equal(broke.hit.surface,'wall');assert.equal(broke.wall,null);
});

test('crash records carry the environment after the damage',async()=>{
 let calls=0;
 const ce=makeCrashEvents({environment:async()=>({boxes:calls++?[[0,0,5,10,20,3,0]]:[[0,0,0,10,20,8,0]],trees:[],ground:'paved'}),
  blast:async()=>[{bid:'1,2,0',asset:'sk-sa-panel9',glass:[],failed:[[3,2]],stages:[],state:'AA'}],now:()=>1});
 const ev=await ce.record({x:0,y:5,z:-9,vx:0,vy:-30,vz:30,kind:'building'});
 assert.deepEqual(ev.env.boxes,[[0,0,5,10,20,3,0]]);
 assert.deepEqual(ev.env.impact,[[0,0,0,10,20,8,0]]);
});

import {prepareEnvironment,pushOut,nearestWall} from '../public/crash-sim.mjs';
test('the box grid of a broken building gives the same answers as testing every box',()=>{
 let seed=7;const R=()=>(seed=(seed*16807)%2147483647)/2147483647;
 const boxes=[];for(let i=0;i<80;i++)boxes.push([R()*80-40,R()*10,R()*80-40,.2+R()*6,1+R()*20,.2+R()*6,R()*6.28]);
 const a=prepareEnvironment({boxes}),b=prepareEnvironment({boxes:boxes.slice(0,80)});b.grid=null;
 assert.ok(a.grid);
 for(let i=0;i<500;i++){const p={x:R()*90-45,y:R()*25,z:R()*90-45},q={...p},r=R()*4;
  assert.deepEqual(pushOut(a,p,r),pushOut(b,q,r));assert.deepEqual([p.x,p.y,p.z],[q.x,q.y,q.z]);
  assert.deepEqual(nearestWall(a,p,12),nearestWall(b,p,12));}
});

import {replaceBuilding} from '../public/crash-sim.mjs';
test('a running explosion takes the new shape of a building that breaks after it began',()=>{
 const wall=[0,0,0,20,25,6.5,0,'1,2,3'],other=[60,0,0,5,6,5,0,'1,2,4'];
 const st=createExplosion({id:'y',seed:4,x:0,y:9,z:-6.6,vx:0,vy:-20,vz:40,kind:'building',env:{boxes:[wall,other],trees:[],ground:'paved'}},{groundAt:()=>0});
 assert.ok(st.wall,'held by the facade while it stands');
 // the front of the block breaks away: only its back half and the side walls stand
 const changed=replaceBuilding(st,'1,2,3',[[0,0,3,20,25,3.5,0],[-19.5,0,-4,.5,25,2.5,0]]);
 assert.ok(changed);
 assert.equal(st.wall,null,'no longer held by a wall that is gone');
 assert.equal(st.env.boxes.filter(b=>b.bid==='1,2,3').length,2);
 assert.equal(st.env.boxes.filter(b=>b.bid==='1,2,4').length,1,'other buildings untouched');
 // where the front wall was, a particle is no longer pushed out
 const p={x:0,y:9,z:-6};assert.equal(pushOut(st.env,p,.3),null);
 assert.equal(replaceBuilding(st,'9,9,9',[]),false,'far buildings do not matter');
});

test('every building is restored on the hour, and players are told to put them back',async()=>{
 let t=0,restored=0;
 const ce=makeCrashEvents({environment:async()=>({boxes:[],trees:[],ground:'paved'}),restore:()=>restored++,restoreMs:3600e3,now:()=>t,
  blast:async()=>[{bid:'1,2,0',asset:'sk-sa-panel9',glass:[1],failed:[[3,2]],stages:[],state:'AA'}]});
 const ev=await ce.record({x:0,y:5,z:0,vx:0,vy:-30,vz:0,kind:'building'});
 const before=ce.damageSince(-1);assert.equal(before.damage.length,1);assert.equal(before.damageEpoch,0);
 t=3599e3;assert.equal(ce.damageSince(before.damageSeq).damageEpoch,0,'not yet');
 t=3600e3;const after=ce.damageSince(before.damageSeq);
 assert.equal(after.damageEpoch,1);assert.equal(after.damage.length,0);assert.equal(ce.damageSince(-1).damage.length,0);
 assert.equal(restored,1);assert.deepEqual(ev.damage,[],'records on file no longer carry the damage');
 // an hour with nothing broken: nothing to restore, nothing to tell
 t=7300e3;assert.equal(ce.damageSince(-1).damageEpoch,1);assert.equal(restored,1);
});
