import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeArt,SURFACE_MASK_SIZE} from '../public/assets/landscape-art.js';
import {surfaceAt,fieldAt,villageForTile,nearGroundHeight} from '../public/countryside-layout.mjs';
import {elevation,vegetation,tileMesh} from '../public/world-pack.mjs';
const p=JSON.parse(readFileSync('worlds/temperate-plains/manifest.json','utf8'));
const at=(a,i,j)=>a.mask.subarray((j*a.maskSize+i)*4,(j*a.maskSize+i)*4+4);
test('material weight textures have four useful channels and seamless edges',()=>{
 const a=makeArt(p,-1,0,2),b=makeArt(p,0,0,1),c=makeArt(p,-1,1,2),n=SURFACE_MASK_SIZE;
 assert.equal(a.mask.length,n*n*4);assert.equal(a.maskSize,n);
 for(let i=0;i<n;i++){assert.deepEqual(at(a,n-1,i),at(b,0,i));assert.deepEqual(at(a,i,0),at(c,i,n-1));}
 for(let k=0;k<4;k++){let min=255,max=0;for(let i=k;i<a.mask.length;i+=4){min=Math.min(min,a.mask[i]);max=Math.max(max,a.mask[i]);}assert.ok(max-min>30,`mask channel ${k}: ${min}..${max}`);}
});
test('new surface masks remain identical after map extension, and road cores have verges',()=>{
 const q=structuredClone(p);q.bounds.maxX+=7;q.version++;
 assert.deepEqual(makeArt(p,1,0,2).mask,makeArt(q,1,0,2).mask);
 let seen=0;for(let z=1000;z<4000;z+=11)for(let x=1000;x<4000;x+=13){const v=villageForTile(p,Math.floor(x/p.tileSize),Math.floor(z/p.tileSize));const a=surfaceAt(p,x,z,fieldAt(p,x,z),elevation(p,x,z),vegetation(p,x,z),v);assert.ok(a.road<=a.verge&&a.verge<=1);if(a.road>.3)seen++;}assert.ok(seen>0);
});
test('local groundcover uses the actual triangulated near terrain surface',()=>{
 for(const relief of ['rolling','gentle']){const q={...p,relief},t=tileMesh(q,-1,1,0),step=q.tileSize/t.n;for(const [i,j,u,v] of [[1,3,.2,.3],[15,7,.8,.6]]){const a=(j*(t.n+1)+i)*3,b=a+(t.n+1)*3,c=a+3,d=b+3;const want=u+v<=1?t.positions[a+1]+u*(t.positions[c+1]-t.positions[a+1])+v*(t.positions[b+1]-t.positions[a+1]):t.positions[d+1]+(1-u)*(t.positions[b+1]-t.positions[d+1])+(1-v)*(t.positions[c+1]-t.positions[d+1]);assert.ok(Math.abs(nearGroundHeight(q,-q.tileSize+(i+u)*step,q.tileSize+(j+v)*step)-want)<1e-7);}}
});
