'use strict';
(()=>{
 const $=name=>document.getElementById('pack'+name);
 const pack=self.SKY_PACK,parts=self.SKY_PARTS;
 let cache,ready=new Set(),busy=false,bytes=0,shared=false;
 const status=(text,error=false)=>{$('Status').textContent=text;$('Status').dataset.error=String(error)};
 function mode(form){
  $('Intro').hidden=$('Actions').hidden=!form;
  $('Code').hidden=!form||!$('Password').textContent;
  $('Retry').hidden=true;meter();
 }
 function meter(){
  $('Progress').value=100*bytes/pack.size;
  $('Count').textContent='本地资源　'+parts.filter(p=>!needed(p).length).length+' / '+parts.length;
  $('Bytes').textContent=(bytes/1048576).toFixed(1)+' / '+(pack.size/1048576).toFixed(1)+' MiB';
 }
 function progress(){
  meter();
  const percent=Math.floor(bytes/pack.size*100);
  status('正在校验本地资源　'+percent+'%');
 }
 function needed(part){
  return pack.files.filter(([path,pos])=>!ready.has(path)&&pos>=part.start&&pos<part.start+part.length);
 }
 function promptUser(message){
  mode(true);
  const missing=parts.filter(p=>needed(p).length);
  if(message)status(message,true);
  else if(bytes)status('还需选择第 '+missing.map(p=>parts.indexOf(p)+1).join('、')+' 份 ZIP 文件。');
  else status(shared?'':'蓝奏云链接待发布。已有资源包可直接检测。');
 }
 async function share(){
  try{
   const r=await fetch('/preload/share.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});
   const {url,code}=await r.json();
   if(!url||new URL(url).protocol!=='https:')return;
   $('Download').href=url;$('Download').removeAttribute('aria-disabled');shared=true;
   if(code)$('Password').textContent=code;
  }catch{}
 }
 async function scan(){
  ready.clear();bytes=0;
  for(const [path,,size,,hash] of pack.files){
   const r=await cache.match(path);
   if(r?.headers.get('X-Sky-Digest')===hash&&Number(r.headers.get('Content-Length'))===size){
    ready.add(path);bytes+=size;
   }
  }
 }
 async function digest(blob){
  const sum=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
 }
 async function importFile(file){
  const full=file.size===pack.size;
  const part=full?{start:0,length:pack.size}:parts.find(p=>p.size===file.size);
  if(!part)throw Error('请选择下载好的 SkyArcade ZIP 文件或完整的 SkyArcade.pak。');
  const rows=needed(part);if(!rows.length)return;
  let blob=file;
  if(!full){
   // Only unpack our exact archives. No arbitrary ZIP paths, code or unbounded input.
   if(await digest(file)!==part.digest)throw Error(part.name+' 文件不完整，请重新下载。');
   const compressed=file.slice(part.offset,part.offset+part.compressed);
   blob=await new Response(compressed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
   if(blob.size!==part.length)throw Error('解压失败，请重新下载 '+part.name);
  }
  for(const [path,pos,size,type,hash] of rows){
   const chunk=blob.slice(pos-part.start,pos-part.start+size);
   if(chunk.size!==size||await digest(chunk)!==hash)throw Error('资源包损坏或版本不匹配，请下载最新版本。');
   await cache.put(path,new Response(chunk,{headers:{'Content-Type':type,'Content-Length':String(size),
     'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Sky-Digest':hash}}));
   ready.add(path);bytes+=size;progress();
  }
 }
 // Remember only explicitly selected files. Never request permission during page load.
 async function handles(write){
  const db=await new Promise((ok,fail)=>{
   const r=indexedDB.open('sky-local-files',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('files');
   r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
  });
  try{
   return await new Promise((ok,fail)=>{
    const tx=db.transaction('files',write?'readwrite':'readonly'),store=tx.objectStore('files');
    if(write)for(const [key,handle] of write)store.put(handle,key);
    const r=store.getAll();tx.oncomplete=()=>ok(r.result);tx.onabort=()=>fail(tx.error);
   });
  }finally{db.close()}
 }
 async function restore(){
  for(const handle of await handles().catch(()=>[])){
   if(bytes===pack.size)break;
   try{
    if(await handle.queryPermission({mode:'read'})!=='granted')continue;
    const file=await handle.getFile();
    mode(false);progress();await importFile(file);
   }catch(e){if(e.name==='QuotaExceededError')throw e}
  }
 }
 async function launch(){
  mode(false);status('资源已就绪，正在启动…');
  for(const media of document.querySelectorAll('video[data-src],audio[data-src]'))media.src=media.dataset.src;
  try{await import('/main.mjs')}catch(e){
   console.error(e);status('游戏启动失败，请刷新重试。',true);
   $('Retry').hidden=false;$('Retry').onclick=()=>location.reload();
  }
 }
 async function check(files=[],selected=[]){
  if(busy)return;
  busy=true;mode(false);status('正在检测本地资源…');
  try{
   if(!pack||!parts||!navigator.serviceWorker||!self.caches||!crypto.subtle)throw Error('请使用最新版 Edge 或 Chrome，并允许保存网站数据。');
   if(!cache){
    await navigator.serviceWorker.register('/sky-assets.js',{scope:'/',updateViaCache:'none'});
    for(let i=0;i<150&&!navigator.serviceWorker.controller;i++)await new Promise(r=>setTimeout(r,100));
    if(!navigator.serviceWorker.controller)throw Error('未能启用本地缓存，请刷新页面。');
    cache=await caches.open('sky-assets-'+pack.version);
   }
   await scan();
   if(files.length){
    mode(false);progress();
    const saved=[];
    for(const [i,file] of files.entries()){
     await importFile(file);
     if(selected[i])saved.push([file.size,selected[i]]);
    }
    if(saved.length)await handles(saved).catch(()=>{});
   }else if(bytes<pack.size)await restore();
   if(bytes===pack.size){void launch();return}
   if(!shared){void notices();await share()}
   promptUser();
  }catch(e){
   console.error(e);
   const message=e.name==='QuotaExceededError'?'浏览器空间不足，请释放空间后重新检测。':
    e.name==='Error'?e.message:'无法读取文件，请确认下载完成后重新选择。';
   if(cache)promptUser(message);
   else{status(message,true);$('Retry').hidden=false}
  }finally{busy=false}
 }
 function clock(){
  $('Clock').textContent=new Date().toLocaleTimeString('zh-CN',{timeZone:'Asia/Hong_Kong',hour:'2-digit',minute:'2-digit',hour12:false});
 }
 clock();
 const timer=setInterval(()=>{if($('Clock'))clock();else clearInterval(timer)},15000);
 $('Copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('Password').textContent);$('Copy').textContent='已复制'}
  catch{const selection=getSelection();selection.selectAllChildren($('Password'));$('Copy').textContent='请手动复制'}
  setTimeout(()=>{if($('Copy'))$('Copy').textContent='复制密码'},2200);
 };
 $('Close').onclick=()=>$('Detail').close();
 async function notices(){
  try{
   const r=await fetch('/preload/notices.json',{cache:'no-store'});
   const list=await r.json();if(!Array.isArray(list)||!$('Stories'))return;
   $('Stories').replaceChildren();
   for(const [i,item] of list.slice(0,2).entries()){
    if(!item?.title||!item?.text)continue;
    const card=document.createElement('button');card.type='button';
    const pic=document.createElement('img');pic.src='/preload/notice-'+(i+1)+'.webp';pic.alt='';
    pic.onerror=()=>pic.hidden=true;
    const title=document.createElement('strong'),summary=document.createElement('span');
    title.textContent=item.title;summary.textContent=item.summary||'';
    card.append(pic,title,summary);
    card.onclick=()=>{
     $('Title').textContent=item.title;$('Text').textContent=item.text;$('Detail').showModal();
    };
    $('Stories').append(card);
   }
   $('News').hidden=!$('Stories').children.length;
  }catch{}
 }
 $('Download').setAttribute('aria-disabled','true');
 $('Retry').onclick=()=>check();
 $('Files').onchange=()=>{
  const files=Array.from($('Files').files);$('Files').value='';if(files.length)void check(files);
 };
 $('Detect').onclick=async()=>{
  if(busy)return;
  // A second tab may have finished importing since this page opened.
  busy=true;
  try{
   await scan();
   if(bytes===pack.size){void launch();return}
  }catch{status('无法读取本地缓存，请刷新重试。',true);return}
  finally{busy=false}
  status('请选择已下载的 ZIP 文件，可一次选中多份。');
  if(!window.showOpenFilePicker){$('Files').click();return}
  try{
   const list=await showOpenFilePicker({multiple:true,startIn:'downloads',
    types:[{description:'SkyArcade 资源包',accept:{'application/zip':['.zip'],'application/octet-stream':['.pak']}}]});
   await check(await Promise.all(list.map(h=>h.getFile())),list);
  }catch(e){
   if(e.name==='AbortError'){promptUser();return}
   status('请选择资源包所在的位置。');
   $('Retry').textContent='手动选择文件';$('Retry').hidden=false;
   $('Retry').onclick=()=>$('Files').click();
  }
 };
 void check();
})();
