// Optional, licensed fictional scenery art. No geographic information.
export const BUILDING_ASSETS=Object.freeze([
 {id:'brick-house',width:12,depth:9,height:5.3,kind:'house',uid:'ea82ea891829493aadeea889cd473e89',title:'Low-poly Brick House',author:'Vitalii.Sandula',slug:'low-poly-brick-house'},
 {id:'wood-house',width:10,depth:8,height:5.5,kind:'house',uid:'b9b78aa1cf1c495b8f223feecebd661c',title:'Russian Izba - Low-Poly 3D Game Asset',author:'SergeyLubivui',slug:'russian-izba-low-poly-3d-game-asset'},
 {id:'farm-house',width:24,depth:19,height:6,kind:'house',uid:'4708a315b2ff42d08c55c6f5d5ca7c21',title:'Rural Brick House with Barn and Chicken Coop',author:'Vitalii.Sandula',slug:'rural-brick-house-with-barn-and-chicken-coop'},
 {id:'apartment-small',width:30,depth:14,height:12,kind:'apartment',uid:'feb9bd78483a4b71a13f3a6327aa0e2b',title:'Small Soviet Apartment Building - Khrushchevka',author:'AnatolApsik',slug:'small-soviet-apartment-building-khrushchevka'},
 {id:'apartment-block',width:42,depth:17,height:15,kind:'apartment',uid:'476d3e0ab446459992e876ed66cd535f',title:'Soviet Residential Building',author:'Ivan-Kanaev',slug:'soviet-residential-building'}
]);
export const buildingURL=a=>'/assets/models/buildings/'+a.id+'.glb';
export const sourceURL=a=>'https://sketchfab.com/3d-models/'+a.slug+'-'+a.uid;
export function chooseBuilding(assets,kind,variation){
 const pool=assets.filter(a=>a.kind===kind);
 return pool.length?pool[Math.min(pool.length-1,Math.floor(Math.max(0,Math.min(1,variation))*pool.length))]:null;
}

// One calibrated scale per source, never per lot. Keep the mesh proportions.
export function buildingScale(asset,size){
 if(![size.x,size.y,size.z].every(n=>Number.isFinite(n)&&n>.001))throw Error('Invalid building dimensions');
 return Math.min(asset.height/size.y,asset.width/Math.max(size.x,size.z),asset.depth/Math.min(size.x,size.z));
}
