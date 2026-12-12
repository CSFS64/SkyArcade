import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join,resolve} from 'node:path';
import {BUILDING_ASSETS,sourceURL} from '../public/building-assets.mjs';
const MAX=32*1024*1024;
export function validateBuildingGLB(bytes){
 if(bytes.length<20||bytes.length>MAX||bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw Error('Expected a valid GLB 2.0 file (max 32 MiB)');
 const n=bytes.readUInt32LE(12);if(n<2||20+n>bytes.length||bytes.readUInt32LE(16)!==0x4e4f534a)throw Error('Invalid GLB JSON chunk');
 const g=JSON.parse(bytes.subarray(20,20+n).toString('utf8').trim());
 if(g.asset?.version!=='2.0'||!g.meshes?.length)throw Error('No GLB mesh');
 for(const item of [...(g.buffers||[]),...(g.images||[])])if(item.uri&&!item.uri.startsWith('data:'))throw Error('GLB must have embedded resources');
 if((g.extensionsRequired||[]).some(s=>['KHR_draco_mesh_compression','EXT_meshopt_compression','KHR_texture_basisu'].includes(s)))throw Error('Choose an uncompressed GLB export');
 return g;
}
const base=fileURLToPath(new URL('../public/assets/models/buildings/',import.meta.url));
const token=process.env.SKETCHFAB_ACCESS_TOKEN?.trim();
const headers={'User-Agent':'SkyArcadeCivilian (local licensed scenery installer)'};
async function api(url,auth=false){
 const r=await fetch(url,{headers:{...headers,...(auth?{Authorization:'Bearer '+token}:{})},redirect:'error',signal:AbortSignal.timeout(90000)});
 if(!r.ok)throw Error('Sketchfab HTTP '+r.status);return r.json();
}
async function getBuilding(a){
 const path=join(base,a.id+'.glb');
 try{const g=validateBuildingGLB(await readFile(path));console.log('Cached',a.id,'meshes:',g.meshes.length);return true;}catch(e){if(e.code!=='ENOENT'){console.error('Invalid local asset '+path+': '+e.message);return false;}}
 if(!token){console.warn('Missing '+path+'; download GLB from '+sourceURL(a)+' or set SKETCHFAB_ACCESS_TOKEN');return false;}
 try{
  const meta=await api('https://api.sketchfab.com/v3/models/'+a.uid);
  if(meta.isDownloadable!==true||!/^https?:\/\/creativecommons\.org\/licenses\/by\//i.test(meta.license?.url||''))throw Error('Current license/download status requires review');
  const info=await api('https://api.sketchfab.com/v3/models/'+a.uid+'/download',true);
  const spec=info.glb;
  if(!spec?.url)throw Error('No direct GLB export; download manually');
  const u=new URL(spec.url);
  if(u.protocol!=='https:'||!(u.hostname==='sketchfab-prod-media.s3.amazonaws.com'||u.hostname.endsWith('.sketchfab.com')||u.hostname.endsWith('.amazonaws.com')))throw Error('Unexpected archive host');
  if(spec.size>MAX)throw Error('Asset exceeds 32 MiB');
  const r=await fetch(u.href,{headers,redirect:'error',signal:AbortSignal.timeout(180000)});
  if(!r.ok)throw Error('Asset HTTP '+r.status);
  if(Number(r.headers.get('content-length'))>MAX)throw Error('Asset too large');
  const chunks=[];let total=0;for await(const chunk of r.body){total+=chunk.length;if(total>MAX)throw Error('Asset too large');chunks.push(chunk);}
  const bytes=Buffer.concat(chunks);validateBuildingGLB(bytes);
  await mkdir(dirname(path),{recursive:true});await writeFile(path+'.tmp',bytes);await rename(path+'.tmp',path);
  console.log('Installed',a.id);return true;
 }catch(e){console.warn(a.id+': '+e.message+'; '+sourceURL(a));return false;}
}
async function main(){
 await mkdir(base,{recursive:true});let count=0;
 for(const a of BUILDING_ASSETS)if(await getBuilding(a))count++;
 console.log('Licensed building assets: '+count+'/'+BUILDING_ASSETS.length);
 if(count!==BUILDING_ASSETS.length)process.exitCode=1;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))await main();
