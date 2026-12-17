// One scene index per server, off the HTTP and simulation event loop.
import {isMainThread,Worker,workerData,parentPort} from 'node:worker_threads';

if(!isMainThread){
 const {makeSceneryContact}=await import('./scenery-contact.mjs');
 const contact=await makeSceneryContact(workerData);
 parentPort.on('message',({id,from,to,cars,warm,env,damage,pointRay})=>{
  try{
   if(damage)contact.setDamage(damage);
   else if(warm)contact.warm(from);
   else if(env)parentPort.postMessage({id,hit:contact.environment(env)});
   else parentPort.postMessage({id,hit:contact(from,to,cars,pointRay)});
  }catch(error){parentPort.postMessage({id,error:error.message});}
 });
}
export function contactWorker(world){
 let worker,serial=0,damage=[];
 const pending=new Map();
 function start(){
  if(worker)return worker;
  const w=new Worker(new URL(import.meta.url),{workerData:world});
  worker=w;
  if(damage.length)w.postMessage({damage});
  w.on('message',({id,hit,error})=>{
   if(!id){if(error)console.warn('Scenery prepare:',error);return;}
   const job=pending.get(id);
   if(job){pending.delete(id);if(error)job.reject(Error(error));else job.resolve(hit);}
  });
  function failed(error){
   if(worker!==w)return;
   worker=null;
   for(const job of pending.values())job.reject(error);
   pending.clear();console.error('Scenery physics:',error.message);
  }
  w.on('error',failed);w.on('exit',()=>failed(Error('Contact worker stopped')));
  return w;
 }
 return {
  setDamage(list){damage=list;worker?.postMessage({damage});},
  warm(from){start().postMessage({warm:true,from});},
  step(from,to,cars,pointRay=false){
   const id=++serial,w=start();
   return new Promise((resolve,reject)=>{
    pending.set(id,{resolve,reject});w.postMessage({id,from,to,cars,pointRay});
   });
  },
  environment(point){
   const id=++serial,w=start();
   return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});w.postMessage({id,env:point});});
  },
  stop(){const w=worker;worker=null;w?.terminate();pending.clear();}
 };
}
