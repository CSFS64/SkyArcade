import {test} from 'node:test';
import assert from 'node:assert/strict';
import {solarState,worldTimeLabel,clockFromSample,DAY_MS} from '../public/world-light.mjs';
import {readFileSync} from 'node:fs';
const localMidnight=Date.UTC(2026,11,9,22);
test('visual clock advances at real speed, wraps midnight and repeats after 24 hours',()=>{for(let i=0;i<24;i++){const t=localMidnight+i*3600000,s=solarState(t);assert.equal(s.hour,i);assert.deepEqual(s,solarState(t+DAY_MS));assert.ok(Math.abs(Math.hypot(...s.direction)-1)<1e-12);}assert.equal(worldTimeLabel(solarState(localMidnight-60000).hour),'23:59');assert.equal(worldTimeLabel(solarState(localMidnight+60000).hour),'00:01');});
test('sun travels east to west, direct light is absent at night and transitions continuously',()=>{const at=h=>solarState(localMidnight+h*3600000);assert.ok(at(6).direction[0]>0);assert.ok(at(18).direction[0]<0);assert.ok(at(12).elevation>50);assert.equal(at(0).sunIntensity,0);assert.ok(at(12).sunIntensity>4);assert.ok(at(0).ambient<at(12).ambient);let last=at(0);for(let i=1;i<=1440;i++){const s=at(i/60);assert.ok(Math.abs(s.sunIntensity-last.sunIntensity)<.15);last=s;}});
test('server sample uses monotonic elapsed time and compensates half RTT',()=>{const c=clockFromSample(1000000,100,140);assert.equal(c(140),1000020);assert.equal(c(1140),1001020);assert.throws(()=>clockFromSample(0,2,1));});
test('CSM setup preserves existing terrain shader hooks and unregisters disposed materials',()=>{const code=readFileSync('public/visual-lighting.mjs','utf8');assert.match(code,/cascades:3/);assert.match(code,/setup\.call\(this,shader,r\);previous\.call\(this,shader,r\)/);assert.match(code,/csm\.shaders\.delete\(m\)/);});
