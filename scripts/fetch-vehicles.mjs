import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {VEHICLE_ART} from '../public/vehicle-art.mjs';
import {validateBuildingGLB} from './fetch-buildings.mjs';
const root=fileURLToPath(new URL('../public/assets/models/vehicles/',import.meta.url)),token=process.env.SKETCHFAB_ACCESS_TOKEN?.trim(),MAX=32*1024*1024;
const headers={'User-Agent':'SkyArcadeCivilian (optional vehicle scenery installer)'};
async function json(url,auth=false){const r=await fetch(url,{headers:{...headers,...(auth?{Authorization:'Bearer '+token}:{})},redirect:'error',signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();}
async function download(url){
 const u=new URL(url);if(u.protocol!=='https:'||!(u.hostname==='cdn.mint.gg'||u.hostname.endsWith('.sketchfab.com')||u.hostname.endsWith('.amazonaws.com')))throw Error('Unexpected GLB host');
 const r=await fetch(u.href,{headers,redirect:'error',signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error('HTTP '+r.status);
 if(Number(r.headers.get('content-length'))>MAX)throw Error('File too large');
 const parts=[];let size=0;for await(const c of r.body){size+=c.length;if(size>MAX)throw Error('File too large');parts.push(c);}
 const bytes=Buffer.concat(parts);validateBuildingGLB(bytes);return bytes;
}
await mkdir(root,{recursive:true});let ok=0,failed=0,skipped=0;
for(const a of VEHICLE_ART){
 const path=join(root,a.id+'.glb');
 try{validateBuildingGLB(await readFile(path));console.log('Cached',a.id);ok++;continue;}catch(e){if(e.code!=='ENOENT'){console.error('Invalid local vehicle:',path,e.message);failed++;continue;}}
 if(a.uid&&!token){console.log('Optional Sketchfab (token or manual GLB):',a.id,a.page);skipped++;continue;}
 try{
  let url=a.url;
  if(a.uid){const m=await json('https://api.sketchfab.com/v3/models/'+a.uid);if(!m.isDownloadable||!/^https?:\/\/creativecommons\.org\/licenses\/by\//i.test(m.license?.url||''))throw Error('Download or license requires review');
   const spec=(await json('https://api.sketchfab.com/v3/models/'+a.uid+'/download',true)).glb;if(!spec?.url||spec.size>MAX)throw Error('No supported direct GLB');url=spec.url;
  }
  const bytes=await download(url);await writeFile(path+'.tmp',bytes);await rename(path+'.tmp',path);console.log('Installed',a.id);ok++;
 }catch(e){console.warn(a.id+': '+e.message+' — '+a.page);failed++;}
}
console.log('Optional vehicle art: '+ok+' installed, '+skipped+' skipped, '+failed+' failed');
if(failed)process.exitCode=1;
