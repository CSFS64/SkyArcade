import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BufferAttribute} from 'three';
import {validateBuildingGLB} from '../scripts/fetch-buildings.mjs';
import {inspectMeshMetadata} from '../scripts/check-art.mjs';
import {STREET_LIMITS,streetFixtures,landing,approach,baseHeight} from '../public/street-art.mjs';
import {paneBounds,originalVariant} from '../public/village-visual.mjs';
import {villageForTile} from '../public/countryside-layout.mjs';
import {marketArrival,blocksResident,blocksHome,walkGround} from '../public/visit-motion.mjs';
import {makeKit,PROP_KINDS} from '../public/village-life.mjs';

const model=id=>validateBuildingGLB(readFileSync(new URL('../public/assets/models/village-kit/'+id+'.glb',import.meta.url)));
const world=JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url)));

test('embedded Blender assets match the walking batches and near-tree budgets',()=>{
 const g=model('street');
 assert.equal(g.materials.length,1);
 assert.equal(g.images.length,1);
 assert.deepEqual(g.nodes.map(n=>n.name).sort(),Object.keys(STREET_LIMITS).filter(id=>id!=='flag').sort()); // the cloth flag is in props.glb
 {const b=readFileSync(new URL('../public/assets/models/village-kit/props.glb',import.meta.url)),json=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));const names=json.nodes.map(n=>n.name);
  for(const id of [...PROP_KINDS,'flag'])assert.ok(names.includes(id),id);assert.ok(json.extensionsUsed.includes('EXT_meshopt_compression'));}
 for(const mesh of g.meshes){
  assert.equal(mesh.primitives.length,1);
  const p=mesh.primitives[0];
  for(const key of ['POSITION','NORMAL','TEXCOORD_0','COLOR_0'])assert.ok(Number.isInteger(p.attributes[key]));
 }
 for(const [id,max] of [['street',18000],['orchard',27000],['pine',155000]]){
  const asset=model(id);
  assert.ok(inspectMeshMetadata(asset).triangles<max);
  assert.ok(asset.images.every(i=>Number.isInteger(i.bufferView)));
 }
});

test('fixtures use the actual offset street facade, not the centre of a compound',()=>{
 const spec=originalVariant(0,1,true);
 const house={kit:true,id:'original-0-1-1',houseSpec:spec,anchors:{front:{x0:-12,x1:3,z:-9,eave:3.6}}};
 const flowers=streetFixtures(house,()=>.1).filter(f=>f.id==='geranium');
 assert.equal(flowers.length,spec.windows);
 for(const [i,f] of flowers.entries()){
  assert.equal(f.z,-9);
  assert.equal(f.x,-12+15/(spec.windows+1)*(i+1));
 }
 const panel={kit:true,id:'sa-panel5',anchors:{front:{x0:-30.4,x1:30.4,z:-5.27}},baseRects:[{},...[-22.8,-7.6,7.6,22.8].map(x=>({x}))]};
 assert.deepEqual(streetFixtures(panel,()=>.95).filter(f=>f.id==='vestibule').map(f=>f.x),[-22.8,-7.6,7.6,22.8]);
 assert.deepEqual(streetFixtures({...house,kit:false},()=>.1),[]);
});

test('connected panes keep separate room boundaries on a shared facade',()=>{
 const pos=new BufferAttribute(new Float32Array([0,1,0,1,1,0,0,2,0,1,2,0,3,1,0,4,1,0,3,2,0]),3);
 const normal=new BufferAttribute(new Float32Array(Array(7).fill([0,0,-1]).flat()),3);
 const b=paneBounds(pos,normal,[0,1,2,1,3,2,4,5,6]);
 for(let i=0;i<7;i++)assert.deepEqual(Array.from(b.slice(4*i,4*i+4)),i<4?[0,1,1,2]:[3,1,4,2]);
});

