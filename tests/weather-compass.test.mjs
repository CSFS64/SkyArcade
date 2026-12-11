import test from 'node:test';
import assert from 'node:assert/strict';
import {fictionalWeather,createWeather} from '../weather.mjs';
import {compassHeading,relativeBearing,smoothAngle,bankDegrees} from '../public/hud-compass.mjs';
test('fictional weather is shared, bounded and continuous',()=>{
 let now=0;const weather=createWeather(42,()=>now);assert.deepEqual(weather(),weather());
 now=50;assert.deepEqual(weather(),fictionalWeather(42,0));
 for(let t=0;t<300;t+=.1){
  const a=fictionalWeather(42,t),b=fictionalWeather(42,t+.1);
  assert.ok(a.fromDeg>=0&&a.fromDeg<360);
  assert.ok(a.speedMs>=1.2&&a.speedMs<=4.1);
  assert.ok(Math.abs(Math.hypot(a.northMs,a.eastMs)-a.speedMs)<1e-9);
  assert.ok(Math.hypot(a.northMs-b.northMs,a.eastMs-b.eastMs)<.1);
 }
});
test('compass wraps north and uses camera forward bearing',()=>{
 assert.equal(compassHeading({x:0,y:0,z:0,w:1}),0);
 assert.ok(Math.abs(compassHeading({x:0,y:-Math.SQRT1_2,z:0,w:Math.SQRT1_2})-90)<1e-8);
 assert.equal(relativeBearing(1,359),2);
 assert.equal(relativeBearing(359,1),-2);
 assert.equal(smoothAngle(359,1,.5),360);
});

test('bank display follows radians with positive clockwise roll',()=>{assert.equal(bankDegrees(0),0);assert.ok(Math.abs(bankDegrees(Math.PI/6)-30)<1e-9);assert.ok(Math.abs(bankDegrees(-Math.PI/4)+45)<1e-9);assert.equal(bankDegrees(NaN),0)});
