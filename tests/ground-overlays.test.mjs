import test from 'node:test';
import assert from 'node:assert/strict';
import {headingVector,rayToEdge,cameraEdges,slantDistance,distanceLabel,mapName,MAP_NAME_LIMIT,FLIGHT_HORIZONTAL_FOV} from '../public/ground-overlay.mjs';
import {newTrail,recordTrail,trailUpdate,groundSnapshot,TRAIL_LIMIT} from '../ground-tracks.mjs';
const near=(a,b)=>Math.abs(a-b)<1e-8;
test('heading ray reaches the actual window boundary at every orientation',()=>{
 for(const [w,h] of [[200,100],[90,400],[800,600]])for(let i=0;i<360;i+=5){
  const p={x:w*.32,y:h*.63},v=headingVector(i*Math.PI/180),e=rayToEdge(p,v,w,h);
  assert.ok(e&&e.x>=0&&e.x<=w&&e.y>=0&&e.y<=h);assert.ok(near(e.x,0)||near(e.x,w)||near(e.y,0)||near(e.y,h));
  assert.ok((e.x-p.x)*v.x+(e.y-p.y)*v.y>0);
 }
 assert.deepEqual(rayToEdge({x:-10,y:50},{x:1,y:0},100,100),{x:100,y:50});
 assert.equal(rayToEdge({x:-10,y:50},{x:-1,y:0},100,100),null);
});
test('camera view edges follow the shared 90 degree camera and attitude',()=>{
 const [l,r]=cameraEdges({qx:0,qy:0,qz:0,qw:1,heading:0});assert.ok(near(l.x,-Math.SQRT1_2)&&near(l.y,-Math.SQRT1_2));assert.ok(near(r.x,Math.SQRT1_2)&&near(r.y,-Math.SQRT1_2));
 const a=cameraEdges({qx:0,qy:-Math.SQRT1_2,qz:0,qw:Math.SQRT1_2,heading:Math.PI/2});assert.ok(a.every(v=>v.x>0));assert.equal(FLIGHT_HORIZONTAL_FOV,Math.PI/2);
 assert.equal(slantDistance({x:3,y:12,z:4},{x:0,y:0,z:0}),13);assert.equal(distanceLabel(1234),'1.23 km');
 assert.ok(Array.from(mapName('甲'.repeat(50))).length<=MAP_NAME_LIMIT);assert.equal(mapName('a\n\u202eb'),'ab');
});
test('flight history samples authoritative poses, resumes by delta, and retains its start under a bounded budget',()=>{
 const tr=newTrail('flight');recordTrail(tr,{x:0,z:0},0);recordTrail(tr,{x:9,z:0},100);assert.equal(tr.points.length,1);
 recordTrail(tr,{x:10,z:0},1000);const q=new URLSearchParams({trailId:'flight',trailEpoch:'0',trailCount:'1'});
 assert.deepEqual(trailUpdate(tr,q).points,[{x:10,z:0}]);assert.equal(trailUpdate(tr,q).from,1);
 for(let i=2;i<TRAIL_LIMIT+30;i++)recordTrail(tr,{x:i*10,z:0},i*1000);
 assert.ok(tr.points.length<=TRAIL_LIMIT&&tr.epoch>0);assert.deepEqual(tr.points[0],{x:0,z:0});assert.equal(trailUpdate(tr,q).from,0);
 assert.equal(newTrail('next').points.length,0);
});
test('multiplayer snapshot includes only public active flight markers and own private trail/station',()=>{
 const entry=(name,extra={})=>({player:{name,token:'SECRET'},state:{x:3,y:12,z:4,heading:0,qx:0,qy:0,qz:0,qw:1},contact:100,trail:newTrail(name),...extra});
 const flights=new Map([['a',entry('Alice')],['b',entry('Bob')],['c',entry('Ended',{ended:'done'})],['d',entry('Stale',{contact:0})],['e',entry('Starting',{initializing:true})]]);
 const stations=new Map([['a',{x:0,y:0,z:0}],['b',{x:99,y:0,z:0}]]);
 const s=groundSnapshot({flights,stations,id:'a',now:110,timeout:50,elevation:()=>0,query:new URLSearchParams()});
 assert.equal(s.distance,13);assert.equal(s.aircraft.length,1);assert.equal(s.aircraft[0].name,'Bob');
 assert.deepEqual(Object.keys(s.aircraft[0]).sort(),['heading','id','name','x','y','z']);assert.doesNotMatch(JSON.stringify(s),/SECRET/);
 assert.equal(s.trail.id,'Alice');assert.equal(s.station.x,0);
});
