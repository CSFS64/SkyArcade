import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {fieldAt,shelterAt,villageForTile,villageMask,nearGroundHeight,footingHeights,scenicRoadEdge,scenicRoadMask} from '../public/countryside-layout.mjs';
import {elevation} from '../public/world-pack.mjs';
import {BUILDING_ASSETS} from '../public/building-assets.mjs';
import {SETTLEMENT_ASSETS} from '../public/settlement-catalog.mjs';
const pack=()=>JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url),'utf8'));
const plain=v=>v?{...v,point:undefined,curve:undefined,rowAt:undefined}:null;
test('decorative layout is deterministic and stable after expanding fictional map',()=>{const p=pack(),q=structuredClone(p);q.bounds.maxX+=9;q.version++;let villages=0;for(let z=-3;z<=3;z++)for(let x=-3;x<=3;x++){const a=villageForTile(p,x,z),b=villageForTile(q,x,z);assert.deepEqual(plain(a),plain(b));if(a){villages++;assert.ok(a.homes.length>0);for(const h of a.homes){assert.ok(h.x>x*p.tileSize&&h.x<(x+1)*p.tileSize&&h.z>z*p.tileSize&&h.z<(z+1)*p.tileSize);assert.ok(Number.isFinite(elevation(p,h.x,h.z)));}for(let j=0;j<=8;j++){const u=j/8*p.tileSize;for(const [xx,zz] of [[x*p.tileSize+u,z*p.tileSize],[x*p.tileSize+u,(z+1)*p.tileSize],[x*p.tileSize,z*p.tileSize+u],[(x+1)*p.tileSize,z*p.tileSize+u]])assert.deepEqual(villageMask(a,xx,zz),{lane:0,yard:0});}}}assert.ok(villages>0);});
test('shelter belts follow parcel boundaries and remain independent of expansion',()=>{const p=pack(),q=structuredClone(p);q.bounds.maxZ++;let count=0;for(let z=-5000;z<5000;z+=119)for(let x=-5000;x<5000;x+=107){const f=fieldAt(p,x,z),h=elevation(p,x,z),a=shelterAt(p,x,z,f,h);assert.ok(a>=0&&a<=1);assert.equal(a,shelterAt(q,x,z));if(a>.4&&h>25){count++;assert.ok(f.gap<.08);}}assert.ok(count>30);});
test('user-authored tiles do not get automatic hamlets',()=>{const p=pack();let found=false;for(let x=-2;x<=2&&!found;x++)for(let z=-2;z<=2&&!found;z++){if(!villageForTile(p,x,z))continue;found=true;p.tiles[`${x},${z}`]={albedo:'tiles/custom.jpg'};assert.equal(villageForTile(p,x,z),null);}assert.ok(found);});

test('new browser and worker dependencies are served as JavaScript',async()=>{const {spawn}=await import('node:child_process'),{mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{once}=await import('node:events');const dir=mkdtempSync(join(tmpdir(),'sky-scenery-')),port=23900+Math.floor(Math.random()*300),base=`http://127.0.0.1:${port}`;const c=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),SKY_DB:join(dir,'test.sqlite')},stdio:'ignore'});try{let up=false;for(let i=0;i<80;i++){try{if((await fetch(base+'/api/health')).ok){up=true;break;}}catch{}await new Promise(r=>setTimeout(r,50));}assert.ok(up);for(const path of ['/countryside-layout.mjs','/countryside-props.mjs','/building-assets.mjs','/yard-art.mjs','/village-visual.mjs','/road-art.mjs','/vehicle-art.mjs','/ambient-traffic.mjs','/village-original-art.mjs','/settlement-art.mjs','/settlement-catalog.mjs','/building-proxy.mjs','/village-life.mjs','/life-textures.mjs','/assets/landscape-art.js','/assets/landscape-worker.js','/scene-build.mjs','/scene-build-worker.mjs','/render-profiler.mjs']){const r=await fetch(base+path);assert.equal(r.status,200,path);assert.match(r.headers.get('content-type'),/javascript/);assert.ok((await r.text()).length>50);}}finally{if(c.exitCode===null){const exited=once(c,'exit');c.kill('SIGTERM');await exited;}rmSync(dir,{recursive:true,force:true});}});

test('ornamental settlements have multiple sizes without changing tile expansion behavior',()=>{const p=pack(),sizes=new Set();for(let z=-12;z<=12;z++)for(let x=-12;x<=12;x++){const v=villageForTile(p,x,z);if(v)sizes.add(v.half);}assert.ok(sizes.size>=3);});

