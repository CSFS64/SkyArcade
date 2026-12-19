import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,writeFileSync,unlinkSync,utimesSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {maintenanceWindow,MAINTENANCE_GRACE} from '../maintenance-window.mjs';
import {maintenanceMinute} from '../public/mission-ui.mjs';

test('one persistent five-minute window, repeated touch cannot shift it, cancel prevents old kick',()=>{
 const d=mkdtempSync(join(tmpdir(),'sky-maintenance-clock-')),file=join(d,'flag'),dbfile=join(d,'state.sqlite');
 let db=new DatabaseSync(dbfile),now=10000,calls=[];
 const args={file,now:()=>now},expire=p=>calls.push(p);
 try{
  let window=maintenanceWindow({db,...args});
  assert.equal(window.poll(expire).status,'online');
  window.note('active','first');
  writeFileSync(file,'');
  const a=window.poll(expire,true);
  assert.equal(a.deadline-now,MAINTENANCE_GRACE);assert.equal(maintenanceMinute(a),5);
  now+=60_000;utimesSync(file,new Date(),new Date());
  assert.equal(window.poll(expire,true).deadline,a.deadline);
  assert.equal(maintenanceMinute(window.poll(expire)),4);
  db.close();db=new DatabaseSync(dbfile);window=maintenanceWindow({db,...args});
  assert.equal(window.poll(expire,true).deadline,a.deadline);
  now=a.deadline;unlinkSync(file);
  assert.equal(window.poll(expire).status,'online');assert.deepEqual(calls,[]);
  now+=500;writeFileSync(file,'');
  const b=window.poll(expire,true);assert.equal(b.deadline-now,300_000);
  window.note('next','second');window.poll(expire);
  now=b.deadline;window.poll(expire);window.poll(expire);
  assert.deepEqual(calls,[[['next','second']]]);assert.equal(maintenanceMinute(window.poll(expire)),0);
 }finally{db.close();rmSync(d,{recursive:true,force:true});}
});
