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
test('building waypoints use existing flight bands and preserve first-arrival scoring',async()=>{
 const db=new DatabaseSync(':memory:');try{
 const a=makeAccounts(db);a.attach('a',await a.prepare('Alpha','password-one','test'));a.attach('b',await a.prepare('Bravo','password-two','test'));
 assert.equal((await a.login('alpha','password-one','test')).id,'a');await assert.rejects(a.login('Alpha','wrong-password','test'));assert.throws(()=>a.attach('c',{key:'alpha'}));
 let now=1000,pilots=[];
 const catalog=[];settlementCatalog(world,catalog);
 const landmark=catalog.find(p=>contains(world,p.x-2500,p.z)&&contains(world,p.x-200,p.z-200)&&contains(world,p.x+200,p.z+200));
 assert.ok(landmark);
 const origin={x:landmark.x-2500,z:landmark.z},pilot={id:'a',...origin,origin,flightId:'flight-a'};
 const opts={db,world,elevation:(x,z)=>elevation(world,x,z),accounts:a,readPilots:()=>pilots,now:()=>now,random:()=>0};
 let m=makeMissions(opts);m.tick();
 assert.equal(db.prepare('SELECT count(*) AS n FROM scenic_checkins').get().n,0);
 db.prepare('INSERT INTO scenic_checkins(id,revision,x,z,ground,created,expires,points) VALUES(?,?,?,?,?,?,?,?)')
  .run('old-free-point',world.revision,origin.x,origin.z,100,now,now+240000,100);
 m=makeMissions(opts);m.tick();
 assert.equal(db.prepare("SELECT retired FROM scenic_checkins WHERE id='old-free-point'").get().retired,now);
 pilots=[pilot];now+=DEFAULT_RULES.refreshSeconds*1000;m.tick();
 const first=m.snapshot(pilot);assert.ok(first.targets.length>=1&&first.targets.length<=DEFAULT_RULES.nearbyCount);
 const byPosition=new Map(catalog.map(p=>[p.x+','+p.z,p.buildingId]));
 const assigned=db.prepare('SELECT building_id,x,z FROM scenic_checkins WHERE retired IS NULL').all();
 assert.equal(new Set(assigned.map(p=>p.building_id)).size,assigned.length);
 assert.ok(assigned.every(p=>byPosition.get(p.x+','+p.z)===p.building_id));
 const refresh=m.refreshFor(pilot);assert.ok(refresh?.id);
 assert.deepEqual(m.refreshFor({...pilot,x:pilot.x+500}),refresh);
 assert.equal(m.refreshFor({...pilot,flightId:'another-flight'}),null);
 assert.equal(m.refreshFor(pilot,now+26_000),null);
 assert.equal(m.snapshot().targets.length,0);
 for(const t of first.targets){
  const distance=Math.hypot(t.x-pilot.x,t.z-pilot.z);
  assert.ok(BANDS.some(([min,max])=>distance>=min&&distance<=max));
  assert.ok(byPosition.has(t.x+','+t.z));
 }
 const t=first.targets[0],p={x:t.x,z:t.z,y:elevation(world,t.x,t.z)+100};
 assert.deepEqual(m.observe('guest',p),[]);assert.deepEqual(m.observe('a',p),[t.id]);assert.deepEqual(m.observe('b',p),[]);
 assert.equal(m.leaderboard('a').own.points,100);assert.equal(m.leaderboard('b').own.points,0);
 m=makeMissions(opts);assert.equal(m.refreshFor(pilot),null);assert.equal(m.snapshot(pilot).targets.find(v=>v.id===t.id).winner,'Alpha');assert.equal(m.leaderboard('a').own.points,100);
 now+=DEFAULT_RULES.refreshSeconds*1000;m.tick();
 const next=m.snapshot(pilot).targets.filter(v=>!v.done);
 assert.ok(next.every(v=>v.id!==t.id&&byPosition.has(v.x+','+v.z)));
 const isActive=db.prepare('SELECT retired FROM scenic_checkins WHERE id=?');
 assert.ok(first.targets.slice(1).every(v=>isActive.get(v.id).retired===null));
 now+=DEFAULT_RULES.lifetimeMinutes*60000;m.tick();
 assert.ok(m.snapshot(pilot).targets.every(v=>!first.targets.some(n=>n.id===v.id)));
 }finally{db.close();}
});
test('mission map uses pin tip and coordinate list, without task radius or house outlines',()=>{
 const s=readFileSync(new URL('../public/ground-station-client.mjs',import.meta.url),'utf8'),draw=s.slice(s.indexOf('function drawMissions'),s.indexOf('function updateMissionList'));
 assert.match(draw,/ctx.moveTo\(0,0\)/);assert.doesNotMatch(draw,/round\.radius|strokeRect/);assert.match(s,/center=\{x:t\.x,z:t\.z\}/);
});
