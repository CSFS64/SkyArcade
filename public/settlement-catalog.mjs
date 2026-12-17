// Footprints of the procedural settlement buildings (metres). Pure data: shared by the layout
// generator (browser, worker and server) and the art builder (settlement-art.mjs).
// width runs along the street (model x), depth away from it (model z); the front faces model -z.
// Generic fictional buildings in the style of post-war Eastern European villages and small towns.
export const SETTLEMENT_ASSETS=Object.freeze([
 {id:'sa-panel5',kind:'apartment',width:60.8,depth:12,height:15.4,title:'Five-storey panel block, four sections'},
 {id:'sa-panel5s',kind:'apartment',width:44.8,depth:12,height:15.4,title:'Five-storey panel block, three sections'},
 {id:'sa-panel9',kind:'apartment',width:41.6,depth:13,height:28,title:'Nine-storey panel block'},
 {id:'sa-panel12',kind:'apartment',width:44.8,depth:13,height:37.5,title:'Twelve-storey panel block'},
 {id:'sa-tower16',kind:'apartment',width:22.4,depth:16,height:48.5,title:'Sixteen-storey panel tower'},
 {id:'sa-brick5',kind:'apartment',width:48.6,depth:12.2,height:18.6,title:'Five-storey brick block, three sections'},
 {id:'sa-house2',kind:'apartment',width:26,depth:11.5,height:10.6,title:'Two-storey post-war apartment house'},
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
// Far-distance proxies (beyond ~2 km): [x,z,width,depth,eave,ridge,ridgeAxis,base] boxes in model
// metres with a gable when ridge>eave, plus wall and roof colours. Two draws per tile in total.
export const SETTLEMENT_PROXIES=Object.freeze({
 'sa-panel5':{wall:0xbdb9ad,roof:0x56534f,boxes:[[0,0,60.8,12,15.4,0]]},
 'sa-panel5s':{wall:0xbdb9ad,roof:0xaeaca4,boxes:[[0,0,44.8,12,14.7,16.4,'x']]},
 'sa-panel9':{wall:0xcdc9be,roof:0x56534f,boxes:[[0,0,41.6,13,26.3,0],[-9,0,4,4,28,0],[9,0,4,4,28,0]]},
 'sa-panel12':{wall:0xc9c6bd,roof:0x56534f,boxes:[[0,0,44.8,13,34.9,0],[-15,0,4,4,36.7,0],[0,0,4,4,36.7,0],[15,0,4,4,36.7,0]]},
 'sa-tower16':{wall:0xc4c3bc,roof:0x56534f,boxes:[[0,0,22.4,16,45.5,0],[-5.6,0,4,4,47.3,0],[5.6,0,4,4,47.3,0]]},
 'sa-brick5':{wall:0xa8735e,roof:0x8c8f8a,boxes:[[0,0,48.6,12.2,14.7,16.2,'x']]},
 'sa-house2':{wall:0xdcc898,roof:0x7f8380,boxes:[[0,0,26,11.5,6.9,9.9,'x']]},
 'sa-school':{wall:0xdfcfa4,roof:0x7d9480,boxes:[[0,-8,54,14,11.4,14,'x'],[0,7,20,16,7.8,10,'z']]},
 'sa-clinic':{wall:0xe2e2dc,roof:0x56534f,boxes:[[0,0,36,13,8.4,0]]},
 'sa-club':{wall:0xe5cf98,roof:0x9b9d97,boxes:[[0,1,20,22,9.7,13.1,'z'],[-12.5,3,5,14,5.6,0],[12.5,3,5,14,5.6,0],[0,-12,15,4.5,8.2,10.6,'z']]},
 'sa-shop':{wall:0xd9dfe0,roof:0x56534f,boxes:[[0,0,16,10,4.7,0]]},
 'sa-council':{wall:0x9a5a46,roof:0x8a4d3c,boxes:[[0,0,21,12,6.6,9,'x']]},
 'sa-church':{wall:0xf1efe8,roof:0x8c8a5a,boxes:[[0,0,9,15,8,11,'z'],[0,-10.5,5.4,5.4,14.2,0],[0,0,4,4,14,18.4,'z'],[0,-10.5,3,3,16.5,20,'z'],[0,9.5,7,4,7,8.4,'z']]},
 'sa-barn':{wall:0xc4c1b6,roof:0xaaa89f,boxes:[[0,0,72,12,3.6,6,'x']]},
 'sa-hangar':{wall:0xb7b9b3,roof:0xb7b9b3,boxes:[[0,0,30,18,4,9,'x']]},
 'sa-store':{wall:0xaeaaa0,roof:0xa3a59e,boxes:[[0,0,48,20,5.9,9.3,'x']]},
 'sa-elevator':{wall:0xbdb8ab,roof:0x8a867c,boxes:[[-11,0,8,10,38,0],[4.8,0,21.6,10.8,26,0],[3.8,0,19.6,4.2,29.2,0]]},
 'sa-tower':{wall:0x76675a,roof:0x6d6055,boxes:[[0,0,1.5,1.5,17,0],[0,0,3.8,3.8,22,23.4,'x',17]]},
 'sa-villa':{wall:0x9a5a46,roof:0x6f3b2e,boxes:[[0,.5,12,11,6.6,9.3,'x']]}
});
export const SETTLEMENT_BY_ID=Object.freeze(Object.fromEntries(SETTLEMENT_ASSETS.map(a=>[a.id,a])));
// Lots whose ground is paved or trodden yard rather than garden.
export const PAVED_KINDS=Object.freeze(['apartment','public','church','farm','industry','tower']);
export const isPaved=kind=>PAVED_KINDS.includes(kind);
export const isHomestead=kind=>kind==='house'||kind==='villa';
