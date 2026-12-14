// One scene index per server, off the HTTP and simulation event loop.
import {isMainThread,Worker,workerData,parentPort} from 'node:worker_threads';

if(!isMainThread){
 const {makeSceneryContact}=await import('./scenery-contact.mjs');
 const contact=await makeSceneryContact(workerData);
 parentPort.on('message',({id,from,to,cars,warm})=>{
  try{
   if(warm)contact.warm(from);
   else parentPort.postMessage({id,hit:contact(from,to,cars)});
  }catch(error){parentPort.postMessage({id,error:error.message});}
 });
}
export function contactWorker(world){
 let worker,serial=0;
 const pending=new Map();
 function start(){
  if(worker)return worker;
  const w=new Worker(new URL(import.meta.url),{workerData:world});
  worker=w;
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
  warm(from){start().postMessage({warm:true,from});},
  step(from,to,cars){
   const id=++serial,w=start();
   return new Promise((resolve,reject)=>{
    pending.set(id,{resolve,reject});w.postMessage({id,from,to,cars});
   });
  },
  stop(){const w=worker;worker=null;w?.terminate();pending.clear();}
 };
}
