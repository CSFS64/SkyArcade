import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createFlight,advanceFlight} from '../public/flight.mjs';
const run=(s,c,time,dt=.02)=>{let x=0,y=0,z=0;for(let i=0;i<Math.round(time/dt);i++){const d=advanceFlight(s,c,dt);x+=d.dx;y+=d.dy;z+=d.dz;}return {x,y,z};};
test('throttle has gradual response and bounded power',()=>{const s=createFlight();const before=s.speed;advanceFlight(s,{power:1},.02);assert.ok(s.speed-before<1);run(s,{power:1},8);assert.equal(s.power,1);assert.ok(s.speed>before+20);run(s,{power:-1},12);assert.equal(s.power,0);assert.ok(s.speed<45);});
test('bank steers the game heading and track lags attitude',()=>{const s=createFlight();run(s,{bank:1},2);assert.ok(s.bank>.7);assert.ok(s.heading>.05);assert.ok(s.track>0&&s.track<s.heading);const d=run(s,{bank:1},1);assert.ok(d.x<0);});
test('pitch changes climb gradually; low power creates descent',()=>{const s=createFlight();advanceFlight(s,{pitch:1},.02);assert.ok(Math.abs(s.climb)<1);const d=run(s,{pitch:1},2);assert.ok(d.y>0);const slow=createFlight();run(slow,{power:-1},15);assert.ok(slow.climb<0);});
test('game motion remains finite and comparable across frame times',()=>{const a=createFlight(),b=createFlight();const da=run(a,{bank:.5,pitch:.2,power:.4},4,.01);const db=run(b,{bank:.5,pitch:.2,power:.4},4,.04);assert.ok(Math.hypot(da.x-db.x,da.y-db.y,da.z-db.z)<8);for(const v of Object.values(a))assert.ok(Number.isFinite(v));});
