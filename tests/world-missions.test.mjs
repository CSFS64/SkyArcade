import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {makeAccounts} from '../accounts.mjs';
import {makeMissions,reached,DEFAULT_RULES} from '../world-missions.mjs';
import {settlementCatalog} from '../public/settlement-names.mjs';
import {villageForTile} from '../public/countryside-layout.mjs';
import {elevation} from '../public/world-pack.mjs';
const world={...JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url))),revision:'mission-test'};
test('all settlements have stable bilingual names and targets are real residential houses',()=>{
 const pool=[],sites=settlementCatalog(world,pool);assert.ok(sites.length>0&&pool.length>sites.length);
 assert.equal(new Set(sites.map(s=>s.uk)).size,sites.length);
 assert.deepEqual(sites,settlementCatalog(world));
 for(const p of pool){const [tile,i]=p.buildingId.split(':'),[x,z]=tile.split(',').map(Number),h=villageForTile(world,x,z).homes[Number(i)];assert.ok(!h.shed&&['house','villa','apartment'].includes(h.kind));assert.equal(p.x,h.x);assert.equal(p.z,h.z);}
});
test('arrival uses server position and a bounded above-ground altitude',()=>{
 const t={x:100,z:200,ground:50,height:12};assert.ok(reached({x:100,y:80,z:200},t));assert.equal(reached({x:161,y:80,z:200},t),false);assert.equal(reached({x:100,y:55,z:200},t),false);assert.equal(reached({x:100,y:301,z:200},t),false);
});
test('account password verification and persistent first-arrival scoring',async()=>{
 const db=new DatabaseSync(':memory:');try{
 const a=makeAccounts(db);a.attach('a',await a.prepare('Alpha','password-one','test'));a.attach('b',await a.prepare('Bravo','password-two','test'));
 assert.equal((await a.login('alpha','password-one','test')).id,'a');await assert.rejects(a.login('Alpha','wrong-password','test'));assert.throws(()=>a.attach('c',{key:'alpha'}));
 let now=1000;const opts={db,world,elevation:(x,z)=>elevation(world,x,z),accounts:a,now:()=>now,random:()=>0};let m=makeMissions(opts);m.tick();let r=m.snapshot();assert.equal(r.targets.length,3);
 const t=r.targets[0],p={x:t.x,z:t.z,y:elevation(world,t.x,t.z)+100};assert.deepEqual(m.observe('guest',p),[]);assert.deepEqual(m.observe('a',p),[1]);assert.deepEqual(m.observe('b',p),[]);
 assert.equal(m.leaderboard('a').own.points,100);assert.equal(m.leaderboard('b').own.points,0);
 m=makeMissions(opts);assert.equal(m.snapshot().id,r.id);assert.equal(m.snapshot().targets[0].winner,'Alpha');assert.equal(m.leaderboard('a').own.points,100);
 now=r.deadline;m.tick();assert.ok(m.snapshot().targets[1].expired);now+=DEFAULT_RULES.breakMs;m.tick();assert.notEqual(m.snapshot().id,r.id);
 }finally{db.close();}
});
test('mission map uses pin tip and coordinate list, without task radius or house outlines',()=>{
 const s=readFileSync(new URL('../public/ground-station-client.mjs',import.meta.url),'utf8'),draw=s.slice(s.indexOf('function drawMissions'),s.indexOf('function updateMissionList'));
 assert.match(draw,/ctx.moveTo\(0,0\)/);assert.doesNotMatch(draw,/round\.radius|strokeRect/);assert.match(s,/center=\{x:t\.x,z:t\.z\}/);
});
