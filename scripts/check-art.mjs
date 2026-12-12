// Offline asset audit. Does not load a world or start simulation.
import {readFile,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BUILDING_ASSETS} from '../public/building-assets.mjs';
import {FACADE_TEXTURES} from '../public/village-visual.mjs';
import {YARD_ART} from '../public/yard-art.mjs';
import {validateBuildingGLB} from './fetch-buildings.mjs';

export const requiredFiles=Object.freeze([
 ...BUILDING_ASSETS.map(a=>({path:'models/buildings/'+a.id+'.glb',kind:'glb'})),
 ...['asphalt','concrete','gravel','dirt','forest','rock'].map(k=>({path:'surfaces/'+k+'.jpg',kind:'jpg'})),
 ...['wood','foundation',...Object.keys(FACADE_TEXTURES)].flatMap(k=>['','-normal','-rough'].map(s=>({path:'surfaces/'+k+s+'.jpg',kind:'jpg'}))),
 ...['asphalt','concrete','gravel','dirt'].flatMap(k=>['-normal','-rough'].map(s=>({path:'surfaces/'+k+s+'.jpg',kind:'jpg'}))),
 ...['tree_small_02','pine_tree_01','grass_medium_01'].map(k=>({path:'models/'+k+'/tree.gltf',kind:'gltf'}))
]);
export function checkJpeg(bytes){
 if(bytes.length<16||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw Error('Not a complete JPEG file');
}
export async function auditAssets(root){
 const entries=[];
 for(const item of [...requiredFiles,...YARD_ART.map(a=>({path:'models/'+a.id+'/tree.gltf',kind:'gltf',optional:true}))]){
  try{
   const path=join(root,item.path),bytes=await readFile(path);
   if(item.kind==='glb')validateBuildingGLB(bytes);
   else if(item.kind==='jpg')checkJpeg(bytes);
   else {
    const g=JSON.parse(bytes.toString('utf8'));
    if(g.asset?.version!=='2.0'||!g.meshes?.length)throw Error('No glTF 2.0 mesh');
    for(const resource of [...(g.buffers||[]),...(g.images||[])]){
     if(!resource.uri||resource.uri.startsWith('data:'))continue;
     const uri=decodeURIComponent(resource.uri);
     if(!/^[A-Za-z0-9_./ -]+$/.test(uri)||uri.startsWith('/')||uri.split('/').includes('..'))throw Error('Unsupported dependency path');
     const dep=await stat(resolve(path,'..',uri));if(!dep.isFile()||dep.size<1)throw Error('Empty dependency '+uri);
    }
   }
   entries.push({...item,ok:true,bytes:bytes.length});
  }catch(e){entries.push({...item,ok:false,error:e.code==='ENOENT'?'File or dependency missing':e.message});}
 }
 return {pass:entries.every(e=>e.optional||e.ok),entries};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const report=await auditAssets(fileURLToPath(new URL('../public/assets/',import.meta.url)));
 for(const e of report.entries)console.log((e.ok?'OK':e.optional?'OPTIONAL MISSING':'FAIL')+' '+e.path+(e.error?' — '+e.error:''));
 console.log('Required assets: '+report.entries.filter(e=>!e.optional&&e.ok).length+'/'+requiredFiles.length);
 console.log('Optional assets: '+report.entries.filter(e=>e.optional&&e.ok).length+'/'+YARD_ART.length);
 console.log(report.pass?'ASSET CHECK PASSED (visual inspection still required)':'ASSET CHECK FAILED');
 if(!report.pass)process.exitCode=1;
}
