import {mapBounds,mapWorld,mapColor,mapTile,makeAerialTile,OVERVIEW_SIZE} from './ground-map.mjs';

let world=null,tiles=[],index=0,generation=0,overview=null,preview=null,timer=null,active=false,initializing=false;
const PREVIEW_SIZE=384,CACHE='sky-ground-preview-v1';
const build=/^\/_ground\/([a-f0-9]{24})\//.exec(new URL(import.meta.url).pathname)?.[1];
function previewKey(w){
 return build&&/^[a-f0-9]{64}$/.test(w.revision)?'/_ground-preview/'+build+'/'+w.revision:null;
}
async function cacheRead(key){
 try{
  if(!key||!self.caches)return null;
  const found=await (await caches.open(CACHE)).match(key);
  if(!found)return null;
  const data=new Uint8ClampedArray(await found.arrayBuffer());
  return data.length===PREVIEW_SIZE*PREVIEW_SIZE*4?data:null;
 }catch{return null;}
}
async function cacheWrite(key,data){
 try{
  const cache=await caches.open(CACHE);
  await cache.put(key,new Response(data,{headers:{'Content-Type':'application/octet-stream'}}));
  for(const req of await cache.keys())if(new URL(req.url).pathname!==key)await cache.delete(req);
 }catch{} // Storage is optional; rendering works without it.
}
function overviewRows(job,count){
 const {w,b,n,data}=job;
 for(let y=job.row,end=Math.min(n,job.row+count);y<end;y++,job.row++)for(let x=0;x<n;x++){const p=mapWorld(b,x+.5,y+.5,n,n),c=mapColor(w,p.x,p.z),i=(y*n+x)*4;data[i]=c[0];data[i+1]=c[1];data[i+2]=c[2];data[i+3]=255;}
}
function makeOverview(w,n){return {w,b:mapBounds(w),n,row:0,data:new Uint8ClampedArray(n*n*4)};}
function publish(job){self.postMessage({kind:'raster',width:job.n,height:job.n,data:job.data},[job.data.buffer]);}
function schedule(){
 if(!active||initializing||timer!==null||!world||(!preview&&!overview&&index>=tiles.length))return;
 const g=generation;timer=setTimeout(()=>{timer=null;nextBatch(g);},0);
}
function nextBatch(g){
 if(g!==generation||!active||initializing)return;
 try{
  // Yield between batches so a hidden map can stop work without dropping any tiles.
  if(preview){
   overviewRows(preview,24);
   if(preview.row===preview.n){
    const key=previewKey(world);
    if(key)void cacheWrite(key,preview.data.slice());
    publish(preview);preview=null;
   }
  }else{
   if(overview){overviewRows(overview,24);if(overview.row===overview.n){publish(overview);overview=null;}}
   const batch=[];for(let n=0;n<6&&index<tiles.length;n++,index++){const [x,z]=tiles[index];batch.push(mapTile(world,x,z));}
   if(batch.length)self.postMessage({kind:'tiles',tiles:batch});
  }
  if(preview||overview||index<tiles.length)schedule();else self.postMessage({kind:'done'});
 }catch(e){self.postMessage({kind:'error',message:String(e.message||e)});}
}
async function init(m){
 world=m.world;const g=++generation;active=m.active!==false;initializing=true;
 if(timer!==null)clearTimeout(timer);timer=null;preview=null;
 overview=makeOverview(world,m.compact?768:OVERVIEW_SIZE);tiles=[];index=0;
 if(!m.compact&&world.generator==='fictional-rolling-v1')for(let z=world.bounds.minZ;z<=world.bounds.maxZ;z++)for(let x=world.bounds.minX;x<=world.bounds.maxX;x++)tiles.push([x,z]);
 const key=previewKey(world);
 // Give disk a short head start, but never let a blocked cache stall the map.
 let wait;const data=key?await Promise.race([cacheRead(key),new Promise(resolve=>{wait=setTimeout(()=>resolve(null),120);})]):null;
 clearTimeout(wait);if(g!==generation)return;
 if(data)publish({data,n:PREVIEW_SIZE});else preview=makeOverview(world,PREVIEW_SIZE);
 initializing=false;schedule();
}
self.onmessage=({data:m})=>{
 try{
  if(m.kind==='activity'){active=m.active===true;schedule();}
  else if(m.kind==='init')void init(m).catch(e=>self.postMessage({kind:'error',message:String(e.message||e)}));
  else if(m.kind==='detail'&&world){
   // Only one request can be in flight; a pending one finishes so callers never deadlock on pause.
   const {tx,tz,size}=m,geometry=mapTile(world,tx,tz),a=makeAerialTile(world,tx,tz,size);
   self.postMessage({kind:'detail',tx,tz,size:a.size,data:a.data,geometry},[a.data.buffer]);
  }
 }catch(e){self.postMessage({kind:m.kind==='detail'?'detail-error':'error',tx:m.tx,tz:m.tz,size:m.size,message:String(e.message||e)});}
};
