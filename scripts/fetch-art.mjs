import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import {resolve,dirname,join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {YARD_ART} from '../public/yard-art.mjs';
import {FACADE_TEXTURES} from '../public/village-visual.mjs';
import {ROAD_PHOTO,ROAD_AMBIENT} from '../public/road-art.mjs';
import {extractMaps} from './road-zip.mjs';
const base=fileURLToPath(new URL('../public/assets/',import.meta.url));
const agent={'User-Agent':'SkyArcadeCivilian/0.5 (local scenery installer)'};
async function get(url){const r=await fetch(url,{headers:agent,signal:AbortSignal.timeout(180000)});if(!r.ok)throw Error(`${r.status} ${url}`);return r;}
async function download(file,target){const u=new URL(file.url);if(u.protocol!=='https:'||!['dl.polyhaven.org','raw.githubusercontent.com'].includes(u.hostname))throw Error('Unapproved asset host');const valid=b=>b&&b.length>100&&(!file.md5||createHash('md5').update(b).digest('hex')===file.md5)&&(!file.size||file.size===b.length);let bytes;try{bytes=await readFile(target);}catch{}if(valid(bytes)){console.log('Cached',target);return;}bytes=Buffer.from(await(await get(u.href)).arrayBuffer());if(!valid(bytes))throw Error('Invalid download '+target);await mkdir(dirname(target),{recursive:true});await writeFile(target+'.tmp',bytes);await rename(target+'.tmp',target);console.log('Installed',target);}
async function files(id){const raw=await(await get('https://api.polyhaven.com/files/'+id)).json();const info=raw.data??raw;if(!info||typeof info!=='object')throw Error('Invalid asset metadata: '+id);console.log('Asset',id,'channels:',Object.keys(info).join(', '));return info;}
function choose(info,keys,formats,resolutions){for(const key of keys){const actual=Object.keys(info).find(k=>k.toLowerCase()===key.toLowerCase());const group=info[actual];for(const res of resolutions)for(const fmt of formats){const f=group?.[res]?.[fmt];if(f?.url)return f;}}return null;}
async function model(id){const info=await files(id);const f=choose(info,['gltf'],['gltf'],['1k','2k','4k']);if(!f)throw Error('No glTF: '+id+'; channels: '+Object.keys(info).join(', '));const dir=resolve(base,'models',id);await download(f,join(dir,'tree.gltf'));for(const [p,item] of Object.entries(f.include||{})){const dest=resolve(dir,p);if(!dest.startsWith(dir+sep))throw Error('Bad dependency path');await download(item,dest);}const gltf=JSON.parse(await readFile(join(dir,'tree.gltf'),'utf8'));for(const item of [...(gltf.buffers||[]),...(gltf.images||[])])if(item.uri&&!item.uri.startsWith('data:'))await readFile(resolve(dir,decodeURIComponent(item.uri)));}
async function terrain(){const id='aerial_grass_rock',info=await files(id);for(const [keys,name] of [[['Diffuse','diff','BaseColor'],'ground-diff.jpg'],[['nor_gl'],'ground-normal.jpg']]){const f=choose(info,keys,['jpg','jpeg'],['2k','1k','4k']);if(!f)throw Error(id+': no JPG for '+keys.join('/')+'; channels: '+Object.keys(info).join(', '));await download(f,join(base,name));}}
async function roads(){
 let failures=0;
 for(const [name,id] of Object.entries(ROAD_PHOTO)){
  try{const info=await files(id);
   for(const [keys,suffix] of [[['Diffuse','diff','BaseColor'],''],[['nor_gl'],'-normal'],[['Rough','roughness'],'-rough']]){
    const f=choose(info,keys,['jpg','jpeg'],['1k','2k']);if(!f)throw Error('Missing '+keys.join('/'));await download(f,join(base,'surfaces',name+suffix+'.jpg'));
   }
  }catch(e){failures++;console.error(id+': '+e.message);}
 }
 for(const a of ROAD_AMBIENT){
  try{
   const entries=Object.entries(a.channels),targets=entries.map(([s])=>join(base,'surfaces',a.key+s+'.jpg'));
   const existing=await Promise.all(targets.map(t=>readFile(t).catch(()=>null)));
   if(existing.every(b=>b&&b.length>100&&b[0]===255&&b[1]===216&&b.at(-2)===255&&b.at(-1)===217)){console.log('Cached',a.id);continue;}
   const r=await get('https://ambientcg.com/get?file='+encodeURIComponent(a.id+'_'+a.size+'.zip'));
   const host=new URL(r.url).hostname.toLowerCase();
   if(host!=='ambientcg.com'&&!host.endsWith('.ambientcg.com')&&host!=='acg-download.struffelproductions.com')throw Error('Unexpected archive host '+host);
   const zip=Buffer.from(await r.arrayBuffer());if(zip.length>80*1024*1024)throw Error('Archive exceeds download budget');
   const maps=extractMaps(zip,a.id,entries.map(([,c])=>c));await mkdir(join(base,'surfaces'),{recursive:true});
   for(let i=0;i<entries.length;i++){await writeFile(targets[i]+'.tmp',maps.get(entries[i][1]));await rename(targets[i]+'.tmp',targets[i]);console.log('Installed',targets[i]);}
  }catch(e){failures++;console.error(a.id+': '+e.message);}
 }
 if(failures){process.exitCode=1;console.error('Road asset failures: '+failures+'; retry npm run assets:roads');}
 else console.log('All six CC0 road art assets installed.');
 return failures;
}
async function grounded(){
 const items={asphalt:'worn_asphalt',concrete:'gravel_concrete',gravel:'gravel_road',dirt:'grass_path_2',forest:'forest_floor',rock:'rocky_terrain',lawn:'grass_ground',mud:'brown_mud',earth:'park_dirt'};let failures=0;
 for(const [name,id] of Object.entries(items)){try{const info=await files(id),f=choose(info,['Diffuse','diff','BaseColor'],['jpg','jpeg'],['2k','1k','4k','8k']);if(!f)throw Error('No supported diffuse channel');await download(f,join(base,'surfaces',name+'.jpg'));}catch(e){console.error(id+': '+e.message);failures++;}}
 for(const [name,id] of Object.entries({asphalt:'worn_asphalt',concrete:'gravel_concrete',gravel:'gravel_road',dirt:'grass_path_2',wood:'weathered_planks',foundation:'old_stone_wall',...FACADE_TEXTURES})){try{const info=await files(id);for(const [keys,suffix] of [[['nor_gl'],'-normal'],[['Rough','roughness'],'-rough'],...(['wood','foundation',...Object.keys(FACADE_TEXTURES)].includes(name)?[[['Diffuse','diff','BaseColor'],'']]:[])]){const f=choose(info,keys,['jpg','jpeg'],['1k','2k']);if(f)await download(f,join(base,'surfaces',name+suffix+'.jpg'));else console.warn('Optional PBR channel unavailable:',name+suffix);}}catch(e){console.warn('Optional PBR material '+id+': '+e.message);}}
 try{await model('grass_medium_01');}catch(e){console.error('grass_medium_01: '+e.message);failures++;}
 let yardCount=0;for(const a of YARD_ART){try{await model(a.id);yardCount++;}catch(e){console.warn('Optional yard model '+a.id+': '+e.message);}}console.log('Yard models downloaded: '+yardCount+'/'+YARD_ART.length);
 failures+=await roads();
 if(failures){console.error(`${failures} optional asset(s) failed; retry this command. Existing assets are preserved.`);process.exitCode=1;}else console.log('Grounded CC0 surfaces and grass installed.');
}
if(process.argv.includes('--roads'))await roads();else if(process.argv.includes('--grounded'))await grounded();else{await mkdir(base,{recursive:true});try{await terrain();await model('pine_tree_01');await model('tree_small_02');await download({url:'https://raw.githubusercontent.com/mrdoob/three.js/r180/examples/textures/waternormals.jpg'},join(base,'waternormals.jpg'));console.log('Mature scenery assets installed.');}catch(e){console.error(e.message);process.exitCode=1;}
}
