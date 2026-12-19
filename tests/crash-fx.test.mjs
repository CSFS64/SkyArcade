import test from 'node:test';
import assert from 'node:assert/strict';
import {tickBlend,createExplosion,advance,KIND,opticalWeight,classifyImpact,prepareEnvironment,pushOut,rayBoxes,nearestWall} from '../public/crash-sim.mjs';
import {makeCrashEvents,groundImpact} from '../crash-events.mjs';

const flat=()=>100;
const field={seed:7,x:0,y:100,z:0,vx:30,vy:-40,vz:0,kind:'terrain',env:{boxes:[],trees:[],ground:'plough'}};
// A 20 x 30 x 30 m block east of the origin; the aircraft hits its west wall 8 m up.
const block=[[20,100,0,10,30,15,0]];
const wallHit={seed:9,x:10,y:108,z:0,vx:40,vy:-20,vz:0,kind:'building',env:{boxes:block,trees:[],ground:'paved'}};

test('same crash record gives the same explosion',()=>{
 const a=advance(createExplosion(field,{groundAt:flat}),6),b=advance(createExplosion(field,{groundAt:flat}),6);
 assert.equal(a.parts.length,b.parts.length);
 assert.deepEqual(a.parts.slice(0,20).map(p=>[p.x,p.y,p.z,p.size]),b.parts.slice(0,20).map(p=>[p.x,p.y,p.z,p.size]));
 const c=advance(createExplosion({...field,seed:8},{groundAt:flat}),6);
 assert.notDeepEqual(c.parts.slice(0,5).map(p=>p.x),a.parts.slice(0,5).map(p=>p.x));
});

test('fireball rises into a cap that drifts with the wind and outlives the fire',()=>{
 const st=createExplosion(field,{groundAt:flat,windAt:()=>[4,0,0]});
 advance(st,1);const fire1=st.parts.filter(p=>p.k===KIND.FIRE);
 assert.ok(fire1.some(p=>p.heat>.5),'hot at 1 s');
 advance(st,4);assert.ok(st.parts.filter(p=>p.k===KIND.FIRE).every(p=>p.heat<.5),'soot by 4 s');
 advance(st,60);
 assert.ok(st.cap.y-100>120,'cap high after a minute');
 assert.ok(st.cap.x>60,'cap carried downwind');
 const cap=st.parts.filter(p=>p.k===KIND.FIRE||p.k===KIND.SOOT);
 assert.ok(cap.length>100,'cap still there');
 assert.ok(cap.reduce((a,p)=>a+(p.cur?.[0]??0),0)/cap.length>.1,'soot pales as it ages');
});

test('impact surfaces: wall, roof, ground and water',()=>{
 const env=prepareEnvironment(wallHit.env);
 const w=classifyImpact(wallHit,env,flat);assert.equal(w.surface,'wall');assert.ok(w.n[0]<-.99,'west wall faces -x');
 assert.equal(classifyImpact({...wallHit,y:100.8},env,flat).surface,'wall');
 assert.equal(classifyImpact({...wallHit,y:100.8,kind:'terrain'},env,flat).surface,'ground');
 assert.equal(classifyImpact({...wallHit,x:20,y:130.5},env,flat).surface,'roof');
 assert.equal(classifyImpact({...field},prepareEnvironment(field.env),flat).surface,'ground');
 assert.equal(classifyImpact({...field,y:0},prepareEnvironment({ground:'water'}),()=>-3).surface,'water');
});

test('walls stop the blast: no gas inside the building, surge thrown back from the wall',()=>{
 const st=createExplosion(wallHit,{groundAt:flat});
 const box=st.env.boxes[0],inside=p=>!(p.born>st.t)&&Math.abs(p.x-box.cx)<box.hx-.5&&Math.abs(p.z-box.cz)<box.hz-.5&&p.y<box.y1-.5;
 for(const t of [.5,1.5,3]){advance(st,t);assert.equal(st.parts.filter(inside).length,0,'inside at '+t);}
 const surge=st.parts.filter(p=>p.k===KIND.SURGE);
 assert.ok(surge.filter(p=>p.x<10).length>surge.length*.9,'surge stays on the open side');
 assert.ok(st.debris.filter(d=>d.age>0).every(d=>!inside(d)),'debris bounces off');
 // A wall hit leaves a fire at the foot of the wall and a burning patch on it.
 assert.equal(st.fires.length,0,'no lingering fires (switched off)');
});