test('four decorative settlement templates choose only installed catalogue IDs and distinguish town districts',()=>{const p=pack(),types=new Set(),ids=new Set(),known=new Set([...BUILDING_ASSETS,...SETTLEMENT_ASSETS].map(a=>a.id));let town=false;for(let z=-12;z<=12;z++)for(let x=-12;x<=12;x++){const v=villageForTile(p,x,z);if(!v)continue;types.add(v.type);for(const h of v.homes){ids.add(h.assetId);assert.ok(known.has(h.assetId),h.assetId);assert.equal(h.shed,h.kind==='outbuilding');assert.ok(Number.isFinite(h.angle));}assert.ok(v.rows.some(r=>r.main&&r.offset===0));if(v.type==='town'){town=true;assert.ok(v.lanes.length>=4&&v.lanes.length<=6);assert.ok(v.homes.some(h=>h.kind==='apartment'));assert.ok(v.rows.some(r=>r.role==='micro'));}}assert.equal(types.size,4);assert.ok(ids.size>=18);assert.ok(town);});

test('individual decorative layouts vary within each category and keep asset sizes stable',()=>{
 const p=pack(),patterns=new Map();let many=0;
 for(let z=-12;z<=12;z++)for(let x=-12;x<=12;x++){const v=villageForTile(p,x,z);if(!v)continue;
  const list=patterns.get(v.type)||new Set();list.add(JSON.stringify(v.rows));patterns.set(v.type,list);
  for(const h of v.homes){assert.ok(h.tint>=.86&&h.tint<=1);assert.ok(Number.isFinite(nearGroundHeight(p,h.x,h.z,2)));}
  many++;
 }
 assert.ok(many>50);for(const list of patterns.values())assert.ok(list.size>5);
});

test('render-only footing covers all sampled corners on each visible terrain LOD',()=>{const p=pack();for(const lod of [0,1,2])for(const yaw of [0,.6,1.7]){const f=footingHeights(p,1234,2741,18,12,yaw,lod);assert.ok(f.low<=f.center&&f.center<=f.high);assert.equal(f.center,nearGroundHeight(p,1234,2741,lod));for(const u of [-.5,.5])for(const v of [-.5,.5]){const y=nearGroundHeight(p,1234+Math.cos(yaw)*u*18+Math.sin(yaw)*v*12,2741-Math.sin(yaw)*u*18+Math.cos(yaw)*v*12,lod);assert.ok(y>=f.low&&y<=f.high);}}});

test('decorative parcels and garden trees remain deterministic and bounded',()=>{
 const p=pack();let gardens=0,trees=0;
 for(let z=-8;z<=8;z++)for(let x=-8;x<=8;x++){
  const v=villageForTile(p,x,z);if(!v)continue;
  assert.equal(v.lotGroups.flat(2).length,v.lots.length);
  for(const lot of v.lots){assert.ok(lot.depth>=lot.setback+lot.houseDepth);assert.ok(lot.depth<=110);assert.ok(lot.width>0);}
  for(const t of v.gardenTrees){trees++;assert.ok(t.height>=4&&t.height<=(t.sp===2?25:t.sp===3?18.5:15));assert.ok(t.x>x*p.tileSize&&t.x<(x+1)*p.tileSize);assert.ok(t.z>z*p.tileSize&&t.z<(z+1)*p.tileSize);}
  for(const lot of v.lots){const q=v.point(lot.u,lot.front+lot.side*(lot.depth-3));const m=villageMask(v,q.x,q.z);if(m.garden>0)gardens++;assert.ok(m.yard>=0&&m.yard<=1);}
 }
 assert.ok(trees>0);assert.ok(gardens>0);
});

test('scenic road edges use shared world coordinates and survive map expansion',()=>{
 const p=pack(),q=structuredClone(p);q.bounds.maxX+=4;q.version++;
 for(const axis of ['x','z'])for(let z=-4;z<=4;z++)for(let x=-4;x<=4;x++){
  const a=scenicRoadEdge(p,axis,x,z);assert.deepEqual(a,scenicRoadEdge(q,axis,x,z));if(!a)continue;
  const h=elevation(p,a.x,a.z);if(h<6)continue;
  const nx=axis==='x'?1:0,nz=axis==='z'?1:0;
  for(const d of [-.5,0,.5])assert.ok(scenicRoadMask(p,a.x+d*nx,a.z+d*nz,h).road>.99);
  assert.deepEqual(scenicRoadMask(p,a.x,a.z,h),scenicRoadMask(q,a.x,a.z,h));
 }
});
test('scenic roads respect custom tile overrides and fade at water',()=>{
 const p=pack(),a=scenicRoadEdge(p,'x',0,0);assert.ok(a);
 assert.equal(scenicRoadMask(p,a.x,a.z,0).road,0);
 p.tiles['-1,0']={albedo:'tiles/custom.jpg'};assert.equal(scenicRoadEdge(p,'x',0,0),null);
});
