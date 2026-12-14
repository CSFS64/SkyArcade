// Offline asset audit. Does not load a world or start simulation.
import {readFile,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BUILDING_ASSETS} from '../public/building-assets.mjs';
import {FACADE_TEXTURES} from '../public/village-visual.mjs';
import {YARD_ART} from '../public/yard-art.mjs';
import {VEHICLE_ART,VEHICLE_SOURCE_TRIANGLES,VEHICLE_PART_LIMIT} from '../public/vehicle-art.mjs';
import {ROAD_FILES} from '../public/road-art.mjs';
import {validateBuildingGLB} from './fetch-buildings.mjs';

export const requiredFiles=Object.freeze([
 ...ROAD_FILES.map(({path,kind})=>({path,kind})),
 ...BUILDING_ASSETS.map(a=>({path:'models/buildings/'+a.id+'.glb',kind:'glb'})),
 ...['asphalt','concrete','gravel','dirt','forest','rock'].map(k=>({path:'surfaces/'+k+'.jpg',kind:'jpg'})),
 ...['wood','foundation',...Object.keys(FACADE_TEXTURES)].flatMap(k=>['','-normal','-rough'].map(s=>({path:'surfaces/'+k+s+'.jpg',kind:'jpg'}))),
 ...['asphalt','concrete','gravel','dirt'].flatMap(k=>['-normal','-rough'].map(s=>({path:'surfaces/'+k+s+'.jpg',kind:'jpg'}))),
 ...['tree_small_02','pine_tree_01','grass_medium_01'].map(k=>({path:'models/'+k+'/tree.gltf',kind:'gltf'}))
]);
export function checkJpeg(bytes){
 if(bytes.length<16||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw Error('Not a complete JPEG file');
}
// Source-model statistics, independent of rendering and game placement.
export function inspectMeshMetadata(g){
 const accessors=g.accessors||[],materials=g.materials||[];let triangles=0,primitives=0;
 for(const mesh of g.meshes||[])for(const p of mesh.primitives||[]){
  primitives++;
  const position=accessors[p.attributes?.POSITION],index=p.indices===undefined?position:accessors[p.indices];
  if(!position||!Number.isSafeInteger(position.count)||position.count<1||!index||!Number.isSafeInteger(index.count)||index.count<1)throw Error('Invalid mesh accessor');
  const mode=p.mode??4,n=index.count;
  if(mode===4){if(n%3!==0)throw Error('Incomplete mesh triangle');triangles+=n/3;}
  else if(mode===5||mode===6)triangles+=Math.max(0,n-2);
 }
 if(primitives===0)throw Error('No mesh primitives');
 const warnings=[];
 if(triangles>100000)warnings.push('High-poly source: '+triangles+' triangles');
 if(primitives>32)warnings.push('Many source primitives: '+primitives);
 return {triangles,primitives,materials:materials.length,warnings};
}
// glTF texture-coordinate metadata is an offline warning, not a GPU test.
export function inspectVehicleUV(g){
 const warnings=[];
 function scan(node,path){
  if(!node||typeof node!=='object')return;
  if(Number.isInteger(node.index)&&(path.endsWith('Texture')||path.endsWith('Map'))){
   const channel=node.extensions?.KHR_texture_transform?.texCoord??node.texCoord??0;
   if(!Number.isInteger(channel)||channel<0||channel>3)warnings.push(path+' uses UV'+channel+(path.endsWith('occlusionTexture')?' (optional AO omitted)':' (required map incompatible)'));
  }
  for(const [key,value] of Object.entries(node))if(key!=='extensions'||!node.index)scan(value,path+'.'+key);
 }
 for(const [i,m] of (g.materials||[]).entries())scan(m,'material '+(m.name||i));
 return warnings;
}
// Walking uses the compact embedded trees and does not need flight's external pine buffer.
export const visitFiles=[
 ...requiredFiles.filter(a=>!/^models\/(pine_tree_01|tree_small_02)\//.test(a.path)),
 ...['pine','orchard','street'].map(id=>({path:'models/village-kit/'+id+'.glb',kind:'glb'})),
 ...['ground-diff','ground-normal','waternormals','surfaces/sky-day','surfaces/sky-golden'].map(id=>({path:id+'.jpg',kind:'jpg'})),
 {path:'models/village-kit/village-kit.glb',kind:'kit'}
];
export async function auditAssets(root,{visit=false}={}){
 const entries=[];
 for(const item of [...(visit?visitFiles:requiredFiles),...YARD_ART.map(a=>({path:'models/'+a.id+'/tree.gltf',kind:'gltf',optional:true})),...VEHICLE_ART.map(a=>({path:'models/vehicles/'+a.id+'.glb',kind:'glb',optional:true,vehicle:true}))]){
  try{
   const path=join(root,item.path),bytes=await readFile(path);let metadata={};
   if(item.kind==='kit'){
    if(bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw Error('Invalid village kit');
    const g=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
    metadata=inspectMeshMetadata(g);
    if(g.nodes.filter(n=>n.extras?.kit).length!==65)throw Error('Missing kit variants');
   }
   else if(item.kind==='glb'){
    const g=validateBuildingGLB(bytes);metadata=inspectMeshMetadata(g);
    if(item.vehicle){
     metadata.warnings.push(...inspectVehicleUV(g));
     if(metadata.triangles>VEHICLE_SOURCE_TRIANGLES)metadata.warnings.push('Exceeds vehicle triangle budget');
     if(metadata.primitives>VEHICLE_PART_LIMIT)metadata.warnings.push('Exceeds vehicle part budget');
    }
   }
   else if(item.kind==='jpg')checkJpeg(bytes);
   else {
    const g=JSON.parse(bytes.toString('utf8'));
    if(g.asset?.version!=='2.0'||!g.meshes?.length)throw Error('No glTF 2.0 mesh');
    metadata=inspectMeshMetadata(g);
    for(const resource of [...(g.buffers||[]),...(g.images||[])]){
     if(!resource.uri||resource.uri.startsWith('data:'))continue;
     const uri=decodeURIComponent(resource.uri);
     if(!/^[A-Za-z0-9_./ -]+$/.test(uri)||uri.startsWith('/')||uri.split('/').includes('..'))throw Error('Unsupported dependency path');
     const dep=await stat(resolve(path,'..',uri));if(!dep.isFile()||dep.size<1)throw Error('Empty dependency '+uri);
     if(Number.isSafeInteger(resource.byteLength)&&dep.size<resource.byteLength)throw Error('Truncated dependency '+uri);
    }
   }
   entries.push({...item,ok:true,bytes:bytes.length,...metadata});
  }catch(e){entries.push({...item,ok:false,error:e.code==='ENOENT'?'File or dependency missing':e.message});}
 }
 return {pass:entries.every(e=>e.optional||e.ok),entries};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const arg=process.argv.slice(2);const rootArg=arg.find(a=>!a.startsWith('--'));const report=await auditAssets(rootArg?resolve(rootArg):fileURLToPath(new URL('../public/assets/',import.meta.url)),{visit:arg.includes('--visit')});
 if(arg.includes('--json'))console.log(JSON.stringify(report,null,2));
 else{
 for(const e of report.entries)console.log((e.ok?'OK':e.optional?'OPTIONAL MISSING':'FAIL')+' '+e.path+(e.error?' — '+e.error:'')+(e.triangles===undefined?'':' — '+e.triangles+' triangles / '+e.primitives+' primitives')+(e.warnings?.length?' — WARNING: '+e.warnings.join('; '):''));
 console.log('Required assets: '+report.entries.filter(e=>!e.optional&&e.ok).length+'/'+report.entries.filter(e=>!e.optional).length);
 console.log('Optional assets: '+report.entries.filter(e=>e.optional&&e.ok).length+'/'+(YARD_ART.length+VEHICLE_ART.length));
 console.log(report.pass?'ASSET CHECK PASSED (visual inspection still required)':'ASSET CHECK FAILED');
 }
 if(!report.pass)process.exitCode=1;
}
