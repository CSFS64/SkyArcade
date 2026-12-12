// CC0 visual road materials for the fictional game world.
export const ROAD_PHOTO=Object.freeze({roadClean:'clean_asphalt',roadWorn:'road_damaged_clean',roadConcrete:'gravel_concrete_03',roadCracked:'cracked_concrete'});
export const ROAD_AMBIENT=Object.freeze([
 {key:'roadHighway',id:'Road007',size:'2K-JPG',channels:{'':'Color','-normal':'NormalGL','-rough':'Roughness'}},
 {key:'roadDamage',id:'AsphaltDamageSet001',size:'1K-JPG',channels:{'':'Color','-normal':'NormalGL','-rough':'Roughness','-opacity':'Opacity'}}
]);
export const ROAD_SURFACES=Object.freeze([...Object.keys(ROAD_PHOTO),...ROAD_AMBIENT.map(a=>a.key)]);
export const ROAD_FILES=Object.freeze(ROAD_SURFACES.flatMap(key=>['','-normal','-rough',...(key==='roadDamage'?['-opacity']:[])].map(s=>({key,suffix:s,path:'surfaces/'+key+s+'.jpg',kind:'jpg'}))));
export function roadVisual(type,r){return type===0?r<.52?'roadHighway':r<.78?'roadClean':'roadWorn':type===1/3?r<.66?'roadConcrete':'roadCracked':type===2/3?'gravel':'dirt';}
