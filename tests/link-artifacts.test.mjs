import test from 'node:test';
import assert from 'node:assert/strict';
import {createLinkModel,FROZEN,SMEAR,estimateShift} from '../public/link-artifacts.mjs';
const settings={blocks:40,burst:1500,heal:40};
test('zero blocks keeps a clean picture and neutral rate',()=>{
 const model=createLinkModel(65,33,()=>0);
 for(let t=0;t<=5000;t+=33){const p=model.step(t,{...settings,blocks:0});assert.equal(p.bad,false);assert.equal(p.quality,1);assert.equal(p.rate,null);assert.deepEqual(p.runs,[])}
});
test('burst produces bounded frozen runs and ends with bitrate recovery',()=>{
 const model=createLinkModel(65,33,()=>0);
 model.step(0,settings);const p=model.step(33,settings);
 assert.equal(p.bad,true);assert.ok(p.rate<1);assert.ok(p.runs.length);assert.ok(p.runs.every(r=>r.mode===FROZEN&&r.x+r.w<=65&&r.y+r.h<=33));
 const q=model.step(250,settings);assert.equal(q.bad,false);assert.equal(q.rate,1);
});
test('previous damage becomes stale and clears on IDR outside a burst',()=>{
 let x=0;const model=createLinkModel(64,48,()=>x);
 model.step(0,settings);model.step(33,settings);x=.99;
 const p=model.step(250,settings);assert.ok(p.runs.some(r=>r.mode===SMEAR));
 assert.deepEqual(model.step(2001,settings).runs,[]);
});
test('motion estimator keeps flat unchanged pictures stationary',()=>{
 const a=new Uint8Array(96*54).fill(80);assert.deepEqual(estimateShift(a,a,96,54),{dx:0,dy:0});
});
