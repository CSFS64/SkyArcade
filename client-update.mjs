// The launcher's guarded update feed exposes only verified, explicitly staged entries from the published catalog.
import {createHash} from 'node:crypto';
import {createReadStream,existsSync,readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';

const sha=/^[a-f0-9]{64}$/;
const packId=/^[a-f0-9]{16}$/;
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
 const dir=resolve(root,'client-delta',catalog.version);
 const base='/preload/delta/'+catalog.version+'/';
 const lookup=new Map(catalog.files.map(row=>[row[4],row]));
 const files=new Map();
 if(existsSync(resolve(dir,'manifest.json'))){
  const manifest=JSON.parse(readFileSync(resolve(dir,'manifest.json'),'utf8'));
  if(manifest.version!==catalog.version||!Array.isArray(manifest.digests))throw Error('Unexpected asset delta version');
  for(const hash of manifest.digests){
   const row=lookup.get(hash);
   if(!sha.test(hash)||!row)throw Error('Unexpected asset in delta');
   const file=resolve(dir,hash);
   const info=statSync(file);
   if(!info.isFile()||info.size!==row[2])throw Error('Invalid staged asset '+hash);
   files.set(hash,{file,size:row[2]});
  }
 }
 const manifest=JSON.stringify({version:catalog.version,digests:[...files.keys()]});
 function serve(req,res,path){
  if(req.method==='GET'&&path===entry){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Length':Buffer.byteLength(html)});
   res.end(html);return true;
  }
  if(!path.startsWith('/preload/delta/'))return false;
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{Allow:'GET, HEAD'}).end();return true}
  if(path===base+'manifest.json'&&files.size){
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Length':Buffer.byteLength(manifest)});
   res.end(req.method==='HEAD'?undefined:manifest);return true;
  }
  const data=path.startsWith(base)?files.get(path.slice(base.length)):null;
  if(!data){res.writeHead(404,{'Cache-Control':'no-store'}).end();return true}
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':data.size,'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'});
  if(req.method==='HEAD')res.end();else createReadStream(data.file).on('error',()=>res.destroy()).pipe(res);
  return true;
 }
 return {serve,release,assetVersion:catalog.version};
}
