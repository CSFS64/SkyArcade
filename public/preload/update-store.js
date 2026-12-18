'use strict';
/* Shared by the launcher and worker; these entries never contain accounts or API replies. */
self.SkyAssetStore=(()=>{
 const prefix='sky-assets-',stateName='sky-launcher-state-v1',poolName='sky-launcher-content-v1';
 const stateKey=key=>'/preload/.state/'+key;
 const blobKey=hash=>'/preload/.content/'+hash;
 const openState=()=>caches.open(stateName);
 const get=async(cache,key)=>(await cache.match(stateKey(key)))?.json();
 const set=(cache,key,data)=>cache.put(stateKey(key),new Response(JSON.stringify(data)));
 const valid=(r,row)=>r?.headers.get('X-Sky-Digest')===row[4]&&r.headers.get('Content-Length')===String(row[2]);
 async function storage(version){
  const [local,pool,names]=await Promise.all([caches.open(prefix+version),caches.open(poolName),caches.keys()]);
  const older=await Promise.all(names.filter(n=>/^sky-assets-[a-f0-9]{16}$/.test(n)&&n!==prefix+version).map(n=>caches.open(n)));
  async function read(row){
   const [path,,,,hash]=row;
   for(const [cache,key] of [[local,path],[pool,blobKey(hash)],...older.map(cache=>[cache,path])]){
    const result=await cache.match(key);
    if(valid(result,row))return result;
   }
  }
  function write(row,blob,delta=false){
   const [path,,size,type,hash]=row;
   return (delta?pool:local).put(delta?blobKey(hash):path,new Response(blob,{headers:{
    'Content-Type':type,'Content-Length':String(size),'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Sky-Digest':hash}}));
  }
  return {read,write};
 }
 return {openState,get,set,stateKey,storage};
})();
