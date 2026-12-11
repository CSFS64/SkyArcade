import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { idOK, validatePack } from './public/world-pack.mjs';
export function readPack(root,id){
 if(!idOK(id))throw Error('Invalid map id');const dir=resolve(root,'worlds',id),p=validatePack(JSON.parse(readFileSync(resolve(dir,'manifest.json'),'utf8')));if(p.id!==id)throw Error('Map folder/id mismatch');
 for(const tile of Object.values(p.tiles))for(const file of Object.values(tile)){const path=realpathSync(resolve(dir,file));if(!path.startsWith(realpathSync(dir)+sep)||!statSync(path).isFile())throw Error('Invalid map asset '+file);}
 return p;
}
export function activePack(root){const id=process.env.SKY_WORLD||JSON.parse(readFileSync(resolve(root,'worlds/active.json'),'utf8')).id;return readPack(root,id);}
export function allowedAsset(root,p,url){const prefix=`/world-assets/${p.id}/`;if(!url.startsWith(prefix))return null;const rel=url.slice(prefix.length);if(!Object.values(p.tiles).some(t=>Object.values(t).includes(rel)))return null;const dir=realpathSync(resolve(root,'worlds',p.id)),f=realpathSync(resolve(dir,rel));return f.startsWith(dir+sep)&&statSync(f).isFile()?f:null;}
