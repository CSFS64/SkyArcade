import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hazeAmount,rangeDensity} from '../public/atmosphere.mjs';
const read=p=>readFileSync(new URL('../public/'+p,import.meta.url),'utf8');
test('daylight haze preserves nearby contrast while fully concealing streaming horizon',()=>{
 const d=rangeDensity(2000);
 for(const h of [0,200,500]){assert.ok(hazeAmount(500,h,0,d)<.015);assert.ok(hazeAmount(1000,h,0,d)<.04);assert.ok(hazeAmount(3000,h,0,d)>hazeAmount(1000,h,0,d));assert.equal(hazeAmount(8000,h,0,d),1);}
});
test('sun, water, sky and cloud projection share the dynamic direction',()=>{
 assert.match(read('main.mjs'),/lighting\.shared/);
 const scenery=read('scenery.mjs');assert.match(scenery,/sunPosition\.value\.copy\(light\.direction\.value\)/);assert.match(scenery,/sunDirection\.value\.copy\(light\.direction\.value\)/);assert.match(scenery,/solarDirection\.xz\/max\(\.08,solarDirection\.y\)/);
 assert.match(read('stream-terrain.mjs'),/solarDirection\.xz\/max\(\.08,solarDirection\.y\)/);
});
