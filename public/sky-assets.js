// Verified local storage for heavy assets only. Never handle HTML, tokens, game APIs or WSS.
importScripts('/preload/catalog.js');
const name='sky-assets-'+SKY_PACK.version;
const index=new Map(SKY_PACK.files.map(row=>[row[0],row]));
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url);
 if(url.origin!==self.location.origin||!['GET','HEAD'].includes(req.method)||!index.has(url.pathname))return;
 e.respondWith(local(req,url.pathname).catch(()=>null).then(r=>r||new Response(null,{status:404})));
});
async function local(req,path){
 const cache=await caches.open(name);
 const file=await cache.match(path);
 if(!file||file.headers.get('X-Sky-Digest')!==index.get(path)[4])return;
 const headers=new Headers(file.headers);
 if(req.method==='HEAD')return new Response(null,{headers});
 const range=req.headers.get('Range');
 if(!range)return file;
 const n=index.get(path)[2],m=/^bytes=(\d*)-(\d*)$/i.exec(range.trim());
 if(!m||(!m[1]&&!m[2]))return;
 const a=m[1]?Number(m[1]):Math.max(0,n-Number(m[2]));
 const b=m[1]&&m[2]?Math.min(n-1,Number(m[2])):n-1;
 if(a>b||a>=n)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+n}});
 headers.set('Content-Length',String(b-a+1));
 headers.set('Content-Range','bytes '+a+'-'+b+'/'+n);
 const data=await file.blob();
 return new Response(data.slice(a,b+1),{status:206,headers});
}
