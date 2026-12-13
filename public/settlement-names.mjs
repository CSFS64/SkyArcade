// Fictional bilingual place names, stable for a given world seed and layout.
import {villageForTile,hash} from './countryside-layout.mjs';
const adjectives=[['Дубовий','橡树'],['Зелений','青翠'],['Тихий','静谧'],['Сонячний','阳光'],['Лісовий','森林'],['Кленовий','枫树'],['Березовий','白桦'],['Вільний','自由'],['Весняний','春日'],['Срібний','银色'],['Золотий','金色'],['Медовий','蜜香'],['Степовий','草原'],['Ранковий','晨光'],['Вишневий','樱桃'],['Ясний','晴朗'],['Далекий','远方'],['Новий','新'],['Старий','老'],['Кам’яний','石头']];
const nouns=[['Яр','谷'],['Гай','林'],['Брід','渡'],['Луг','甸'],['Кут','角'],['Сад','园'],['Хутір','庄'],['Пагорб','丘'],['Берег','岸'],['Ключ','泉'],['Млин','磨坊'],['Шлях','道'],['Став','塘'],['Діл','岭'],['Міст','桥'],['Ріг','岬'],['Край','乡'],['Острів','岛'],['Плес','湾'],['Бір','松林']];
export function settlementCatalog(world,targets=null){
 if(world.generator!=='fictional-rolling-v1')return [];
 const out=[],used=new Set(),b=world.bounds,N=adjectives.length*nouns.length;
 for(let z=b.minZ;z<=b.maxZ;z++)for(let x=b.minX;x<=b.maxX;x++){
  const v=villageForTile(world,x,z);if(!v?.homes.length)continue;
  let i=Math.min(N-1,Math.floor(hash(x,z,world.seed+8012)*N)),tries=0;
  while(used.has(i)&&tries<N){i=(i+1)%N;tries++;}
  const a=adjectives[Math.floor(i/nouns.length)],n=nouns[i%nouns.length],suffix=tries===N?' '+x+','+z:'';
  used.add(i);const site={id:x+','+z,x:v.x,z:v.z,type:v.type,uk:a[0]+' '+n[0]+suffix,zh:a[1]+n[1]+suffix};out.push(site);
  if(targets)appendTargets(targets,site,v);
 }
 return out;
}
function appendTargets(out,site,v){
 for(const [i,h] of v.homes.entries())if(!h.shed&&['house','villa','apartment'].includes(h.kind)){
  out.push({buildingId:site.id+':'+i,x:h.x,z:h.z,height:h.h,siteId:site.id});
 }
}
export function residentialTargets(world,sites){
 const out=[];for(const site of sites){const [tx,tz]=site.id.split(',').map(Number),v=villageForTile(world,tx,tz);appendTargets(out,site,v);}return out;
}
