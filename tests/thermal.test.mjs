import test from 'node:test';
import assert from 'node:assert/strict';
import {thermalClimate,THERMAL_CLASS,THERMAL_PROFILE,agcStep,encodeStat,decodeStat,equalizeCurve,buildingThermalClass,treeThermalClass,vehicleThermalFrame,setThermalFrame,thermalSurfaceGLSL,THERMAL_TREE_GLSL} from '../public/thermal.mjs';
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
 assert.ok(at(.30)-at(.10)>.4,'ground keeps a large share even with the linear ramp spanning the sky');
 // As the camera uses it: the linear share starts at the ground, so the ground gets most of the range.
 const cg=equalizeCurve(s,-.45,.32,{linearFrom:.08}),ag=x=>cg[Math.min(255,Math.round((x+.45)/.77*255))];
 assert.ok(ag(.30)-ag(.10)>.65&&ag(-.38)<.25,'ground dominates, sky stays dark');
 assert.ok(at(.08)-at(-.36)<.25,'gap between sky and ground is compressed');
 const w=s.map((_,i)=>i<400?.25:1),cw=equalizeCurve(s,-.45,.32,{weights:w}),aw=x=>cw[Math.min(255,Math.round((x+.45)/.77*255))];
 assert.ok(aw(.30)-aw(.10)>at(.30)-at(.10),'down-weighting the sky gives the ground more range');
 const cc=equalizeCurve(s,-.45,.32,{weights:w,linearFrom:.08}),ac=x=>cc[Math.min(255,Math.round((x+.45)/.77*255))];
 assert.ok(ac(.30)-ac(.10)>.75,'camera configuration: ground gets three quarters of the range');
});

test('night cooling depends on sky view; horizontal surfaces keep the tuned temperatures',()=>{
 const c=thermalClimate(day0+2*3600000),C=THERMAL_CLASS;
 for(const k of [C.GRASS,C.ROOF,C.ASPHALT]){
  const flat=(c.base[k]-c.night[k])*100+c.solar[k]*80;
  assert.ok(Math.abs(flat-c.temps[k])<1e-3);
  assert.ok(c.night[k]>=0);
 }
 assert.ok(c.night[C.ROOF]>c.night[C.WALL]&&c.night[C.GRASS]>c.night[C.CANOPY]);
 assert.ok(c.temps[C.TRUNK]>c.temps[C.CANOPY]&&c.temps[C.CHIMNEY]>c.temps[C.WALL]);
 assert.equal(thermalClimate(day0+14*3600000).interiorC,21);
});
test('model materials are classified for LWIR detail',()=>{
 const C=THERMAL_CLASS;
 assert.equal(buildingThermalClass('Window_glass').cls,C.GLASS);
 assert.equal(buildingThermalClass('chimney_mortar').cls,C.CHIMNEY);
 assert.deepEqual(buildingThermalClass('weathered_sheet_metal'),{cls:C.ROOF,metalEps:.25});
 assert.equal(buildingThermalClass('metalRoof').metalEps,.25);
 assert.equal(buildingThermalClass('Roof-7').cls,C.ROOF);
 assert.equal(buildingThermalClass('Material.007').cls,C.WALL);
 assert.equal(treeThermalClass('pine_tree_01_bark'),C.TRUNK);
 assert.equal(treeThermalClass('tree_small_02_branches'),C.TRUNK);
 assert.equal(treeThermalClass('pine_tree_01_dead_branches'),C.CANOPY);
 assert.equal(treeThermalClass('tree_small_02_leaves'),C.CANOPY);
 const car=vehicleThermalFrame({x:1.8,y:1.4,z:4.5},'car'),truck=vehicleThermalFrame({x:6,y:3,z:2.4},'truck');
 assert.deepEqual(car.front,[0,0,1]);assert.deepEqual(truck.front,[-1,0,0]);assert.equal(truck.kind,1);
 assert.deepEqual(car.min,[-.9,0,-2.25]);assert.deepEqual(car.max,[.9,1.4,2.25]);
 const m={userData:{}};setThermalFrame(m,{profile:THERMAL_PROFILE.BUILDING,min:[0,0,0],max:[1,2,3]});assert.equal(m.userData.thermalFrame.profile,THERMAL_PROFILE.BUILDING);
});
test('thermal GLSL avoids reversed smoothstep edges (undefined behaviour on some GPUs)',()=>{
 for(const src of [thermalSurfaceGLSL(false),thermalSurfaceGLSL(true),THERMAL_TREE_GLSL])for(const m of src.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g))assert.ok(Number(m[1])<Number(m[2]),m[0]);
});

test('a fireball takes the AGC up to the detector ceiling; a sun-sized speck does not',()=>{
 const n=64*36,ground=Array.from({length:n},(_,i)=>.02+.25*((i*7919)%n)/n);
 const big=n*.04,mean=ground.map((v,i)=>i<big?5:v),max=mean.map((v,i)=>i<big?6:v+.01);
 let r={lo:0,hi:.3};for(let k=0;k<30;k++)r=agcStep(r,mean,.1,undefined,max);
 assert.ok(r.hi>1.4&&r.hi<1.6,'fireball saturates against the 150 C ceiling: '+r.hi);
 // a hot speck of two cells (the sun disc) keeps the old 40 K limit
 const speckMax=ground.map((v,i)=>i<2?6:v+.01);
 let q={lo:0,hi:.3};for(let k=0;k<30;k++)q=agcStep(q,ground,.1,undefined,speckMax);
 assert.ok(q.hi<.75,'speck must not darken the scene: '+q.hi);
 for(const e of [2.5,6.9]){const [hi,lo]=encodeStat(e);assert.ok(Math.abs(decodeStat(hi,lo)-e)<1e-3);}
});
