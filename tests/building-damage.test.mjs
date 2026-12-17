import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuildingDamage,makeFracture,roofPanels,roofPanelPose,supportsVillageFracture,toLocal,toWorld,wallBlocks} from '../public/building-damage.mjs';
const house={id:'original-house',x:120,y:3,z:45,yaw:.42,x0:-5.2,x1:5.2,z0:-3.75,z1:3.75,eave:3.7,h:5.5,floor:-.12};
const at=(x,y,z)=>toWorld(house,x,y,z);
function run({cooldown=6000}={}){
 let t=4000,occupied=false;
 const sim=createBuildingDamage({now:()=>t,occupied:()=>occupied,cooldown});
 return {sim,now:()=>t,advance:(n=10)=>t+=n,setOccupied:v=>occupied=v,
  hit:(x,y,z)=>{t+=10;return sim.hit(house,at(x,y,z));}};
}

test('an original single-body house with an authored door landing may fracture',()=>{
 const modelRects=[{x:0,z:-.5,w:10.52,d:7.62},{x:0,z:3.95,w:1.7,d:1.4}];
 const spec={wing:false,veranda:false,compound:false};
 assert.equal(supportsVillageFracture(spec,modelRects[0]),true);
 for(const flag of ['wing','veranda','compound'])assert.equal(supportsVillageFracture({...spec,[flag]:true},modelRects[0]),false);
});
test('rotated source placement, local cut and surviving wall collision',()=>{
 const p=toLocal(house,...at(2,1.1,-3.75));[2,1.1,-3.75].forEach((v,i)=>assert.ok(Math.abs(v-p[i])<1e-9));
 const a=run();assert.ok(a.hit(1,.92,-3.75));
 const d=a.sim.list()[0];
 assert.equal(d.roof,null);
 assert.equal(wallBlocks(d,...at(1,0,-3.75),.28,a.now()),false);
 assert.equal(wallBlocks(d,...at(-3,0,-3.75),.28,a.now()),true);
 assert.equal(a.hit(1,.92,-3.75),false,'exact re-hit does not extend the repair timer');
 assert.ok(a.hit(2.72,.94,-3.75),'an offset hit adds a new cut');
 assert.equal(a.sim.list()[0].cuts.length,2);
});

test('clipping splits a face instead of throwing away its full source triangle',()=>{
 const a=run();assert.ok(a.hit(0,1,-3.75));
 const d=a.sim.list()[0],triangle=[[-4,.15,-3.75,0,0],[4,.15,-3.75,1,0],[0,3.2,-3.75,.5,1]];
 const area=([a,b,c])=>Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;
 let residual=0,pieces=0;
 makeFracture(d,d.cuts)(triangle,(...p)=>{residual+=area(p);pieces++;assert.ok(p.every(q=>q.length===5&&q.every(Number.isFinite)));},()=>assert.fail('wall assigned to roof'));
 assert.ok(pieces>1);assert.ok(residual>0&&residual<area(triangle));
});

test('position selects different detachable regions on the same asset',()=>{
 const picks=[];
 const engine=(d,at,ids,p)=>{picks.push(ids);return {at,frameMs:40,tracks:Object.fromEntries(ids.map(id=>[id,[[...roofPanels(d)[id].center,0,0,0,1]]]))};};
 const a=createBuildingDamage({simulateRoof:engine}),b=createBuildingDamage({simulateRoof:engine});
 assert.ok(a.hit(house,at(-3.8,4.3,-1.7)));
 assert.ok(b.hit(house,at(3.8,4.3,1.7)));
 assert.deepEqual(picks,[[0],[5]]);
 const c=createBuildingDamage({simulateRoof:engine});
 for(const x of [-4.65,-2.85,-1.04,.78,2.6,4.45])c.hit(house,at(x,.8,-3.75));
 assert.ok(c.list()[0].roof,'cumulative wall damage disconnects game roof panels');
});
test('same revision sends no payload; occupied buildings do not heal',()=>{
 const r=run();r.hit(0,.9,-3.75);const snap=r.sim.snapshot(-1).buildingDamage;
 assert.equal(snap.entries.length,1);assert.deepEqual(r.sim.snapshot(snap.seq),{});
 r.setOccupied(true);r.advance(7000);assert.equal(r.sim.prune(),false);
 r.setOccupied(false);assert.equal(r.sim.prune(),true);assert.deepEqual(r.sim.snapshot(snap.seq).buildingDamage.entries,[]);
});
