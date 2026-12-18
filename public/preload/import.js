'use strict';
const $=id=>document.getElementById(id);
const statusText=text=>$('status').textContent=text;
const mb=n=>(n/1048576).toFixed(1)+' MiB';
let pack,cache,total=0,done=0;
const ready=new Set();
function update(){
 $('count').textContent=done+' / '+pack.files.length+'  ·  '+mb(total)+' / '+mb(pack.size);
 $('bar').style.width=(total*100/pack.size)+'%';
}
function mark(row){
 if(ready.has(row[0]))return;
 ready.add(row[0]);total+=row[2];done++;update();
}
function lock(b){
 for(const id of ['choose','download','clear'])$(id).disabled=b;
}
function show(){
 const complete=done===pack.files.length;
 $('open').hidden=!complete;
 $('choose').hidden=$('download').hidden=complete;
 $('clear').disabled=!done;
 statusText(complete?'本地资源已就绪，收藏游戏首页即可随时进入。':done?'已保存部分资源，可以继续。':'请选择本地文件或在线预加载');
}
function error(e){
 statusText(e.name==='QuotaExceededError'?'浏览器空间不足，请释放磁盘空间后继续。':e.message||'请检查网络与浏览器存储设置后重试。');
}
async function activate(){
 const reg=await navigator.serviceWorker.register('/sky-assets.js',{scope:'/',updateViaCache:'none'});
 await navigator.serviceWorker.ready;
 if(!navigator.serviceWorker.controller)await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('资源已保存，请刷新此页完成启用。')),12000);
  navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(t);resolve()},{once:true});
 });
 if(reg.waiting)await reg.update();
}
async function save(row,file){
 const [path,offset,size,type,digest]=row;
 let buf;
 if(file)buf=await file.slice(offset,offset+size).arrayBuffer();
 else{
  const r=await fetch(path,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(180000)});
  if(!r.ok)throw Error('无法获取 '+path+'，可重试或使用本地包。');
  buf=await r.arrayBuffer();
 }
 const sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),b=>b.toString(16).padStart(2,'0')).join('');
 if(buf.byteLength!==size||sum!==digest)throw Error('资源校验失败，请使用匹配版本的资源包或在线预加载。');
 await cache.put(path,new Response(buf,{headers:{'Content-Type':type,'Content-Length':String(size),
  'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Sky-Digest':digest}}));
 mark(row);
}
async function load(file){
 lock(true);
 try{
  if(file&&file.size!==pack.size)throw Error('文件大小不匹配，请选择本版 SkyArcade.pak。');
  const missing=pack.files.filter(row=>!ready.has(row[0]));
  const space=await navigator.storage.estimate();
  if(space.quota-space.usage<pack.size-total)throw Error('可用空间不足，请释放至少 '+mb(pack.size-total)+' 后重试。');
  statusText(file?'正在校验并导入本地资源…':'正在下载并校验资源…');
  for(let i=0;i<missing.length;i+=4){
   const results=await Promise.allSettled(missing.slice(i,i+4).map(row=>save(row,file)));
   const failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;
  }
  statusText('正在启用本地资源…');
  await activate();
  show();
 }catch(e){error(e)}finally{lock(false)}
}
async function init(){
 pack=window.SKY_PACK;
 if(!pack||!navigator.serviceWorker||!window.caches||!crypto.subtle)throw Error('请使用最新版 Edge 或 Chrome 的普通窗口，确认浏览器允许网站数据。');
 $('size').textContent=mb(pack.size);
 cache=await caches.open('sky-assets-'+pack.version);
 update();
 const keys=await cache.keys(),paths=new Set(keys.map(r=>new URL(r.url).pathname));
 for(const row of pack.files)if(paths.has(row[0]))mark(row);
 if(done===pack.files.length)await activate();
 lock(false);show();
}
$('choose').onclick=()=>$('file').click();
$('file').onchange=()=>{
 const file=$('file').files[0];$('file').value='';if(file)void load(file);
};
$('download').onclick=()=>load(null);
$('clear').onclick=async()=>{
 if(!confirm('清除本浏览器中保存的 SkyArcade 资源？账号和游戏设置会保留。'))return;
 lock(true);
 try{
  for(const key of await caches.keys())if(key.startsWith('sky-assets-'))await caches.delete(key);
  const reg=await navigator.serviceWorker.getRegistration('/');
  if(reg?.active?.scriptURL===location.origin+'/sky-assets.js')await reg.unregister();
  location.reload();
 }catch(e){error(e);lock(false)}
};
init().catch(error);
