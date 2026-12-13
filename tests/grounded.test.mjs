import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {clockEpoch,setting,readClock,writeClock,withRate,defaultClock,clockRate} from '../world-clock-store.mjs';
import {solarState} from '../public/world-light.mjs';
import {elevation,validatePack,tileMesh} from '../public/world-pack.mjs';
import {nearGroundHeight,fieldAt,surfaceAt,villageForTile,villageRoadType,scenicRoadMask} from '../public/countryside-layout.mjs';
const p=JSON.parse(readFileSync('worlds/temperate-plains/manifest.json','utf8'));
test('administrator clock modes validate and preserve real elapsed time across restart',()=>{const n=Date.UTC(2026,11,11);const c=setting('running','14:00',n,1);assert.equal(solarState(clockEpoch(c,n)).hour,14);assert.equal(solarState(clockEpoch(c,n+3600000)).hour,15);const fast=setting('running','14:00',n);assert.equal(fast.rate,48);assert.equal(solarState(clockEpoch(fast,n+15*60000)).hour,2);assert.equal(solarState(clockEpoch(fast,n+30*60000)).hour,14);const slow=withRate(fast,1,n+15*60000);assert.equal(solarState(clockEpoch(slow,n+15*60000)).hour,2);assert.equal(solarState(clockEpoch(slow,n+75*60000)).hour,3);const d=defaultClock();assert.equal(clockRate(d),48);assert.equal(clockEpoch(d,n+60000)-clockEpoch(d,n),48*60000);assert.throws(()=>setting('running','10:00',n,0));const f=setting('frozen','12:30',n);assert.equal(solarState(clockEpoch(f,n+3600000)).hour,12.5);assert.equal(clockEpoch(setting('real'),n+42),n+42);assert.throws(()=>setting('running','24:00'));assert.throws(()=>clockEpoch({mode:'running'}));});
test('live HTTP clock follows local admin config without server restart, with no public write route',async()=>{const dir=mkdtempSync(join(tmpdir(),'sky-clock-'));const path=join(dir,'clock.json');const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port),SKY_DB:join(dir,'test.sqlite'),SKY_CLOCK:path},stdio:'ignore'});const url=`http://127.0.0.1:${port}/api/clock`;
 try{let ready=false;for(let i=0;i<100;i++){try{ready=(await fetch(url)).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,30));}assert.ok(ready);const first=await(await fetch(url)).json();assert.equal(first.mode,'running');assert.equal(first.rate,48);writeClock(path,setting('frozen','13:00'));const a=await(await fetch(url)).json();assert.equal(a.mode,'frozen');assert.equal(solarState(a.epochMs).hour,13);assert.equal((await(await fetch(url)).json()).epochMs,a.epochMs);assert.equal(readClock(path).mode,'frozen');writeClock(path,setting('running','09:00'));const b=await(await fetch(url)).json();assert.equal(b.mode,'running');assert.ok(solarState(b.epochMs).hour>=9&&solarState(b.epochMs).hour<9.01);assert.equal((await fetch(url,{method:'POST',body:'{}'})).status,404);writeClock(path,setting('real'));const real=await(await fetch(url)).json();assert.equal(real.mode,'real');assert.equal(real.rate,1);}finally{if(child.exitCode===null&&child.signalCode===null){const e=once(child,'exit');child.kill();await e;}rmSync(dir,{recursive:true,force:true});}});
test('optional countryside relief preserves seams, existing edits and map expansion',()=>{const w=validatePack({...p,relief:'countryside'}),q={...w,bounds:{...w.bounds,maxX:w.bounds.maxX+1}};let min=Infinity,max=-Infinity,oldMax=-Infinity;for(let z=-20000;z<20000;z+=300)for(let x=-20000;x<20000;x+=300){const h=elevation(w,x,z);min=Math.min(min,h);max=Math.max(max,h);oldMax=Math.max(oldMax,elevation({...w,relief:'gentle'},x,z));assert.equal(h,elevation(q,x,z));}assert.ok(max>oldMax+30);assert.ok(min<0&&max<350);const edited={...w,edits:[{x:200,z:500,radius:500,delta:12}]};assert.ok(Math.abs(elevation(edited,200,500)-elevation(w,200,500)-12)<1e-7);const a=tileMesh(w,0,0,0),b=tileMesh(w,1,0,0);assert.equal(a.n,96);for(let j=0;j<=a.n;j++){assert.equal(a.positions[(j*(a.n+1)+a.n)*3+1],b.positions[j*(b.n+1)*3+1]);}assert.equal(nearGroundHeight(w,0,0),elevation(w,0,0));});

test('decorative village road classes and procedural field tracks are deterministic',()=>{
 const paved=new Set(),tracks=new Set(),allRoads=new Set(),q=structuredClone(p);q.bounds.maxX+=1;
 let samples=0;
 for(let j=-6;j<=6;j++)for(let i=-6;i<=6;i++){
  const v=villageForTile(p,i,j);if(!v)continue;
  const expected=villageRoadType(p,v);
  for(const row of v.rows)for(const fraction of [.2,.5,.8]){
   const u=row.start+(row.end-row.start)*fraction,{x,z}=v.point(u,v.rowAt(row,u));
   const h=elevation(p,x,z),field=fieldAt(p,x,z),f=surfaceAt(p,x,z,field,h,0,v);
   assert.equal(f.road,1,'curved road center must be fully covered');
   assert.equal(f.roadType,expected,'paved material must win over overlapping field track');
   assert.deepEqual(f,surfaceAt(q,x,z,field,h,0,villageForTile(q,i,j)));
   paved.add(f.roadType);samples++;
  }
 }
 assert.ok(samples>100);
 for(let z=-2500;z<=2500;z+=17)for(let x=-2500;x<=2500;x+=19){
  const h=elevation(p,x,z),f=surfaceAt(p,x,z,fieldAt(p,x,z),h,0,null);if(f.road>.4){allRoads.add(f.roadType);if(scenicRoadMask(p,x,z,h).road===0)tracks.add(f.roadType);}
 }
 assert.deepEqual([...paved].sort(),[0,1/3]);assert.deepEqual([...tracks].sort(),[2/3,1]);assert.deepEqual([...allRoads].sort(),[0,1/3,2/3,1]);
});