test('both sides of a street face upwards and UVs remain paired with the vertices',()=>{
 const kit=makeKit(world);
 for(const side of [-1,1])kit.quad('paver',[0,0,0],[1,0,0],[1,0,side],[0,0,side],[0,1,0],[0,0],[1,0],[1,side],[0,side],[1,1,1]);
 const {position:p,uv}=kit.finish().paver;
 for(let i=0;i<p.length;i+=9)assert.ok((p[i+5]-p[i+2])*(p[i+6]-p[i])-(p[i+3]-p[i])*(p[i+8]-p[i+2])>0);
 for(let i=0;i<uv.length/2;i++){
  assert.equal(p[3*i],uv[2*i]);
  assert.equal(p[3*i+2],uv[2*i+1]);
 }
});

test('pedestrians can climb sloping shop approaches and stop at walls and produce stands',()=>{
 let checked=0;
 for(let x=world.bounds.minX;x<=world.bounds.maxX&&checked<16;x++){
  for(let z=world.bounds.minZ;z<=world.bounds.maxZ&&checked<16;z++){
   const v=villageForTile(world,x,z);
   for(const a of v?.homes||[]){
    if(a.assetId!=='sa-shop')continue;
    const f=approach(world,v,a,1);
    if(!f)continue;
    assert.equal(landing(a,1)[1],.5);
    const height=t=>{const q=f.point(t);return walkGround(world,q.x,q.z);};
    let last=height(f.run*f.count+.03);
    for(let t=f.run*f.count-.025;t>-1.45;t-=.05){
     const q=f.point(t),y=height(t);
     assert.ok(!blocksHome(a,q.x,q.z));
     assert.ok(Math.abs(y-last)<.38);
     last=y;
    }
    assert.ok(Math.abs(last-baseHeight(world,a)-.5)<.001);
    for(const q of [f.point(-2),f.point(-1.53,2.1)])assert.ok(blocksHome(a,q.x,q.z));
    checked++;
   }
  }
 }
 assert.ok(checked>=16);
});

test('walk tiles keep the wicket clear and weeds off hard surfaces',async()=>{
 const {villageLife}=await import('../public/village-life.mjs');
 const {circle,makeClaims}=await import('../public/placement.mjs');
 const v=villageForTile(world,-8,-5),life=villageLife(world,v,{walk:true,audit:true});
 const solids=makeClaims(),paving=makeClaims();
 for(const shape of life.obstacles)solids.add('solid',shape);
 for(const c of life.claims)if(['road','pavement','gateway'].includes(c.kind))paving.add('hard',c.shape);
 for(let i=0;i<life.weeds.length;i+=6){
  assert.ok(paving.free(circle(life.weeds[i],life.weeds[i+2],.18),['hard']));
 }
 let open=0;
 for(const c of life.claims){
  if(c.kind!=='gateway'||c.shape.hw!==.75)continue;
  const lot=c.tag,row=v.rows[lot.rowIndex];
  const dx=c.shape.x-v.x,dz=c.shape.z-v.z,u=dx*v.co+dz*v.si;
  const q=v.point(u,v.rowAt(row,u)+lot.side*(row.width/2+lot.fence));
  if(solids.free(circle(q.x,q.z,.28),['solid']))open++;
 }
 assert.ok(open>20);
 assert.ok(life.obstacles.every(shape=>Number.isFinite(shape.x)&&Number.isFinite(shape.z)));
});

test('the market preview faces a real shop from a clear position on the default map',()=>{
 const p=marketArrival(world),v=villageForTile(world,p.tx,p.tz),shop=v.homes.find(a=>a.assetId==='sa-shop');
 assert.equal(p.key,'-8,-5');
 assert.equal(p.y,walkGround(world,p.x,p.z));
 assert.equal(blocksResident(world,p.x,p.z),false);
 assert.equal(p.yaw,Math.atan2(p.x-shop.x,p.z-shop.z));
 assert.equal(marketArrival({...world,id:'other'}),null);
});
