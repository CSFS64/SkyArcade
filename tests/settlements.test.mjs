import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {villageForTile,villageMask} from '../public/countryside-layout.mjs';
import {SETTLEMENT_ASSETS,SETTLEMENT_BY_ID,isHomestead,isPaved} from '../public/settlement-catalog.mjs';
const pack=()=>JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url),'utf8'));
function each(fn){const p=pack();for(let z=-10;z<=10;z++)for(let x=-10;x<=10;x++){const v=villageForTile(p,x,z);if(v)fn(v,p,x,z);}}

test('homestead strips are long and narrow, with outbuildings behind the house',()=>{
 const depths=[],ratios=[];let behind=0,outbuildings=0;
 each(v=>{
  for(const lot of v.lots)if(lot.kind==='house'&&v.type!=='farmstead'){depths.push(lot.depth);ratios.push(lot.depth/lot.width);}
  const houses=v.homes.filter(h=>h.kind==='house');
  for(const o of v.homes.filter(h=>h.kind==='outbuilding')){
   outbuildings++;
   const owner=houses.reduce((best,h)=>Math.hypot(h.u-o.u,h.v-o.v)<Math.hypot(best.u-o.u,best.v-o.v)?h:best,houses[0]);
   const row=v.rows.reduce((best,r)=>Math.abs(v.rowAt(r,owner.u)-owner.v)<Math.abs(v.rowAt(best,owner.u)-owner.v)?r:best,v.rows[0]);
   if(Math.abs(o.v-v.rowAt(row,o.u))>Math.abs(owner.v-v.rowAt(row,owner.u)))behind++;
  }
 });
 depths.sort((a,b)=>a-b);ratios.sort((a,b)=>a-b);
 assert.ok(depths[depths.length>>1]>55,'median plot depth '+depths[depths.length>>1]);
 assert.ok(ratios[ratios.length>>1]>2.2,'median depth/width '+ratios[ratios.length>>1]);
 assert.ok(outbuildings>500&&behind/outbuildings>.9,behind+'/'+outbuildings);
});

test('buildings never overlap each other or a cross street',()=>{
 each(v=>{
  const h=v.homes;
  for(let i=0;i<h.length;i++)for(let j=i+1;j<h.length;j++){
   const a=h[i],b=h[j];
   assert.ok(Math.abs(a.u-b.u)>=(a.w+b.w)/2+.5||Math.abs(a.v-b.v)>=(a.d+b.d)/2+.5,`${a.assetId} overlaps ${b.assetId}`);
  }
  for(const a of h)if(a.kind!=='outbuilding')for(const c of v.crossSpans){
   const street=a.v;assert.ok(Math.abs(c.u-a.u)>=a.w/2+3.9||street<c.lo-1||street>c.hi+1,`${a.assetId} on a cross street`);
  }
 });
});

test('villages get a centre and a collective farm; towns get blocks, public buildings and industry',()=>{
 const seen={village:{centre:0,farm:0,n:0},large:{centre:0,farm:0,n:0},town:{centre:0,farm:0,n:0,blocks:0,tall:0,elevator:0,villa:0}};
 each(v=>{
  const s=seen[v.type];if(!s)return;s.n++;
  if(v.homes.some(h=>h.kind==='church'||h.kind==='public'))s.centre++;
  if(v.homes.some(h=>h.assetId==='sa-barn'))s.farm++;
  if(v.type==='town'){
   const blocks=v.homes.filter(h=>h.kind==='apartment');if(blocks.length>=4)s.blocks++;
   if(blocks.some(h=>['sa-panel9','sa-panel12','sa-tower16'].includes(h.assetId)))s.tall++;
   if(v.homes.some(h=>h.assetId==='sa-elevator'))s.elevator++;
   if(v.homes.some(h=>h.kind==='villa'))s.villa++;
   for(const c of v.homes.filter(h=>h.kind==='public'||h.kind==='church'))assert.ok(Math.abs(c.u-v.centreU)<170,c.assetId+' '+(c.u-v.centreU));
  }
 });
 for(const k of ['village','large','town'])assert.ok(seen[k].n>3&&seen[k].centre/seen[k].n>.8,k+' centres');
 assert.ok(seen.village.farm/seen.village.n>.4&&seen.large.farm/seen.large.n>.5);
 const t=seen.town;assert.ok(t.blocks/t.n>.8&&t.tall/t.n>.5&&t.elevator/t.n>.5&&t.villa/t.n>.5,JSON.stringify(t));
});

