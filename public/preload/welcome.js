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
 const badge=document.getElementById('clientVersion');
 function showVersion(verified){
  if(badge&&release){badge.textContent='客户端版本：'+release.slice(0,12)+(verified?' · 资源 '+verified.slice(0,8):'');badge.hidden=false;}
 }
 showVersion();
 const store=self.SkyAssetStore;
 let assets,state,registration,installed,ready=new Set(),busy=false,bytes=0,distribution=null,selectedDelta=null,hasUpdate=false;
 let started=false;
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
 function selectDistribution(){
  const rows=pack.files.filter(row=>!ready.has(row[0]));
  const source=installed?.version;
  const delta=distribution?.deltas?.[source];
  // A supported old cache can jump directly to this target, but evicted unchanged files need the full repair ZIPs.
  selectedDelta=source&&source!==pack.version&&delta&&rows.length&&rows.every(row=>delta.paths.includes(row[0]))?delta:null;
  const offer=selectedDelta??distribution?.full;
  $('Download').removeAttribute('href');
  if(offer?.url){$('Download').href=offer.url;$('Download').removeAttribute('aria-disabled')}
  else $('Download').setAttribute('aria-disabled','true');
  $('DownloadText').textContent=selectedDelta?'下载本次增量 ZIP':'前往下载完整资源包';
  $('Password').textContent=offer?.code??'';
  $('IntroTitle').textContent=hasUpdate?'更新飞行资源':'准备飞行资源';
  $('How').textContent=selectedDelta?'你只需下载一份增量 ZIP，可直接更新到当前版本。':
   hasUpdate?'请下载当前版本的资源包。已校验、内容未变的文件仍会复用。':
   '首次游玩，请下载全部 '+parts.length+' 个 ZIP 文件。';
  $('Choose').textContent='无需解压，下载后点击「检测资源包」选择 ZIP 文件。';
 }
 function promptUser(message){
  selectDistribution();mode(true);
  const missing=parts.filter(p=>needed(p).length);
  if(message)status(message,true);
  else if(!distribution?.configured)status('当前版本的下载链接尚未发布。已有正确 ZIP 的玩家仍可检测。',true);
  else if(selectedDelta)status('');
  else if(bytes)status('只需选择仍缺的第 '+missing.map(p=>parts.indexOf(p)+1).join('、')+' 份当前 ZIP 文件。');
  else status('');
 }
 async function readDistribution(){
  try{
   const response=await fetch('/preload/release.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});
   const next=await response.json();
   distribution=response.ok&&next.target===pack.version&&next.configured===true?next:null;
  }catch{distribution=null}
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
  const offered=selectedDelta?.archive;
  const candidates=parts.filter(p=>p.size===file.size);
  const deltaCandidate=offered?.size===file.size;
  if(!full&&!deltaCandidate&&!candidates.length)throw Error('请选择启动页显示的本次增量 ZIP 或当前版本的完整资源包。');
  let current=null,delta=false,blob=file;
  if(deltaCandidate||candidates.length){
   const hash=await digest(file);
   delta=deltaCandidate&&hash===offered.digest;
   current=delta?offered:candidates.find(p=>p.digest===hash);
  }
  if(!current&&!full)throw Error('文件校验失败或属于旧版本，请用启动页当前提供的 ZIP。');
  if(current){
   // Decode only the exact published archive; never extract a path from ZIP metadata.
   const compressed=file.slice(current.offset,current.offset+current.compressed);
   blob=await new Response(compressed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
   if(blob.size!==current.length)throw Error('解压失败，请重新下载 '+current.name);
  }
  let cursor=0;
  const rows=delta?selectedDelta.paths.map(path=>{
   const row=pack.files.find(r=>r[0]===path),offset=cursor;
   cursor+=row[2];return [row,offset];
  }).filter(([row])=>!ready.has(row[0])):
   needed(current??{start:0,length:pack.size}).map(row=>[row,row[1]-(current?.start??0)]);
  for(const [row,start] of rows){
   const [path,,size,,hash]=row,chunk=blob.slice(start,start+size);
   if(chunk.size!==size||await digest(chunk)!==hash)throw Error('资源包损坏或版本不匹配，请下载当前版本。');
   await assets.write(row,chunk,delta);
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
   showVersion(pack.version);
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
  if(hasUpdate){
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
   if(bytes<pack.size){await readDistribution();selectDistribution();}
   if(files.length){
    mode(false);progress();
    const saved=[];
    for(const [i,file] of files.entries()){
     await importFile(file);
     if(selected[i])saved.push([file.size,selected[i]]);
    }
    if(saved.length)await handles(saved).catch(()=>{});
   }else if(bytes<pack.size&&(!installed||installed.version===pack.version))await restore();
   if(bytes===pack.size){finished();return}
   if(hasUpdate)updateTitle('更新飞行资源','保留已经校验通过的飞行资源，只导入仍缺少的文件。');
   void notices();
   promptUser();
  }catch(e){
   console.error(e);
   const message=e.name==='QuotaExceededError'?'浏览器空间不足。旧资源未清除，请释放空间后重试。':
    e.name==='Error'?e.message:'无法完成更新，请检查网络和下载的文件后重试。';
   if(assets){void notices();promptUser(message)}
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
  status(selectedDelta?'请选择本次增量 ZIP 文件。':'请选择已下载的 ZIP 文件，可一次选中多份。');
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
