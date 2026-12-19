// Verified local storage for heavy assets only. Never handle HTML, tokens, game APIs or WSS.
importScripts('/preload/catalog.js','/preload/update-store.js');
const db=SkyAssetStore.openState();
const indexes=new Map();
const inUse=new Map();
const current=SKY_PACK.version;
function descriptor(pack){
 if(!indexes.has(pack.version)){
  indexes.set(pack.version,{index:new Map(pack.files.map(row=>[row[0],row])),storage:SkyAssetStore.storage(pack.version)});
 }
 return indexes.get(pack.version);
}
const currentPack=descriptor(SKY_PACK);
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 await self.clients.claim();
 const state=await db,live=new Set((await self.clients.matchAll({includeUncontrolled:true,type:'all'})).map(c=>c.id));
 const path='/preload/.state/client/';
 for(const entry of await state.keys()){
  const route=new URL(entry.url).pathname;
  if(route.startsWith(path)&&!live.has(route.slice(path.length)))await state.delete(entry);
 }
})()));
self.addEventListener('message',e=>{
 const {type,version}=e.data||{},port=e.ports[0],client=e.source?.id;
 if(type!=='sky-assets:pin'||!port||!client)return;
 e.waitUntil((async()=>{
  if(version!==current){port.postMessage(false);return}
  const state=await db;
  // Bind this tab to its verified manifest, even if the worker goes idle or a new release installs.
  await SkyAssetStore.set(state,'client/'+client,SKY_PACK);
  inUse.set(client,Promise.resolve(currentPack));
  port.postMessage(true);
 })().catch(()=>port.postMessage(false)));
});
async function manifest(id){
 if(!id)return currentPack;
 if(!inUse.has(id))inUse.set(id,(async()=>{
  const state=await db,pinned=await SkyAssetStore.get(state,'client/'+id);
  if(pinned?.files)return descriptor(pinned);
  const installed=await SkyAssetStore.get(state,'installed');
  const previous=installed?.version!==current&&installed?.version?
   await SkyAssetStore.get(state,'pack/'+installed.version):null;
  return previous?.files?descriptor(previous):currentPack;
 })().catch(()=>currentPack));
 return inUse.get(id);
}
const protectedPath=path=>path.startsWith('/assets/')||path.startsWith('/vendor/')||path.startsWith('/menu-media/')||
 path==='/fdm/jsbsim.mjs'||path==='/fdm/jsbsim.wasm';
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url);
 if(url.origin!==self.location.origin||!['GET','HEAD'].includes(req.method)||!protectedPath(url.pathname))return;
 e.respondWith(local(req,url.pathname,e.clientId).catch(()=>null).then(r=>r||new Response(null,{status:404})));
});
async function local(req,path,id){
 const {index,storage}=await manifest(id),row=index.get(path);
 if(!row)return;
 const file=await (await storage).read(row);
 if(!file)return;
 const headers=new Headers(file.headers);
 headers.set('Content-Type',row[3]);
 if(req.method==='HEAD')return new Response(null,{headers});
 const range=req.headers.get('Range');
 if(!range)return new Response(file.body,{headers});
 const n=row[2],m=/^bytes=(\d*)-(\d*)$/i.exec(range.trim());
 if(!m||(!m[1]&&!m[2]))return;
 const a=m[1]?Number(m[1]):Math.max(0,n-Number(m[2]));
 const b=m[1]&&m[2]?Math.min(n-1,Number(m[2])):n-1;
 if(a>b||a>=n||!Number.isSafeInteger(a)||!Number.isSafeInteger(b))return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+n}});
 headers.set('Content-Length',String(b-a+1));
 headers.set('Content-Range','bytes '+a+'-'+b+'/'+n);
 return new Response(byteRange(file.body,a,b),{status:206,headers});
}
// Cache Storage responses are streamed. Do not buffer an entire video for a small Range read.
function byteRange(body,start,end){
 const reader=body.getReader();let offset=0;
 return new ReadableStream({
  async pull(out){
   try{
    while(true){
     const {value,done}=await reader.read();
     if(done){out.close();return}
     const first=offset;offset+=value.byteLength;
     if(offset<=start)continue;
     const selected=value.subarray(Math.max(0,start-first),Math.min(value.byteLength,end-first+1));
     if(selected.byteLength)out.enqueue(selected);
     if(offset>end){out.close();void reader.cancel().catch(()=>{})}
     return;
    }
   }catch(error){out.error(error)}
  },
  cancel(){return reader.cancel()},
 });
}