test('ground under the blast picks the dust colour; rubble near buildings whitens it',()=>{
 const brown=createExplosion(field,{groundAt:flat}),town=createExplosion({...field,env:{boxes:[[0,100,14,12,15,4,0],[0,100,-14,12,15,4,0]],trees:[],ground:'plough'}},{groundAt:flat});
 assert.ok(town.dustC[0]>brown.dustC[0]+.08);
 assert.ok(brown.dustC[0]>brown.dustC[2]+.08,'ploughed soil is brown');
});

test('environment helpers',()=>{
 const env=prepareEnvironment({boxes:[[0,0,0,5,10,5,Math.PI/4]]});
 assert.ok(Math.abs(rayBoxes(env,-20,2,0,1,0,100)-(20-5*Math.SQRT2))<.01);
 const p={x:1,y:2,z:0};const n=pushOut(env,p,.5);assert.ok(n);assert.ok(Math.hypot(p.x,p.z)>4);
});

test('crash events: impact point, ages and sequence',async()=>{
 const g=groundImpact({x:0,y:110,z:0},{x:10,y:90,z:0},()=>100);assert.equal(g.x,5);assert.equal(g.y,100);
 let now=1000;const ev=makeCrashEvents({now:()=>now,environment:async p=>({boxes:[],trees:[],ground:'grass',p})});
 await ev.record({x:1,y:2,z:3,vx:0,vy:-30,vz:0});now+=2500;
 const all=ev.since(-1);assert.equal(all.crashes.length,1);assert.equal(all.crashes[0].age,2500);assert.equal(all.crashSeq,1);
 assert.equal(ev.since(1).crashes.length,0);
 assert.equal(ev.since(99).crashes.length,1,'restarted server: client gets the list again');
 now+=13*60*1000;assert.equal(ev.since(-1).crashes.length,0,'expires');
 assert.equal(await ev.record({x:NaN,y:0,z:0}),null);
});

test('fixed clock gives identical plumes with uneven frame intervals and bounded catch-up',()=>{
 const make=()=>createExplosion(field,{groundAt:flat,quality:.3,windAt:t=>[1+t*.01,0,-1]});
 const normal=make(),late=make();
 for(let t=0;t<5;t+=.043)advance(normal,t);
 advance(normal,5);
 for(let i=0;i<32&&late.t<4.999;i++){
  advance(late,5,15);
  assert.ok(late.lastSteps<=15);
 }
 assert.deepEqual(normal.cap,late.cap);
 assert.deepEqual(normal.parts,late.parts);
});

test('roof dust originates on the elevated deck, even near its edge',()=>{
 const st=createExplosion({...wallHit,x:29,y:130,z:13},{groundAt:flat});
 assert.equal(st.hit.surface,'roof');
 const airborne=st.parts.filter(p=>p.k===KIND.SURGE||p.k===KIND.STEM);
 assert.ok(airborne.length>40);
 for(const p of airborne){
  assert.ok(Math.abs(p.x-20)<=10.0001&&Math.abs(p.z)<=15.0001);
  if(p.k===KIND.SURGE)assert.ok(p.y>=130);
 }
 advance(st,1);
 assert.ok(airborne.filter(p=>p.age>0).every(p=>p.y>=130));
});

