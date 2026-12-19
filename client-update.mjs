// Only versioned download metadata is public. The game server never serves client ZIPs or asset deltas.
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';

const sha=/^[a-f0-9]{64}$/;
const packId=/^[a-f0-9]{16}$/;
const knownLegacy='a380921f8358d27c';
const jsonFile=path=>JSON.parse(readFileSync(path,'utf8'));
function downloadLink(value,host){
 if(typeof value?.url!=='string'||value.url.length>4096)return null;
 const code=typeof value.code==='string'?value.code.slice(0,80):'';
 try{
  const url=new URL(value.url),local=new URL('http://'+(host||'local'));
  if(url.protocol!=='https:'||url.username||url.password||url.hostname===local.hostname||
     ['localhost','127.0.0.1','[::1]'].includes(url.hostname))return null;
  return {url:url.href,code};
 }catch{return null}
}
function descriptor(item,source,catalog,paths,full,host){
 if(!packId.test(source)||source===catalog.version||!Array.isArray(item?.paths))return null;
 const seen=new Set(item.paths);
 if(!seen.size||seen.size!==item.paths.length||[...seen].some(path=>!paths.has(path)))return null;
 const zip=item.archive,link=downloadLink(item,host);
 if(!link||!zip||typeof zip.name!=='string'||!/^SkyArcade-[a-f0-9]{16}-to-[a-f0-9]{16}\.zip$/.test(zip.name)||
    zip.name!=='SkyArcade-'+source+'-to-'+catalog.version+'.zip'||!sha.test(zip.digest)||
    ![zip.size,zip.offset,zip.compressed,zip.length].every(n=>Number.isSafeInteger(n)&&n>0)||
    zip.offset+zip.compressed>zip.size||zip.length!==item.paths.reduce((sum,path)=>sum+paths.get(path)[2],0))return null;
 if(link.url===full?.url&&link.code===full?.code)return null;
 return {...link,archive:zip,paths:[...seen]};
}
export function clientUpdate(root,routes,dist,entry='/'){
 const raw=readFileSync(resolve(root,'public/index.html'),'utf8');
 const signature=createHash('sha256').update(raw);
 for(const [url,[rel]] of Object.entries(routes).sort(([a],[b])=>a.localeCompare(b))){
  if(!/\.(?:m?js|css|html)$/.test(rel)||url===entry)continue;
  const bytes=dist?.[rel]??(existsSync(resolve(root,rel))?readFileSync(resolve(root,rel)):'');
  signature.update(url+'\0').update(bytes).update('\0');
 }
 const release=signature.digest('hex').slice(0,16);
 const html=raw.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta name="sky-client-release" content="'+release+'">');
 const catalog=JSON.parse(readFileSync(resolve(root,'public/preload/catalog.js'),'utf8').trim().replace(/^self\.SKY_PACK=/,'').replace(/;$/,''));
 if(!packId.test(catalog.version))throw Error('Malformed asset catalog');
 const paths=new Map(catalog.files.map(row=>[row[0],row]));
 const config=resolve(process.env.SKY_RESOURCE_RELEASE||resolve(root,'resource-release.json'));
 function distribution(host){
  const empty={target:catalog.version,full:null,deltas:{},configured:false};
  try{
   const registered=existsSync(config),current=registered?jsonFile(config):catalog.version===knownLegacy?
    {target:knownLegacy,full:jsonFile(resolve(root,'public/preload/share.json')),deltas:{}}:null;
   if(current?.target!==catalog.version)return empty;
   const full=downloadLink(current.full,host);
   if(!full)return empty;
   const deltas={},used=new Set();
   for(const [source,item] of Object.entries(current.deltas??{})){
    const data=descriptor(item,source,catalog,paths,full,host);
    if(!data||used.has(data.url+'\0'+data.code))return empty;
    deltas[source]=data;used.add(data.url+'\0'+data.code);
   }
   return {target:catalog.version,full,deltas,configured:true};
  }catch{return empty}
 }
 function serve(req,res,path){
  if(req.method==='GET'&&path===entry){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Length':Buffer.byteLength(html)});
   res.end(html);return true;
  }
  if(path.startsWith('/preload/delta/')){
   res.writeHead(404,{'Cache-Control':'no-store'}).end();return true;
  }
  if(!['/preload/release.json','/preload/share.json'].includes(path))return false;
  if(!['GET','HEAD'].includes(req.method)){
   res.writeHead(405,{Allow:'GET, HEAD','Cache-Control':'no-store'}).end();return true;
  }
  const data=distribution(req.headers.host);
  const body=JSON.stringify(path.endsWith('/share.json')?data.full??{}:data);
  res.writeHead(data.configured?200:503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
   'Content-Length':Buffer.byteLength(body)});
  res.end(req.method==='HEAD'?undefined:body);return true;
 }
 return {serve,release,assetVersion:catalog.version};
}