test('gardens only on homesteads; blocks, public buildings and farms get paved or trodden yards',()=>{
 let paved=0,garden=0;
 each(v=>{
  for(const lot of v.lots){
   const q=v.point(lot.u,lot.front+lot.side*(lot.depth-4)),m=villageMask(v,q.x,q.z);
   if(isPaved(lot.kind)){assert.equal(m.garden,0);if(lot.kind==='apartment')continue;/* courtyards: street-life patches */const f=v.point(lot.u+Math.min(4,lot.width/3),lot.front+lot.side*Math.max(1.5,lot.setback*.5)),n=villageMask(v,f.x,f.z);if(n.court>.4)paved++;}
   else if(isHomestead(lot.kind)&&lot.style>.2&&m.garden>.3)garden++;
  }
 });
 assert.ok(paved>200&&garden>2000,paved+' '+garden);
});

test('settlement art catalogue sizes match the generated models',async()=>{
 const source=readFileSync(new URL('../public/settlement-art.mjs',import.meta.url),'utf8')
  .replace("'/vendor/three.module.js'",JSON.stringify(import.meta.resolve('three')))
  .replace("'/vendor/addons/utils/BufferGeometryUtils.js'",JSON.stringify(import.meta.resolve('three/addons/utils/BufferGeometryUtils.js')))
  .replace("'./settlement-catalog.mjs'",JSON.stringify(new URL('../public/settlement-catalog.mjs',import.meta.url).href))
  .replace("'./village-visual.mjs'",JSON.stringify(new URL('../public/village-visual.mjs',import.meta.url).href));
 const {makeSettlementArt,facadePixels,FACADES}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const lib=makeSettlementArt({});assert.equal(lib.assets.size,SETTLEMENT_ASSETS.length);
 for(const spec of SETTLEMENT_ASSETS){
  const a=lib.get(spec.id);assert.ok(a,spec.id);
  assert.ok(Math.abs(a.size.x-spec.width)<Math.max(2.5,spec.width*.1),spec.id+' width '+a.size.x);
  assert.ok(a.size.z<spec.depth*1.35+2&&a.size.z>spec.depth*.6,spec.id+' depth '+a.size.z);
  assert.ok(Math.abs(a.size.y-spec.height)<spec.height*.25+1,spec.id+' height '+a.size.y);
  assert.ok(a.parts.length<=6&&a.lodParts.length>0&&a.baseRects.length>0);
  for(const p of [...a.parts,...a.lodParts]){
   for(const k of ['position','normal','uv','color'])assert.ok(p.geometry.attributes[k].array.every(Number.isFinite),spec.id+' '+k);
   assert.ok(typeof p.material.userData.thermalRole==='string');
  }
  const min=Math.min(...a.parts.map(p=>(p.geometry.computeBoundingBox(),p.geometry.boundingBox.min.y)));assert.ok(min>-.01&&min<.05,spec.id+' ground '+min);
 }
 // Glass in the facade textures is smooth (sky reflection, glazing heat leak), walls are rough.
 const px=facadePixels(FACADES.panel);let smooth=0,rough=0;for(let i=0;i<px.rough.length;i+=4){if(px.rough[i]<60)smooth++;else if(px.rough[i]>200)rough++;}
 assert.ok(smooth>px.rough.length/4*.08&&rough>px.rough.length/4*.5,smooth+" "+rough);
 const owned=new Set();for(const a of lib.assets.values()){const mats=new Set([...a.parts,...a.lodParts].map(p=>p.material));assert.ok(mats.size<=6);for(const m of mats){assert.ok(!owned.has(m),'materials are per asset');owned.add(m);}}
 for(const m of [...lib.materials,...owned]){for(const t of [m.map,m.roughnessMap])t?.dispose();m.dispose();}
 for(const a of lib.assets.values())for(const p of [...a.parts,...a.lodParts])p.geometry.dispose();
});

