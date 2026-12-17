import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateRoofPanels} from '../building-rigid-body.mjs';
import {roofPanelPose,roofPanels} from '../public/building-damage.mjs';
const b={x0:-5.2,x1:5.2,z0:-3.75,z1:3.75,eave:3.7,h:5.5,floor:0,cuts:[]};
test('cannon-es integrates independent rotating roof panels, with floor and panel contacts',()=>{
 const r=simulateRoofPanels(b,1000,[0,1,3,4],[-1.7,4.3,0]);
 assert.equal(Object.keys(r.tracks).length,4);
 assert.ok(r.contacts.floor>0,'engine detected floor contacts');
 assert.ok(r.contacts.panel>0,'engine detected contacts between distinct panels');
 assert.ok(Object.values(r.tracks).every(track=>track.some(p=>Math.hypot(...p.slice(3,6))>.1)),'all released panels rotated');
 assert.notDeepEqual(r.tracks[0],r.tracks[1]);
 assert.ok(r.tracks[0].at(-1)[1]<roofPanels(b)[0].center[1]-1);
 const state={...b,roof:r},rest=roofPanelPose(state,0,9000);
 assert.deepEqual(rest,roofPanelPose(state,0,30000));
 assert.ok(Math.abs(Math.hypot(...rest.q)-1)<1e-8);
});
test('latest release keeps previous dynamic pieces instead of restoring them to the roof',()=>{
 const first=simulateRoofPanels(b,1000,[0],[-4,5,-2]);
 const old={...b,roof:first};
 const expected=roofPanelPose(old,0,1750);
 const next=simulateRoofPanels(old,1750,[5],[4,5,2]);
 assert.deepEqual(Object.keys(next.tracks),['0','5']);
 assert.ok(next.tracks[0][0].slice(0,3).every((n,i)=>Math.abs(n-expected.center[i])<1e-4));
});
