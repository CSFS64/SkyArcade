import assert from 'node:assert/strict';
import {once} from 'node:events';
import {test} from 'node:test';
import {createWorldViewClock,nightVisionAt,solarState,visualWeatherLabel,worldClockLabel} from '../public/world-light.mjs';
import {makeGroundStation} from '../ground-station.mjs';

const utc=(h,m,s=0)=>Date.UTC(2026,11,19,h-2,m,s);
test('night is 18:00 inclusive and 06:00 exclusive in the landscape time zone',()=>{
 for(const [h,m,s,night] of [[5,59,59,true],[6,0,0,false],[17,59,59,false],[18,0,0,true],[0,0,0,true]]){
  const epoch=utc(h,m,s),time=[h,m,s].map(v=>String(v).padStart(2,'0')).join(':');
  assert.equal(worldClockLabel(epoch,true),time);
  assert.equal(worldClockLabel(epoch),time.slice(0,5));
  assert.equal(nightVisionAt(epoch),night);
  assert.equal(Math.floor(solarState(epoch).hour),h);
 }
 assert.equal(nightVisionAt(undefined),false);
 assert.equal(worldClockLabel(undefined,true),'--:--:--');
 assert.equal(worldClockLabel(undefined),'--:--');
});
test('monotonic seconds, configured speed, frozen time and stale display',()=>{
 const visual=createWorldViewClock();
 assert.equal(visual.read(100),null);
 const epochMs=utc(17,59,59);
 assert.equal(visual.update({mode:'running',epochMs,rate:48,visualWeather:'clear'},100,110),true);
 assert.equal(worldClockLabel(visual.read(110).epochMs,true),'17:59:59');
 assert.equal(worldClockLabel(visual.read(127).epochMs,true),'18:00:00');
 assert.equal(nightVisionAt(visual.read(127).epochMs),true);
 assert.equal(visualWeatherLabel(visual.read(127).visualWeather),'晴');
 assert.equal(visual.read(15111),null);
 assert.ok(visual.epoch(15111)>epochMs);
 assert.equal(visual.update({mode:'frozen',epochMs:utc(6,0),rate:0,visualWeather:'future'},20000,20001),true);
 assert.equal(worldClockLabel(visual.read(29000).epochMs,true),'06:00:00');
 assert.equal(visualWeatherLabel(visual.read(29000).visualWeather),'—');
 assert.equal(visual.update({mode:'real',epochMs:0,rate:1},10000,10010),false);
 assert.equal(visual.read(29000).mode,'frozen');
});
test('standalone ground station exposes the injected world clock with no-store',async t=>{
 const sample={epochMs:utc(18,15),rate:0,mode:'frozen',visualWeather:'clear'};
 const ground=makeGroundStation({root:'.',world:{},host:'127.0.0.1',port:0,bundle:{document:'',serve:()=>false},
  readVisualClock:()=>sample});
 t.after(()=>ground.close());
 ground.server.listen(0,'127.0.0.1');
 await once(ground.server,'listening');
 const response=await fetch('http://127.0.0.1:'+ground.server.address().port+'/api/clock');
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(await response.json(),sample);
});