test('settlement catalogue is consistent',()=>{
 for(const a of SETTLEMENT_ASSETS){assert.equal(SETTLEMENT_BY_ID[a.id],a);assert.ok(a.width>0&&a.depth>0&&a.height>0);}
 assert.ok(SETTLEMENT_ASSETS.some(a=>a.kind==='apartment'&&a.height>25));
});

test('test spawn finds the largest town and accepts coordinates',async()=>{
 const {findSpawn,spawnSpec}=await import('../dev-spawn.mjs'),p=pack();
 assert.equal(spawnSpec([],{}),null);assert.equal(spawnSpec(['node','server.mjs','--spawn=Largest'],{}),'largest');assert.equal(spawnSpec([],{SKY_SPAWN:'town'}),'town');
 const s=findSpawn(p,'largest');assert.match(s.label,/^town /);assert.ok(s.y>0);
 assert.deepEqual(findSpawn(p,'100,-200').x,100);assert.throws(()=>findSpawn(p,'nowhere'));
 assert.equal(findSpawn(p,'random'),null);assert.equal(findSpawn(p,'saved'),null);
 const {randomSpawn}=await import('../dev-spawn.mjs'),{elevation,contains}=await import('../public/world-pack.mjs');
 let seed=7;const rand=()=>(seed=(seed*16807)%2147483647)/2147483647,points=[];
 for(let i=0;i<40;i++){const r=randomSpawn(p,rand);points.push(r);assert.ok(contains(p,r.x,r.z));assert.ok(elevation(p,r.x,r.z)>12);assert.ok(Math.abs(r.y-elevation(p,r.x,r.z)-150)<1e-6);}
 assert.ok(new Set(points.map(r=>Math.round(r.x/1000)+','+Math.round(r.z/1000))).size>30);
});

test('far proxies: closed, outward-facing walls and roofs for every authored and generic building',async()=>{
 const {makeProxyBuffers,appendProxy,boundsProxy}=await import('../public/building-proxy.mjs');
 const {SETTLEMENT_PROXIES}=await import('../public/settlement-catalog.mjs');
 const cases=[...Object.values(SETTLEMENT_PROXIES).map(p=>p.boxes),boundsProxy({x:12,y:6,z:9},1,false),boundsProxy({x:8,y:6,z:14},1,false),boundsProxy({x:30,y:12,z:14},1,true)];
 for(const boxes of cases)for(const angle of [0,.7,2.4]){
  const out=makeProxyBuffers();appendProxy(out,boxes,{x:5,y:10,z:-3,angle,bottom:8},0xbdb9ad,0x56534f,.95);
  for(const b of [out.wall,out.roof]){
   assert.equal(b.position.length,b.normal.length);assert.equal(b.position.length,b.color.length);
   for(let i=0;i<b.position.length;i+=9){
    const p=b.position.slice(i,i+9),n=b.normal.slice(i,i+3),u=[p[3]-p[0],p[4]-p[1],p[5]-p[2]],v=[p[6]-p[0],p[7]-p[1],p[8]-p[2]];
    const c=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    assert.ok(c[0]*n[0]+c[1]*n[1]+c[2]*n[2]>0,'winding matches normal');
   }
  }
  assert.ok(out.roof.position.length>0&&Math.min(...out.wall.position.filter((_,i)=>i%3===1))<=8);
 }
 for(const id of Object.keys(SETTLEMENT_PROXIES))assert.ok(SETTLEMENT_ASSETS.some(a=>a.id===id));
});
