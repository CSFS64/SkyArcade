import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {makeAccounts} from '../accounts.mjs';
import {makeMissions,reached,DEFAULT_RULES,BANDS} from '../world-missions.mjs';
import {settlementCatalog} from '../public/settlement-names.mjs';
import {villageForTile} from '../public/countryside-layout.mjs';
import {contains,elevation} from '../public/world-pack.mjs';
const world={...JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url))),revision:'mission-test'};
test('all settlements have stable bilingual names',()=>{
 const pool=[],sites=settlementCatalog(world,pool);assert.ok(sites.length>0&&pool.length>sites.length);
 assert.equal(new Set(sites.map(s=>s.uk)).size,sites.length);
 assert.deepEqual(sites,settlementCatalog(world));
 for(const p of pool){const [tile,i]=p.buildingId.split(':'),[x,z]=tile.split(',').map(Number),h=villageForTile(world,x,z).homes[Number(i)];assert.ok(!h.shed&&['house','villa','apartment'].includes(h.kind));assert.equal(p.x,h.x);assert.equal(p.z,h.z);}
});
test('arrival uses server position and a bounded above-ground altitude',()=>{
 const t={x:100,z:200,ground:50,height:12};assert.ok(reached({x:100,y:80,z:200},t));assert.equal(reached({x:161,y:80,z:200},t),false);assert.equal(reached({x:100,y:55,z:200},t),false);assert.equal(reached({x:100,y:301,z:200},t),false);
});
test('a shared board is frozen by each ground station and survives motion, claims, and a reopen',async()=>{
 const db=new DatabaseSync(':memory:');try{
 const a=makeAccounts(db);
 a.attach('a',await a.prepare('Alpha','password-one','test'));a.attach('b',await a.prepare('Bravo','password-two','test'));
 const catalog=[];settlementCatalog(world,catalog);
 const landmark=catalog.find(p=>contains(world,p.x-5500,p.z)&&contains(world,p.x-200,p.z-200)&&contains(world,p.x+200,p.z+200));
 assert.ok(landmark);
 const scope='team:shared-board',av={id:'a',scope,flightId:'fa'},bv={id:'b',scope,flightId:'fb'};
 const ma={id:'a',flightId:'fa',station:{x:landmark.x-2500,z:landmark.z}},mb={id:'b',flightId:'fb',station:{x:landmark.x-5500,z:landmark.z}};
 const pointsByBand=[11,29,47,88];
 let now=1000,groups=[];
 const opts={db,world,elevation:(x,z)=>elevation(world,x,z),accounts:a,readBoards:()=>groups,now:()=>now,random:()=>0,rules:{nearbyCount:1,pointsByBand}};
 let m=makeMissions(opts);m.tick();
 assert.equal(db.prepare('SELECT count(*) AS n FROM scenic_board_tasks').get().n,0);
 groups=[{scope,members:[ma,mb],online:true,active:true}];now+=DEFAULT_RULES.refreshSeconds*1000;m.tick();
 const [t]=m.snapshot(av).targets,[their]=m.snapshot(bv).targets;
 assert.ok(t&&catalog.some(p=>p.x===t.x&&p.z===t.z));
 assert.equal(t.id,their.id);assert.equal(t.slot,their.slot);
 assert.equal(m.refreshFor(av).id,m.refreshFor(bv).id);
 assert.equal(m.refreshFor({...av,flightId:'fa-next'}),null);
 assert.equal(m.refreshFor({...av,id:'late-joiner'}),null);
 assert.equal(m.refreshFor({...av,flightId:null}),null);
 assert.equal(m.refreshFor(av,now+26_000),null);
 assert.deepEqual(m.snapshot({id:'guest',scope:'pilot:guest'}).targets,[]);
 for(const [v,member] of [[t,ma],[their,mb]]){
  const route=Math.hypot(v.x-member.station.x,v.z-member.station.z);
  const band=BANDS.findIndex(([lo,hi])=>route>=lo&&route<=hi);
  assert.ok(band>=0);assert.equal(v.points,pointsByBand[band]);assert.equal(v.distance,Math.round(route/100)*100);
 }
 const stationChanged={...mb,station:{x:mb.station.x+16_000,z:mb.station.z}};
 groups[0].members=[ma,stationChanged];
 now+=25*60_000;m.tick();
 assert.equal(m.snapshot(bv).targets.find(p=>p.id===t.id).points,their.points);
 const pos={x:t.x,z:t.z,y:elevation(world,t.x,t.z)+100};
 assert.deepEqual(m.observe(scope,'unassigned',pos),[]);
 assert.deepEqual(m.observe(scope,'a',pos),[t.id]);assert.deepEqual(m.observe(scope,'a',pos),[]);
 assert.equal(m.leaderboard('a').own.points,t.points);
 groups[0].members=[ma];now+=DEFAULT_RULES.refreshSeconds*1000;m.tick();
 assert.ok(m.snapshot(av).targets.some(p=>p.id===t.id&&p.done&&!p.closed));
 groups[0].members=[ma,stationChanged];
 m=makeMissions(opts);m.tick();
 assert.ok(m.snapshot(av).targets.find(p=>p.id===t.id).done);
 assert.equal(m.snapshot(bv).targets.find(p=>p.id===t.id).done,false);
 assert.deepEqual(m.observe(scope,'b',pos),[t.id]);
 assert.equal(m.leaderboard('b').own.points,their.points);
 m.leave(scope,'a',true);
 assert.deepEqual(m.snapshot(av).targets,[]);
 assert.equal(m.leaderboard('a').own.points,t.points);
 }finally{db.close();}
});
test('mission map uses pin tip and coordinate list, without task radius or house outlines',()=>{
 const s=readFileSync(new URL('../public/ground-station-client.mjs',import.meta.url),'utf8'),draw=s.slice(s.indexOf('function drawMissions'),s.indexOf('function updateMissionList'));
 assert.match(draw,/ctx.moveTo\(0,0\)/);assert.doesNotMatch(draw,/round\.radius|strokeRect/);assert.match(s,/center=\{x:t\.x,z:t\.z\}/);
});