test('sloping ground shapes the footprint and water leaves spray without wreck fires',()=>{
 const hill=(x,z)=>100+x*.31;
 const st=createExplosion(field,{groundAt:hill});
 const dust=st.parts.filter(p=>p.k===KIND.SURGE);
 assert.ok(dust.every(p=>Math.abs(p.y-hill(p.x,p.z)-.8)<.001));
 const reach=sign=>Math.max(...dust.map(p=>sign*p.x));
 assert.ok(reach(-1)>reach(1));
 const lake=createExplosion({...field,y:0,env:{ground:'water'}},{groundAt:()=>-5,quality:.3});
 advance(lake,.6);
 assert.ok(lake.parts.some(p=>p.k===KIND.SPRAY&&p.y>1));
 advance(lake,8);
 assert.equal(lake.fires.length,0);
 assert.ok(!lake.parts.some(p=>p.k===KIND.SPRAY||p.k===KIND.FLAME));
});

test('aloft soot turns pale, becomes optically thin and finally disperses',()=>{
 const st=createExplosion(field,{groundAt:flat,quality:.3,windAt:()=>[2,0,-1]});
 const opacity=t=>{
  advance(st,t);
  return st.parts.filter(p=>p.k===KIND.SOOT).reduce((sum,p)=>sum+opticalWeight(p),0);
 };
 // Grey, not black, and gone within a couple of minutes: it spreads and thins like a smoke ring.
 const early=opacity(6),mid=opacity(40);
 assert.ok(mid>0&&mid<early*.25);
 const pale=st.parts.filter(p=>p.k===KIND.SOOT&&p.cur[0]>.3);
 assert.ok(pale.length>=25&&pale.some(p=>p.y>150));
 const spread=a=>{const xs=a.map(p=>p.x),zs=a.map(p=>p.z);return Math.max(...xs)-Math.min(...xs)+Math.max(...zs)-Math.min(...zs);};
 const s40=spread(st.parts.filter(p=>p.k===KIND.SOOT));
 assert.ok(opacity(80)<mid);
 assert.ok(spread(st.parts.filter(p=>p.k===KIND.SOOT))>s40,'the cloud keeps spreading out');
 assert.equal(opacity(140),0);
});

test('wind changes affect future motion only and the light stays at the blast',()=>{
 let east=2;
 const st=createExplosion(field,{groundAt:flat,windAt:()=>[east,0,0],quality:.25});
 advance(st,60);
 const travel=st.cap.x-st.C.x;
 assert.ok(travel>60&&travel<2*60,'aloft drift stays below weather speed');
 const before=st.lowDrift.x;
 assert.ok(before>0&&before<travel*.6);
 east=-2;
 advance(st,60.1);
 assert.ok(st.lowDrift.x>=before&&st.lowDrift.x-before<.2,'no texture jump on wind reversal');
 advance(st,66);
 assert.ok(st.lowDrift.x<before);
 assert.equal(st.lowDrift.z,0);
 // no lingering fire: the light stays where the fireball was
 assert.equal(st.light.x,st.C.x);
 assert.equal(st.light.z,st.C.z);
});

test('smoke climbs a rotated facade, clears its eaves and leaves dust at both sides of the foot',()=>{
 const angle=.73,c=Math.cos(angle),s=Math.sin(angle);
 const env={boxes:[[20*c,100,-20*s,10,30,15,angle]],ground:'paved'};
 const st=createExplosion({...wallHit,x:10*c,z:-10*s,vx:40*c,vz:-40*s,env},
  {groundAt:flat,windAt:()=>[2*c,0,-2*s],quality:.55});
 assert.equal(st.wall.half,15);
 assert.equal(st.wall.depth,20);
 const along=p=>p.x*s+p.z*c,across=p=>p.x*c-p.z*s;
 advance(st,2);
 const column=st.parts.filter(p=>p.k===KIND.STEM&&p.age>0);
 assert.ok(column.some(p=>across(p)>5&&across(p)<10&&p.y>105&&p.vy>0));
 const skirt=st.parts.filter(p=>p.k===KIND.SURGE&&p.age>0&&p.y<106);
 for(const side of [1,-1])assert.ok(skirt.some(p=>side*along(p)>6));
 advance(st,6);
 const cap=st.parts.filter(p=>p.k===KIND.FIRE||p.k===KIND.SOOT);
 assert.ok(cap.some(p=>p.y>130&&across(p)>10&&Math.abs(along(p))<15));
 assert.ok(st.parts.every(p=>p.age===0||across(p)<=10.001||across(p)>=29.999||
  Math.abs(along(p))>=14.999||p.y>=129.999));
});

