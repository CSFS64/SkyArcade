import test from 'node:test';
import assert from 'node:assert/strict';
import {thermalClimate,THERMAL_CLASS,agcStep,encodeStat,decodeStat,equalizeCurve} from '../public/thermal.mjs';
const day0=Math.floor(Date.UTC(2026,6,1)/86400000)*86400000-120*60000; // world clock is UTC+2
const at=h=>thermalClimate(day0+h*3600000);
test('clear-night LWIR ordering: water and roads warm, grass and roofs cold',()=>{
 const t=at(2).temps,C=THERMAL_CLASS;
 assert.ok(t[C.WATER]>t[C.ASPHALT]&&t[C.ASPHALT]>t[C.SOIL]&&t[C.SOIL]>t[C.GRASS]);
 assert.ok(t[C.ROOF]<t[C.WALL]);
 assert.ok(t[C.ELECTRONICS]>t[C.AIRCRAFT]+10);
});
test('sunny afternoon: dark roads and roofs hotter than vegetation, water coolest',()=>{
 const t=at(14).temps,C=THERMAL_CLASS;
 assert.ok(t[C.ASPHALT]>t[C.GRASS]+4&&t[C.ROOF]>t[C.CANOPY]+4);
 assert.ok(t[C.WATER]<Math.min(t[C.GRASS],t[C.SOIL],t[C.ASPHALT]));
 assert.ok(at(14).heat>at(2).heat);
});
test('thermal crossover after sunrise has the smallest spread',()=>{
 const spread=h=>{const t=at(h).temps.slice(0,9).filter((_,i)=>i!==THERMAL_CLASS.WATER);return Math.max(...t)-Math.min(...t);};
 assert.ok(spread(6)<spread(2)&&spread(6)<spread(14));
});
test('AGC stat encoding round-trips and gain widens fast, narrows slowly',()=>{
 for(const e of [-.45,0,.123,.9]){const [hi,lo]=encodeStat(e);assert.ok(Math.abs(decodeStat(hi,lo)-e)<1e-3);}
 const s=Array.from({length:576},(_,i)=>.05+.15*i/575);
 const wide=agcStep({lo:.1,hi:.12},s,.1),narrow=agcStep({lo:-.5,hi:.6},s,.1);
 assert.ok(wide.lo<.1&&wide.hi>.12);
 // In 0.1 s the window opens most of the way to a new extreme but gives back only a little range.
 assert.ok(wide.hi-.12>.4*(.2-.12));
 assert.ok(.6-narrow.hi<.15*(.6-.2));
});
test('equalised AGC curve is monotonic and gives the empty sky-ground gap almost no grey levels',()=>{
 // 40% cold sky around -40 C, 60% ground spread over 10..30 C, in degC/100.
 const s=[...Array.from({length:400},(_,i)=>-.42+.04*i/399),...Array.from({length:600},(_,i)=>.10+.20*i/599)];
 const c=equalizeCurve(s,-.45,.32),at=x=>c[Math.min(255,Math.round((x+.45)/.77*255))];
 for(let i=1;i<256;i++)assert.ok(c[i]>=c[i-1]);
 assert.ok(at(.30)-at(.10)>.5,'ground gets at least its pixel share of the display range');
 assert.ok(at(.08)-at(-.36)<.25,'gap between sky and ground is compressed');
 const w=s.map((_,i)=>i<400?.25:1),cw=equalizeCurve(s,-.45,.32,{weights:w}),aw=x=>cw[Math.min(255,Math.round((x+.45)/.77*255))];
 assert.ok(aw(.30)-aw(.10)>.65,'down-weighted sky leaves most of the range for the ground');
});
