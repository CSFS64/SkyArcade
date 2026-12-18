'use strict';
(()=>{
 const el=id=>document.getElementById('resource'+id),stage=t=>el('Stage').textContent=t;
 const mb=n=>(n/1048576).toFixed(1);
 const pack=self.SKY_PACK;
 let mirror='',received=0,verified=0,totalRead=0,lastRead=0,last=0;
 function draw(){
  const pct=verified===pack.size?100:Math.min(99,Math.floor(received*100/pack.size));
  el('Percent').textContent=pct+'%';el('Bar').value=pct;
  el('Bytes').textContent=mb(received)+' / '+mb(pack.size)+' MiB';
  const now=performance.now();
  if(now-last>750){
   el('Speed').textContent=mb((totalRead-lastRead)*1000/(now-last))+' MiB/s';
   lastRead=totalRead;last=now;
  }
 }
 async function download(cache,row,url){
  const [path,offset,size,type,digest]=row;
  const controller=new AbortController();
  let count=0,timer;
  const watchdog=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),url?15000:45000)};
  try{
   watchdog();
   const headers=url?{Range:'bytes='+offset+'-'+(offset+size-1)}:{};
   const r=await fetch(url||path,{headers,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal});
   if(r.status!==(url?206:200))throw Error('资源请求失败 '+r.status);
   const data=new Uint8Array(size),reader=r.body.getReader();
   for(;;){
    const {done,value}=await reader.read();if(done)break;
    watchdog();data.set(value,count);count+=value.length;received+=value.length;totalRead+=value.length;
   }
   clearTimeout(timer);
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
   if(count!==size||hash!==digest)throw Error('资源校验失败');
   await cache.put(path,new Response(data,{headers:{'Content-Type':type,'Content-Length':String(size),
    'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Sky-Digest':digest}}));
   verified+=size;
  }catch(e){received-=count;controller.abort();throw e}finally{clearTimeout(timer)}
 }
 async function prepare(){
  const cache=await caches.open('sky-assets-'+pack.version);
  const queue=[];
  for(const row of pack.files){
   const file=await cache.match(row[0]);
   if(file?.headers.get('X-Sky-Digest')===row[4])verified+=row[2];
   else queue.push(row);
  }
  received=verified;draw();
  if(!queue.length)return;
  const space=await navigator.storage?.estimate?.();
  if(space&&space.quota-space.usage<pack.size-verified)throw new DOMException('空间不足','QuotaExceededError');
  stage(verified?'正在继续下载并校验…':'首次下载游戏资源，完成后自动保存');
  try{mirror=(await (await fetch('/preload/source.json',{signal:AbortSignal.timeout(4000)})).json()).url||''}catch{mirror=''}
  let failure;
  async function worker(){
   while(!failure&&queue.length){
    const row=queue.shift();
    for(let attempt=0;;attempt++){
     const url=mirror;
     try{await download(cache,row,url);break}catch(e){
      if(e.name==='QuotaExceededError'||attempt>=3){failure=e;return}
      if(url)mirror='';
      else await new Promise(resolve=>setTimeout(resolve,600*(attempt+1)));
     }
    }
   }
  }
  const interval=setInterval(draw,150);
  try{await Promise.all(Array.from({length:5},worker))}finally{clearInterval(interval);draw()}
  if(failure)throw failure;
 }
 async function start(){
  el('Recovery').hidden=true;stage('正在检查本地资源…');
  verified=received=lastRead=totalRead=0;last=performance.now();
  try{
   if(!pack||!navigator.serviceWorker||!self.caches||!crypto.subtle)throw Error('请使用支持本地缓存的浏览器并允许网站存储');
   await navigator.serviceWorker.register('/sky-assets.js',{scope:'/',updateViaCache:'none'});
   for(let i=0;i<150&&!navigator.serviceWorker.controller;i++)await new Promise(r=>setTimeout(r,100));
   if(!navigator.serviceWorker.controller)throw Error('未能启用资源缓存，请刷新重试');
   if(navigator.locks)await navigator.locks.request('sky-assets',prepare);else await prepare();
   stage('资源已就绪，正在启动…');el('Speed').textContent='';
   for(const media of document.querySelectorAll('video[data-src],audio[data-src]'))media.src=media.dataset.src;
   el('Retry').onclick=()=>location.reload();
   await import('/main.mjs');
  }catch(e){
   console.error(e);el('Speed').textContent='';
   stage(e.name==='QuotaExceededError'?'浏览器空间不足，请释放空间后继续':e.name==='Error'?e.message:'加载中断，已保存校验通过的资源');
   el('Recovery').hidden=false;
  }
 }
 el('Retry').onclick=start;void start();
})();
