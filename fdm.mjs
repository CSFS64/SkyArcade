import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
export class CivilianFDM {
 constructor(python=process.env.SKY_PYTHON || (process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python')){this.python=python;this.pending=new Map();this.seq=0;}
 start(){if(this.child)return;const p=spawn(resolve(this.python),['-u','scripts/civilian_fdm.py'],{stdio:['pipe','pipe','pipe']});this.child=p;p.stderr.on('data',b=>process.stderr.write(b));p.stdin.on('error',()=>{});const lines=createInterface({input:p.stdout});lines.on('line',line=>{if(!line.startsWith('SKY_FDM '))return;try{const msg=JSON.parse(line.slice(8)),q=this.pending.get(msg.request);if(!q)return;clearTimeout(q.timer);this.pending.delete(msg.request);msg.ok?q.resolve(msg.result):q.reject(Error(msg.error));}catch(e){console.error(e.message);}});const fail=e=>{if(this.child!==p)return;this.child=null;for(const q of this.pending.values()){clearTimeout(q.timer);q.reject(Error(String(e)));}this.pending.clear();};p.on('error',fail);p.on('exit',(code)=>fail('JSBSim worker stopped: '+code));}
 call(message){this.start();const request=++this.seq;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(request);reject(Error('JSBSim worker timeout'));},15000);this.pending.set(request,{resolve,reject,timer});this.child.stdin.write(JSON.stringify({...message,request})+'\n');});}
 stop(){this.child?.kill();}
}
