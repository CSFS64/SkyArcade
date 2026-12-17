import test from 'node:test';
import assert from 'node:assert/strict';
import {makeFlightTeams,teamAnchor,TEAM_LIMIT} from '../flight-teams.mjs';
const a={x:100,y:350,z:200},clone=x=>JSON.parse(JSON.stringify(x));
function harness(){
 let records=[],seq=0;
 const options={load:()=>clone(records),save:r=>{records=clone(r);},makeCode:()=>String(++seq).padStart(8,'0'),
  selectPoint:p=>Number.isFinite(p.x)&&Number.isFinite(p.z)?{...p,y:a.y}:null};
 return {open:()=>makeFlightTeams(options)};
}
test('custom is the default; following preserves distinct formation slots and an explicit preference',()=>{
 const h=harness(),r=h.open(),t=r.create('a');r.join('b',t.code);r.join('c',t.code);
 assert.equal(r.get('b').mode,'manual');assert.throws(()=>r.flight('b'),/地图上/);
 r.select('b','follow');assert.throws(()=>r.flight('b'),/房主选择/);
 r.select('a','manual',a.x,a.z);
 assert.deepEqual(r.flight('a').start,a);assert.deepEqual(r.flight('b').start,{...a,z:235});
 r.launched('a',r.flight('a'));r.launched('b',r.flight('b'));
 assert.equal(r.get('a').spawn,null);assert.equal(r.get('b').mode,'follow');
 assert.deepEqual(r.flight('b').start,{...a,z:235});
 const reopened=h.open();
 assert.equal(reopened.get('b').mode,'follow');assert.equal(reopened.get('b').spawn,null);
 assert.equal(reopened.get('a').count,3);
});
test('team capacity, membership exclusivity, slot reuse, and host disband',()=>{
 const h=harness(),r=h.open(),t=r.create('a');
 for(const id of ['b','c','d'])r.join(id,t.code);
 assert.equal(r.get('a').count,TEAM_LIMIT);
 assert.throws(()=>r.join('e',t.code),/队伍已满/);
 assert.throws(()=>r.create('a'),/退出/);
 assert.equal(r.join('b',t.code).slot,2);
 r.leave('b');assert.equal(r.join('e',t.code).slot,2);
 assert.equal(r.get('b'),null);r.leave('a');
 for(const id of ['a','c','d','e'])assert.equal(r.get(id),null);
 assert.throws(()=>r.join('z',t.code),/不存在/);
});
test('different teams keep launch points and watchable membership distinct',()=>{
 const r=harness().open(),first=r.create('a'),second=r.create('b');
 r.select('a','manual',10,20);r.select('b','manual',30,40);
 assert.notEqual(first.code,second.code);assert.notDeepEqual(r.get('a').spawn,r.get('b').spawn);
 assert.throws(()=>r.join('a',second.code),/退出/);
 assert.throws(()=>r.select('a','follow'),/无效/);
 r.join('c',first.code);assert.deepEqual(r.peers('a'),['c']);assert.deepEqual(r.peers('b'),[]);
});
test('team anchor checks every slot and common terrain clearance',()=>{
 const s=teamAnchor({x:0,y:200,z:0},()=>true,(x,z)=>z===35?410:100);
 assert.deepEqual(s,{x:0,y:510,z:0});
 assert.equal(teamAnchor({x:0,y:200,z:0},(x,z)=>z<20,()=>100),null);
});
test('failed persistence does not change membership',()=>{
 const r=makeFlightTeams({makeCode:()=> 'AABBCCDD',save:()=>{throw Error('disk');}});
 assert.throws(()=>r.create('a'),/disk/);assert.equal(r.get('a'),null);
});
test('mission identity survives a host handoff and preserves independent planned stations',()=>{
 const h=harness(),r=h.open(),t=r.create('a');r.join('b',t.code);r.join('c',t.code);
 r.select('a','manual',100,200);r.select('b','manual',4100,300);r.select('c','manual',6500,700);
 const before=r.missionIdentity('a').scope;
 assert.deepEqual(r.missionRooms()[0].members.map(m=>m.planned.x),[100,4100,6500]);
 r.disconnect(['a']);
 assert.equal(r.missionIdentity('b').scope,before);assert.equal(r.missionIdentity('c').scope,before);
 assert.deepEqual(r.missionRooms()[0].members.map(m=>m.planned.x),[4100,6500]);
 const reopened=h.open();assert.equal(reopened.missionIdentity('b').scope,before);
});
