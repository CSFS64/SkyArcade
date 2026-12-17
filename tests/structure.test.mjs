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
