// Footprints of the procedural settlement buildings (metres). Pure data: shared by the layout
// generator (browser, worker and server) and the art builder (settlement-art.mjs).
// width runs along the street (model x), depth away from it (model z); the front faces model -z.
// Generic fictional buildings in the style of post-war Eastern European villages and small towns.
export const SETTLEMENT_ASSETS=Object.freeze([
 {id:'sa-panel5',kind:'apartment',width:60.8,depth:12,height:15.4,title:'Five-storey panel block, four sections'},
 {id:'sa-panel5s',kind:'apartment',width:44.8,depth:12,height:15.4,title:'Five-storey panel block, three sections'},
 {id:'sa-panel9',kind:'apartment',width:41.6,depth:13,height:28,title:'Nine-storey panel block'},
 {id:'sa-school',kind:'public',width:54,depth:30,height:11,title:'Three-storey school'},
 {id:'sa-clinic',kind:'public',width:36,depth:13,height:7.6,title:'Two-storey clinic'},
 {id:'sa-club',kind:'public',width:30,depth:26,height:11,title:'House of culture with portico'},
 {id:'sa-shop',kind:'public',width:16,depth:10,height:4.6,title:'Village shop'},
 {id:'sa-council',kind:'public',width:20,depth:12,height:9,title:'Village council'},
 {id:'sa-church',kind:'church',width:10,depth:25,height:23,title:'Church with onion domes'},
 {id:'sa-barn',kind:'farm',width:72,depth:12,height:7,title:'Cattle barn'},
 {id:'sa-hangar',kind:'farm',width:30,depth:18,height:9,title:'Arched machinery shed'},
 {id:'sa-store',kind:'farm',width:48,depth:20,height:9.5,title:'Grain store'},
 {id:'sa-elevator',kind:'industry',width:30,depth:16,height:38,title:'Grain elevator'},
 {id:'sa-tower',kind:'tower',width:6,depth:6,height:24,title:'Steel water tower'},
 {id:'sa-villa',kind:'villa',width:13,depth:12,height:9,title:'Two-storey brick house'},
 {id:'sa-kitchen',kind:'outbuilding',width:5,depth:4,height:3.5,title:'Summer kitchen'},
 {id:'sa-shed',kind:'outbuilding',width:8,depth:5,height:3.7,title:'Barn shed'}
]);
export const SETTLEMENT_BY_ID=Object.freeze(Object.fromEntries(SETTLEMENT_ASSETS.map(a=>[a.id,a])));
// Lots whose ground is paved or trodden yard rather than garden.
export const PAVED_KINDS=Object.freeze(['apartment','public','church','farm','industry','tower']);
export const isPaved=kind=>PAVED_KINDS.includes(kind);
export const isHomestead=kind=>kind==='house'||kind==='villa';