test('a detonation: the fireball is nearly full size within a fifth of a second',()=>{
 const st=createExplosion(field,{groundAt:flat});
 const radius=t=>{advance(st,t);const r=st.parts.filter(p=>p.k===KIND.FIRE&&!(p.born>st.t)).map(p=>Math.hypot(p.x-st.C.x,p.z-st.C.z)+p.size/2).sort((a,b)=>a-b);return r[Math.floor(r.length*.9)];};
 const early=radius(.2),later=radius(1);
 assert.ok(early>later*.8,`${early} vs ${later}`);
});

test('drawing between ticks: the blend runs over the next tick and never holds still',()=>{
 const st=createExplosion(field,{groundAt:flat,quality:.3});
 for(const t of [3.99,19.99,89.9]){
  advance(st,t);const t0=st.t;
  const a=[0,.3,.6,.9].map(f=>tickBlend(st,t0+f*(t0<4?1/60:t0<20?1/30:t0<90?.1:.25)));
  assert.ok(a.every((v,i)=>i===0||v>a[i-1]),'increases through the interval at '+t);
 }
});

test('smoke clipping planes end at the corners and eaves of rotated facades',()=>{
 for(const yaw of [0,.63,Math.PI/2]){
  const env=prepareEnvironment({boxes:[[14,100,-22,10,30,15,yaw]]});
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const world=(x,z,y=125)=>({x:14+c*x+s*z,z:-22-s*x+c*z,y});
  for(const sign of [-1,1]){
   for(const [p,corner,length] of [[world(11*sign,0),world(10*sign,15),15],
                                  [world(0,16*sign),world(10,15*sign),10]]){
    const [nx,nz,d,half,centre,top]=nearestWall(env,p,4);
    assert.ok(Math.abs(nx*p.x+nz*p.z-d-1)<1e-8);
    assert.equal(half,length);
    assert.ok(Math.abs(Math.abs(-nz*corner.x+nx*corner.z-centre)-half)<1e-8);
    assert.equal(top,130);
   }
  }
  assert.equal(nearestWall(env,world(11,0,135),4),null);
  assert.equal(nearestWall(env,world(11,20),4),null);
 }
});

test('a puff retains both shading endpoints between simulation ticks',()=>{
 const st=advance(createExplosion(field,{groundAt:flat}),.45);
 const p=st.parts.find(p=>p.k===KIND.FIRE&&p.heat>0);
 const rot=p.rot,heat=p.heat;
 advance(st,.45+1/60);
 assert.equal(p.prevRot,rot);
 assert.equal(p.prevHeat,heat);
 assert.ok(p.heat<heat);
 assert.notEqual(p.rot,rot);
});

test('a client polling while the blast damage is still being worked out does not skip the explosion',async()=>{
 let release;const slow=new Promise(r=>{release=r;});
 const events=makeCrashEvents({environment:async()=>({boxes:[],trees:[],ground:'grass'}),blast:async()=>{await slow;return [{bid:'b1',asset:'a',state:{}}];}});
 const pending=events.record({x:1,y:60,z:2});
 await new Promise(r=>setTimeout(r,0));
 const mid=events.since(-1);
 assert.equal(mid.crashes.length,0);
 assert.equal(mid.crashSeq,0,'no sequence is announced before the record is listed');
 release();await pending;
 const after=events.since(mid.crashSeq);
 assert.equal(after.crashes.length,1,'the teammate still receives the explosion');
 assert.equal(events.damageSince(-1).damage.length,1);
});
