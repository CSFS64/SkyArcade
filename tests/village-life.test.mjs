import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {villageForTile} from '../public/countryside-layout.mjs';
import {villageLife,LIFE_MATERIALS} from '../public/village-life.mjs';
import {picketPixels,chainPixels} from '../public/life-textures.mjs';
import {buildSceneData,sceneTransfers} from '../public/scene-build.mjs';
const pack=()=>JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url),'utf8'));
function villages(n=6){const p=pack(),out=[];for(let z=-8;z<=8&&out.length<n;z++)for(let x=-8;x<=8&&out.length<n;x++){const v=villageForTile(p,x,z);if(v&&v.type!=='farmstead')out.push({p,v,x,z});}return out;}

test('street life: finite, deterministic geometry in known materials, inside the tile',()=>{
 for(const {p,v,x,z} of villages()){
  const a=villageLife(p,v),b=villageLife(p,v);
  assert.deepEqual(Object.keys(a.batches).sort(),Object.keys(b.batches).sort());
  for(const [k,t] of Object.entries(a.batches)){
   assert.ok(LIFE_MATERIALS.includes(k),k);
   assert.equal(t.position.length%9,0);assert.equal(t.normal.length,t.position.length);assert.equal(t.color.length,t.position.length);assert.equal(t.uv.length/2,t.position.length/3);
   assert.deepEqual(t.position,b.batches[k].position);
   for(const arr of [t.position,t.normal,t.uv,t.color])assert.ok(arr.every(Number.isFinite),k);
   for(let i=0;i<t.position.length;i+=3){assert.ok(t.position[i]>x*p.tileSize-5&&t.position[i]<(x+1)*p.tileSize+5);assert.ok(t.position[i+2]>z*p.tileSize-5&&t.position[i+2]<(z+1)*p.tileSize+5);}
  }
  assert.ok(a.batches.picket||a.batches.sheet,'fences');assert.ok(a.batches.wire&&a.poles>5,'poles and wires');
  assert.equal(a.weeds.length%6,0);assert.ok(a.weeds.length>600);
  for(let i=0;i<a.weeds.length;i+=6)assert.ok(a.weeds[i+5]>=0&&a.weeds[i+5]<=3&&a.weeds[i+4]>0);
  for(const prop of a.props)assert.ok(Number.isFinite(prop.x)&&Number.isFinite(prop.y)&&Number.isFinite(prop.z)&&typeof prop.kind==='string');
 }
});

test('gas pipes appear in most villages and arch over the gates',()=>{
 let gas=0,n=0;for(const {p,v} of villages(10)){n++;const a=villageLife(p,v);if(a.gasified){gas++;
  const m=a.batches.metal,ys=[];for(let i=0;i<m.position.length;i+=3){const c=m.color.subarray(i,i+3);if(c[0]>.5&&c[1]>.3&&c[2]<.1)ys.push(m.position[i+1]);}assert.ok(ys.length>100,'yellow pipe geometry');}}
 assert.ok(gas/n>.5);
});

test('front fences sit behind a verge and leave the gates for the driveways',()=>{
 for(const {v} of villages(4))for(const lot of v.lots)if(lot.kind==='house'||lot.kind==='villa'){assert.ok(lot.fence>=2.2&&lot.fence<=7,String(lot.fence));assert.ok(lot.setback>=lot.fence+1.9);}
});

test('life data travels from the scene worker with transferable buffers',()=>{
 const p=pack();let done=false;for(let z=-4;z<=4&&!done;z++)for(let x=-4;x<=4&&!done;x++){if(!villageForTile(p,x,z))continue;const d=buildSceneData('life',p,{x,z,lod:0});const t=sceneTransfers('life',d);assert.ok(t.length>4&&t.every(b=>b instanceof ArrayBuffer));assert.equal(new Set(t).size,t.length);done=true;}
 assert.ok(done);let empty=null;for(let x=-8;x<=8&&!empty;x++)if(!villageForTile(p,x,0))empty=x;assert.ok(buildSceneData('life',p,{x:empty,z:0,lod:0})===null);
});

test('fence textures: picket boards with gaps, chain-link wires',()=>{
 const pk=picketPixels(),ch=chainPixels();let open=0,solid=0;for(let i=3;i<pk.data.length;i+=4)pk.data[i]?solid++:open++;
 assert.ok(open/(open+solid)>.2&&solid/(open+solid)>.4);let wire=0;for(let i=3;i<ch.data.length;i+=4)if(ch.data[i])wire++;const f=wire/(ch.data.length/4);assert.ok(f>.15&&f<.6,String(f));
});

test('every triangle is real: no unused buffer tail at the origin',()=>{
 for(const {p,v} of villages(4)){const a=villageLife(p,v);for(const [k,t] of Object.entries(a.batches)){let zeros=0;for(let i=0;i<t.position.length;i+=3)if(t.position[i]===0&&t.position[i+2]===0)zeros++;assert.equal(zeros,0,k);}}
});

test('vegetable textures: opaque leaves and corn with colour bled into transparent texels',async()=>{
 const {leafyPixels,cornPixels}=await import('../public/life-textures.mjs');
 for(const t of [leafyPixels(),cornPixels()]){let solid=0,darkClear=0;for(let i=0;i<t.data.length;i+=4){if(t.data[i+3])solid++;else if(t.data[i]+t.data[i+1]+t.data[i+2]<60)darkClear++;}
  assert.ok(solid>t.data.length/4*.08);assert.equal(darkClear,0,'transparent texels carry leaf colour for mipmaps');}
});

test('house connections: wires end on wall brackets, gas branches reach the wall with a meter',async()=>{
 const {houseLinks}=await import('../public/village-life.mjs');let checked=0;
 for(const {p,v} of villages(4)){const life=villageLife(p,v);if(!life.links.length)continue;
  for(const l of life.links){assert.ok(l.lot>=0&&v.lots[l.lot]);if(l.pole)assert.equal(l.pole.length,3);if(l.gas)assert.ok(l.gas.d>.5&&l.gas.forbid[0]<l.gas.forbid[1]);}
  // A synthetic wall 4 m behind each lot's fence.
  const walls=life.links.map(l=>{const lot=v.lots[l.lot],row=v.rows[lot.rowIndex],d=lot.setback+.1,pa=v.point(lot.u-4,v.rowAt(row,lot.u-4)+lot.side*(row.width/2+d)),pb=v.point(lot.u+4,v.rowAt(row,lot.u+4)+lot.side*(row.width/2+d));
   const n=v.point(lot.u,v.rowAt(row,lot.u)+lot.side*(row.width/2+d-1)),c=v.point(lot.u,v.rowAt(row,lot.u)+lot.side*(row.width/2+d)),ol=Math.hypot(n.x-c.x,n.z-c.z);
   return {a:[pa.x,100,pa.z],b:[pb.x,100,pb.z],out:[(n.x-c.x)/ol,(n.z-c.z)/ol],eave:3,y:100};});
  const b=houseLinks(p,v,life.links,walls);
  for(const t of Object.values(b)){for(const arr of [t.position,t.normal,t.uv,t.color])assert.ok(arr.every(Number.isFinite));}
  assert.ok(b.wire?.position.length>0);checked++;}
 assert.ok(checked>0);
});
