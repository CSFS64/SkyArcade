import test from 'node:test';
import assert from 'node:assert/strict';
import {makeFlightTeams,teamAnchor,TEAM_LIMIT} from '../flight-teams.mjs';
const a={x:100,y:350,z:200},clone=x=>JSON.parse(JSON.stringify(x));
function harness(){
 let records=[],seq=0,anchorCalls=0;
 const options={load:()=>clone(records),save:r=>{records=clone(r);},makeCode:()=>String(++seq).padStart(8,'0'),chooseAnchor:()=>{anchorCalls++;return {...a,x:a.x+100*(anchorCalls-1)};}};
 return {open:()=>makeFlightTeams(options),get calls(){return anchorCalls;}};
}
test('team members return to stable distinct slots and a shared anchor',()=>{
 const h=harness(),r=h.open(),t=r.create('a');r.join('b',t.code);r.join('c',t.code);
 assert.deepEqual(r.spawn('a'),a);assert.deepEqual(r.spawn('b'),{...a,z:235});assert.deepEqual(r.get('b').anchor,a);
 for(let i=0;i<10;i++)assert.deepEqual(r.spawn('b'),{...a,z:235});
 assert.equal(h.calls,1);assert.equal(r.spawn('solo'),null);
 const reopened=h.open();assert.deepEqual(reopened.spawn('b'),r.spawn('b'));assert.equal(reopened.get('a').count,3);
});
test('team capacity, membership exclusivity, slot reuse, deletion',()=>{
 const h=harness(),r=h.open(),t=r.create('a');
 for(const id of ['b','c','d'])r.join(id,t.code);
 assert.equal(r.get('a').count,TEAM_LIMIT);
 assert.throws(()=>r.join('e',t.code),/队伍已满/);
 assert.throws(()=>r.create('a'),/退出/);
 assert.equal(r.join('b',t.code).slot,2);
 r.leave('b');assert.equal(r.join('e',t.code).slot,2);
 assert.equal(r.get('b'),null);for(const id of ['a','c','d','e'])r.leave(id);
 assert.throws(()=>r.join('z',t.code),/不存在/);
});
test('different teams do not share membership or the chosen anchor',()=>{
 const r=harness().open(),a=r.create('a'),b=r.create('b');assert.notEqual(a.code,b.code);assert.notDeepEqual(a.anchor,b.anchor);
 assert.throws(()=>r.join('a',b.code),/退出/);
});
test('team anchor checks every slot and common terrain clearance',()=>{
 const s=teamAnchor({x:0,y:200,z:0},()=>true,(x,z)=>z===35?410:100);
 assert.deepEqual(s,{x:0,y:510,z:0});
 assert.equal(teamAnchor({x:0,y:200,z:0},(x,z)=>z<20,()=>100),null);
});
test('failed persistence does not change membership',()=>{
 const r=makeFlightTeams({chooseAnchor:()=>a,makeCode:()=> 'AABBCCDD',save:()=>{throw Error('disk');}});
 assert.throws(()=>r.create('a'),/disk/);assert.equal(r.get('a'),null);
});
