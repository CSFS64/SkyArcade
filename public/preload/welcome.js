'use strict';
(()=>{
 const $=name=>document.getElementById('pack'+name);
 let serverState='checking',statusRead=false;
 async function pollServer(){
  const badge=$('Server'),label=$('ServerStatus');
  if(!badge||!label||document.hidden||statusRead)return;
  statusRead=true;
  try{
   const response=await fetch('/api/server-status',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(5000)});
   if(!response.ok)throw Error('status');
   const state=(await response.json()).status;
   if(!['online','maintenance'].includes(state))throw Error('status');
   serverState=state;
  }catch{serverState='offline'}
  finally{
   statusRead=false;badge.dataset.state=serverState;
   const text={online:'服务器在线',maintenance:'服务器维护中',offline:'服务器暂不可达'}[serverState];
   if(label.textContent!==text)label.textContent=text;
  }
 }
 const statusTimer=setInterval(()=>{
  if(!$('Server')||document.getElementById('resourceGate')?.hidden)clearInterval(statusTimer);
  else void pollServer();
 },15000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!document.getElementById('resourceGate')?.hidden)void pollServer()});
 void pollServer();
 const restriction=(title,copy)=>{
  document.getElementById('resourceGate').dataset.compatibility='blocked';
  $('CompatibilityTitle').textContent=title;
  $('CompatibilityText').textContent=copy;
  $('Compatibility').hidden=false;
 };
 if(document.documentElement.dataset.skyDevice==='mobile'){
  restriction('暂不支持手机或平板游玩','请在电脑上使用最新版 Edge 或 Chrome 打开游戏。本设备不会下载游戏资源。');
  return;
 }
 if(!navigator.serviceWorker||!self.caches||!self.crypto?.subtle){
  restriction('当前浏览器不受支持','请使用最新版 Edge 或 Chrome，并允许保存网站数据。');
  return;
 }
 const pack=self.SKY_PACK,parts=self.SKY_PARTS;
 const release=document.querySelector('meta[name="sky-client-release"]')?.content;
 const store=self.SkyAssetStore;
 let assets,state,registration,installed,ready=new Set(),busy=false,bytes=0,shared=false,hasUpdate=false,usedDelta=false;
 let started=false;
 const mib=n=>(n/1048576).toFixed(n<1048576?2:1)+' MiB';
 function updateTitle(title,copy){
  $('Update').hidden=false;$('UpdateTitle').textContent=title;$('UpdateText').textContent=copy;
 }
 function retry(text,fn=()=>check()){$('Retry').textContent=text;$('Retry').onclick=fn;$('Retry').hidden=false}

 const status=(text,error=false)=>{$('Status').textContent=text;$('Status').dataset.error=String(error)};
 function mode(form){
  $('Intro').hidden=$('Actions').hidden=!form;
  $('Code').hidden=!form||!$('Password').textContent;
  $('Retry').hidden=true;$('Continue').hidden=true;meter();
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
  else if(hasUpdate)status('这次尚未提供可在线下载的完整增量。请选中仍缺的第 '+missing.map(p=>parts.indexOf(p)+1).join('、')+' 份 ZIP，保留其余本地资源。');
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
  for(let i=0;i<pack.files.length;i+=24){
   await Promise.all(pack.files.slice(i,i+24).map(async(row)=>{
    if(await assets.read(row)){ready.add(row[0]);bytes+=row[2]}
   }));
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
  for(const row of rows){
   const [path,pos,size,,hash]=row;
   const chunk=blob.slice(pos-part.start,pos-part.start+size);
   if(chunk.size!==size||await digest(chunk)!==hash)throw Error('资源包损坏或版本不匹配，请下载最新版本。');
   await assets.write(row,chunk);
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
 async function pin(){
  // The previous controller may still be active in another tab; don't launch against mismatched assets.
  const deadline=performance.now()+10000;let attempted;
  while(performance.now()<deadline){
   const c=navigator.serviceWorker.controller;
   if(c&&c!==attempted){
    attempted=c;
    const accepted=await new Promise(resolve=>{
     const channel=new MessageChannel();
     const timer=setTimeout(()=>{channel.port1.close();resolve(false)},750);
     channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data===true)};
     try{c.postMessage({type:'sky-assets:pin',version:pack.version},[channel.port2])}catch{
      clearTimeout(timer);channel.port1.close();resolve(false);
     }
    });
    if(accepted&&navigator.serviceWorker.controller===c)return;
    void registration.update().catch(()=>{});
   }
   await new Promise(r=>setTimeout(r,100));
  }
  throw Error('更新组件未就绪，请刷新后重试。旧资源已保留。');
 }
 async function downloadMissing(){
  const rows=pack.files.filter(row=>!ready.has(row[0]));
  if(!rows.length)return false;
  const base='/preload/delta/'+pack.version+'/';
  const reply=await fetch(base+'manifest.json',{cache:'no-store',signal:AbortSignal.timeout(6500)});
  if(reply.status===404)return false;
  if(!reply.ok)throw Error('无法检查增量更新，请重试。');
  const info=await reply.json();
  if(info.version!==pack.version||!Array.isArray(info.digests))throw Error('更新版本已变，请刷新游戏。');
  const listed=new Set(info.digests);
  if(!rows.every(row=>listed.has(row[4])))return false;
  const total=rows.reduce((sum,row)=>sum+row[2],0);
  const startBytes=bytes;
  mode(false);usedDelta=true;
  updateTitle('更新飞行资源','仅下载本机缺少或已变更的文件。旧版本会保留。');
  const meterDelta=n=>{
   $('Progress').value=100*n/Math.max(1,total);
   $('Count').textContent='客户端下载增量';
   $('Bytes').textContent=mib(n)+' / '+mib(total);
   status('正在下载和校验更新　'+Math.floor(100*n/Math.max(1,total))+'%');
  };
  meterDelta(0);
  for(const row of rows){
   const [path,,size,,hash]=row;
   const response=await fetch(base+hash,{redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(300000)});
   if(!response.ok||Number(response.headers.get('Content-Length'))!==size||!response.body)throw Error('增量下载未完成，请重试。已校验的文件会保留。');
   const reader=response.body.getReader(),chunks=[];let length=0;
   while(true){
    const {done,value}=await reader.read();if(done)break;
    length+=value.byteLength;
    if(length>size){await reader.cancel();throw Error('增量文件大小不正确，请重试。')}
    chunks.push(value);meterDelta(bytes-startBytes+length);
   }
   const blob=new Blob(chunks);
   if(length!==size||await digest(blob)!==hash)throw Error('增量文件未通过完整性校验，请重试。旧资源未被替换。');
   await assets.write(row,blob,true);ready.add(path);bytes+=size;
  }
  return true;
 }
 async function launch(){
  if(started)return;
  if(serverState==='maintenance'){
   mode(false);status('服务器维护中，请稍后再试。',true);
   retry('重新检测',async()=>{await pollServer();void check()});return;
  }
  started=true;mode(false);status('资源已就绪，正在启动…');
  try{
   await store.set(state,'pack/'+pack.version,pack);
   await pin();
   for(const media of document.querySelectorAll('video[data-src],audio[data-src]'))media.src=media.dataset.src;
   await import('/main.mjs');
   await store.set(state,'installed',{release,version:pack.version}).catch(()=>{});
  }catch(e){
   started=false;console.error(e);
   status(e?.message?.startsWith('更新组件')?e.message:'游戏启动失败，请刷新重试。旧资源已保留。',true);
   retry('刷新重试',()=>location.reload());
  }
 }
 function finished(){
  if(hasUpdate&&!usedDelta){
   const changed=installed?.version===pack.version||!installed;
   mode(false);updateTitle('客户端已更新',changed?'现有飞行资源可继续使用，无需重新下载资源包。':'本地飞行资源已校验，可以进入游戏。');
   status('');$('Continue').hidden=false;
  }else void launch();
 }
 async function check(files=[],selected=[]){
  if(busy||started)return;
  busy=true;mode(false);status('正在检测本地资源…');
  try{
   if(!pack||!parts||!store)throw Error('启动器未加载完整，请刷新重试。');
   if(!assets){
    registration=await navigator.serviceWorker.register('/sky-assets.js',{scope:'/',updateViaCache:'none'});
    state=await store.openState();installed=await store.get(state,'installed');
    assets=await store.storage(pack.version);
   }
   await scan();
   hasUpdate=Boolean((installed&&(installed.version!==pack.version||(release&&installed.release!==release)))||
     (!installed&&release&&bytes===pack.size));
   if(hasUpdate)updateTitle('客户端更新','正在检查需要更新的文件，已有飞行资源会尽量复用。');
   if(files.length){
    mode(false);progress();
    const saved=[];
    for(const [i,file] of files.entries()){
     await importFile(file);
     if(selected[i])saved.push([file.size,selected[i]]);
    }
    if(saved.length)await handles(saved).catch(()=>{});
   }else if(bytes<pack.size){
    if(installed?.version!==pack.version&&(Boolean(installed)||bytes>0))await downloadMissing();
    if(bytes<pack.size)await restore();
   }
   if(bytes===pack.size){finished();return}
   if(hasUpdate)updateTitle('更新飞行资源','保留已经校验通过的飞行资源，只导入仍缺少的文件。');
   if(!shared){void notices();await share()}
   promptUser();
  }catch(e){
   console.error(e);
   const message=e.name==='QuotaExceededError'?'浏览器空间不足。旧资源未清除，请释放空间后重试。':
    e.name==='Error'?e.message:'无法完成更新，请检查网络和下载的文件后重试。';
   if(assets){if(!shared){void notices();await share()}promptUser(message)}
   else status(message,true);
   retry('重试');
  }finally{busy=false}
 }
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
 $('Continue').onclick=()=>launch();
 $('Files').onchange=()=>{
  const files=Array.from($('Files').files);$('Files').value='';if(files.length)void check(files);
 };
 $('Detect').onclick=async()=>{
  if(busy)return;
  // A second tab may have finished importing since this page opened.
  busy=true;
  try{
   await scan();
   if(bytes===pack.size){finished();return}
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
