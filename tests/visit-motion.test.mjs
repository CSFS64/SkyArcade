import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {settlementArrival,chooseSettlement,walkGround,blocksResident,stepResident,moveIntent,WALK_SPEED,RUN_SPEED} from '../public/visit-motion.mjs';
import {villageForTile} from '../public/countryside-layout.mjs';
const pack=()=>JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url),'utf8'));
test('random visitor starts on dry terrain in a settlement, and can choose a different one',()=>{
 const w=pack();let previous=null,seed=17;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let i=0;i<12;i++){const p=chooseSettlement(w,previous,rand);assert.ok(p);assert.notEqual(p.key,previous);assert.ok(villageForTile(w,p.tx,p.tz).homes.length);assert.equal(p.y,walkGround(w,p.x,p.z));assert.ok(p.y>0&&!blocksResident(w,p.x,p.z));previous=p.key;}
});
test('walking is normalized; sprinting and jumping have separate speeds',()=>{
 const v=moveIntent(0,1,1);assert.ok(Math.abs(Math.hypot(v.x,v.z)-WALK_SPEED)<1e-10);
 assert.equal(moveIntent(0,1,0,true).z,-RUN_SPEED);
 let p={x:0,y:2,z:0,vy:0,grounded:true},ground=()=>2,blocked=()=>false;
 p=stepResident(p,{x:0,z:0},.05,ground,blocked,true);assert.ok(p.y>2&&!p.grounded);
 for(let i=0;i<40;i++)p=stepResident(p,{x:0,z:0},.05,ground,blocked);
 assert.equal(p.y,2);assert.ok(p.grounded);
});
test('walking stops at walls, slides along edges and rejects water',()=>{
 let p={x:0,y:2,z:0,vy:0,grounded:true};
 for(let i=0;i<20;i++)p=stepResident(p,{x:4,z:1},.05,()=>2,(x,z)=>x>.4);
 assert.ok(p.x<=.4&&p.z>.9);
 const q=stepResident({x:0,y:2,z:0,vy:0,grounded:true},{x:4,z:0},.05,x=>x>0?0:2,()=>false);assert.equal(q.x,0);
 const w=pack(),site=chooseSettlement(w),v=villageForTile(w,site.tx,site.tz),h=v.homes[0];assert.ok(blocksResident(w,h.x,h.z));
});
test('visitor page is isolated from flight sessions and uses streaming and shared clock',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/visit.html'),client=read('public/visit.mjs'),server=read('server.mjs');
 assert.match(html,/visitView/);assert.doesNotMatch(read('public/index.html'),/href="\/visit"/);
 assert.equal(JSON.parse(read('package.json')).scripts['start:visit'],'node server.mjs --visit');
 assert.match(server,/const visitMode=process\.argv\.includes\('--visit'\)/);assert.match(server,/if\(visitMode&&req\.method==='POST'&&path==='\/api\/visit\/ambient'\)/);
 assert.match(client,/scenery\.isTileReady/);assert.match(client,/\/api\/clock/);assert.doesNotMatch(client,/\/api\/civilian\/|\/api\/join/);
 assert.match(server,/\/api\/visit\/ambient/);assert.match(server,/visitors\.size>=32/);
});

test('direct settlement links are stable, respect map bounds and keep the normal random route',()=>{
 const w=pack(),site=settlementArrival(w,4,5);
 assert.equal(site.key,'4,5');
 assert.equal(site.type,'town');
 assert.equal(site.y,walkGround(w,site.x,site.z));
 assert.equal(blocksResident(w,site.x,site.z),false);
 assert.deepEqual(settlementArrival(w,4,5),site);
 assert.equal(settlementArrival(w,-8,-5).key,'-8,-5');
 assert.equal(settlementArrival(w,4.7,5),null);
 assert.equal(settlementArrival(w,w.bounds.maxX+1,0),null);
 assert.equal(settlementArrival({...w,generator:'legacy-island-v1'},4,5),null);
 assert.notEqual(chooseSettlement(w,site.key,()=>.47)?.key,site.key);
});
