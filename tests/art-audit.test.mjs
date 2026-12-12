import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {auditAssets,checkJpeg,requiredFiles} from '../scripts/check-art.mjs';
test('asset check refuses empty or non-JPEG files',()=>{
 assert.throws(()=>checkJpeg(Buffer.from('not jpeg')));
 const b=Buffer.alloc(20);b.set([255,216,255],0);b.set([255,217],18);checkJpeg(b);
});
test('asset check reports missing required and optional files independently',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'sky-art-audit-'));
 try{
  const report=await auditAssets(dir);assert.equal(report.pass,false);assert.ok(report.entries.some(e=>e.optional&&!e.ok));assert.equal(report.entries.filter(e=>!e.optional).length,requiredFiles.length);assert.equal(new Set(requiredFiles.map(e=>e.path)).size,requiredFiles.length);
  await mkdir(join(dir,'surfaces'));await writeFile(join(dir,'surfaces/asphalt.jpg'),Buffer.from('invalid'));
  const next=await auditAssets(dir);assert.match(next.entries.find(e=>e.path==='surfaces/asphalt.jpg').error,/JPEG/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
