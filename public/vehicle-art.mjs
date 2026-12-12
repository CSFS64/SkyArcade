// Optional civilian background artwork. All models are local static GLBs.
const mint=(id,title,length,hash,kind='car')=>({id,title,length,kind,license:'CC0-1.0',author:'Mint',page:'https://mint.gg/free-3d-models/'+id,url:'https://cdn.mint.gg/owned-artifacts/'+hash});
const sketch=(id,title,length,uid,slug,author,kind='car')=>({id,title,length,kind,uid,author,license:'CC-BY-4.0',page:'https://sketchfab.com/3d-models/'+slug+'-'+uid});
export const VEHICLE_ART=Object.freeze([
 mint('realistic-modern-car','Realistic Modern Car',4.5,'a60a5a2cef62fb81063937cdadca51d8dce06bd6f2336c466f22bbfd9282a922'),
 mint('gray-station-wagon','Gray Station Wagon',4.6,'a59d09a355b4f8795de2553823af69845332dc06c9949f6e5d52093811ecf702'),
 mint('compact-cargo-van','Compact Cargo Van',4.1,'bea2c3c6534c03a9f603fcdc10938fce1fc1c11112679aa1fdd5c2d1345409bc','van'),
 mint('cargo-lorry','Cargo Lorry',6.1,'d4ff61df8cf4f373b0191b39982d73d551e220c262ae2b18283d61ace3b98137','truck'),
 mint('day-cab-semi-truck','Day Cab Semi Truck',5.8,'6d5c2d1900e4f997261c040180b91576be85675285662e5c822407b9733896f1','truck'),
 sketch('lada-2107','LADA VAZ 2107',4.2,'08919ffc20a149e487165902114e1e91','lada-vaz-2107','dograaman999'),
 sketch('trinity-03',"Trinity '03",4.6,'32ac065960334899afc8ff6fbb2d79ee','trinity-03-low-poly-model','Daniel Zhabotinsky'),
 sketch('lct-3000',"LCT 3000 '95",6.1,'663a0953c038434a918cb85725c88ffa','lct-3000-95-low-poly-model','Daniel Zhabotinsky','truck'),
 sketch('low-poly-truck','Low Poly Truck Game Ready',6.3,'f83ddcf2baca4a19916fa5a9f543de5c','low-poly-truck-game-ready','sansarsarda','truck'),
 sketch('man-tgx','MAN TGX 2010 V8',6.2,'34ce748d9a4b4de7b035cfe5cb97f5d1','man-tgx-2010-v8-high-detail-semi-truck','DevPoly3D','truck')
]);
export const vehicleURL=a=>'/assets/models/vehicles/'+a.id+'.glb';
export const VEHICLE_LIMIT=36;
export const VEHICLE_SOURCE_TRIANGLES=24000;

// Pick one visual junction occupant or one eligible approach, deterministically.
// A car clearing the junction must finish before the next car can enter.
export function visualJunctionOwner(previous,clearing,waiting){
 if(clearing.length)return clearing.includes(previous)?previous:clearing[0];
 const eligible=waiting.filter(v=>v.exitClear);
 const retained=eligible.find(v=>v.car===previous);
 if(retained)return retained.car;
 eligible.sort((a,b)=>b.wait-a.wait||a.distance-b.distance||a.car.id-b.car.id);
 return eligible[0]?.car??null;
}
