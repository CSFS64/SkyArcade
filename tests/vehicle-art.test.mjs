import {test} from 'node:test';import assert from 'node:assert/strict';import {VEHICLE_ART,vehicleURL,VEHICLE_LIMIT,VEHICLE_SOURCE_TRIANGLES,visualJunctionOwner,prepareVehicleMaterial,VEHICLE_PART_LIMIT,VEHICLE_BATCH_LIMIT} from '../public/vehicle-art.mjs';
test('optional vehicle catalogue uses distinct local GLBs and credited sources',()=>{assert.equal(VEHICLE_ART.length,10);assert.equal(new Set(VEHICLE_ART.map(a=>a.id)).size,10);assert.equal(VEHICLE_ART.filter(a=>a.url).length,7);assert.ok(VEHICLE_ART.some(a=>a.id==='container-truck'&&a.kind==='truck'));assert.ok(VEHICLE_ART.some(a=>a.id==='refrigerated-truck'&&a.kind==='truck'));assert.ok(!VEHICLE_ART.some(a=>['low-poly-truck','man-tgx'].includes(a.id)));for(const a of VEHICLE_ART){assert.match(vehicleURL(a),/^\/assets\/models\/vehicles\/[a-z0-9-]+\.glb$/);assert.ok(a.author&&a.license&&a.page);if(a.url)assert.match(a.url,/^https:\/\/cdn\.mint\.gg\/owned-artifacts\/[a-f0-9]{64}$/);else assert.match(a.uid,/^[a-f0-9]{32}$/);}assert.equal(VEHICLE_LIMIT,36);assert.equal(VEHICLE_SOURCE_TRIANGLES,24000);});

test('shared civilian scenery moves on the server and the browser only presents snapshots',async()=>{
 const {readFileSync}=await import('node:fs');
 const server=readFileSync(new URL('../shared-ambient.mjs',import.meta.url),'utf8');
 const client=readFileSync(new URL('../public/ambient-traffic.mjs',import.meta.url),'utf8');
 assert.match(server,/AMBIENT_MAX_CARS=256/);
 assert.match(server,/c.s=next.s;c.dir=next.dir/);
 assert.match(server,/n.owner/);
 assert.match(client,/triangleBudget=420000/);
 assert.match(client,/ambientFade/);
 assert.match(client,/function accept\(snapshot/);
 assert.doesNotMatch(client,/function populate\(/);
});

test('three waiting visual cars are served one at a time without mutual reservation',()=>{
 const a={id:1},b={id:2},c={id:3};
 const req=(car,wait,exitClear=true)=>({car,wait,exitClear,distance:7});
 let owner=visualJunctionOwner(null,[],[req(a,2),req(b,5),req(c,3)]);
 assert.equal(owner,b);
 assert.equal(visualJunctionOwner(owner,[],[req(a,6),req(b,5),req(c,7)]),b);
 assert.equal(visualJunctionOwner(owner,[b],[req(a,9),req(c,10)]),b);
 owner=visualJunctionOwner(owner,[],[req(a,9),req(c,10)]);
 assert.equal(owner,c);
 assert.equal(visualJunctionOwner(owner,[],[req(a,12)]),a);
 assert.equal(visualJunctionOwner(a,[],[]),null);
});
test('blocked exits do not capture visual junction ownership',()=>{
 const a={id:1},b={id:2};
 const requests=[{car:a,wait:30,distance:7,exitClear:false},{car:b,wait:1,distance:9,exitClear:true}];
 assert.equal(visualJunctionOwner(a,[],requests),b);
 assert.equal(visualJunctionOwner(null,[],requests.slice(0,1)),null);
 assert.equal(visualJunctionOwner(null,[a],requests),a);
});

test('vehicle UV compatibility preserves primary maps and omits unsupported optional AO',()=>{
 const tex=channel=>({isTexture:true,channel});
 const material={map:tex(0),roughnessMap:tex(1),emissiveMap:tex(2),normalMap:tex(3),aoMap:tex(4),transparent:true};
 const original=material.aoMap,ignored=prepareVehicleMaterial(material);
 assert.deepEqual(ignored,[{name:'aoMap',channel:4,texture:original}]);
 assert.equal(material.aoMap,null);assert.equal(material.normalMap.channel,3);assert.equal(material.emissiveMap.channel,2);
 assert.equal(material.map.channel,0);assert.equal(material.roughnessMap.channel,1);assert.equal(material.forceSinglePass,true);
 const valid={aoMap:tex(3)};assert.deepEqual(prepareVehicleMaterial(valid),[]);assert.equal(valid.aoMap.channel,3);
 assert.throws(()=>prepareVehicleMaterial({map:tex(4)}),/Unsupported vehicle texture UV/);
 assert.equal(VEHICLE_PART_LIMIT,64);assert.equal(VEHICLE_BATCH_LIMIT,12);
});

test('vehicle UV checks validate every geometry sharing a material before mutation',()=>{
 const uv={itemSize:2,count:3},geometry=attributes=>({attributes:{position:{count:3},...attributes}}),tex=channel=>({isTexture:true,channel});
 const a=geometry({uv,uv1:uv}),b=geometry({uv});
 const material={map:tex(0),aoMap:tex(1)};
 assert.equal(prepareVehicleMaterial(material,[a,b]).length,1);
 assert.equal(material.aoMap,null);assert.equal(material.map.channel,0);
 const required={aoMap:tex(4),normalMap:tex(1)};
 assert.throws(()=>prepareVehicleMaterial(required,[a,b]),/missing or invalid uv1/);
 assert.equal(required.aoMap.channel,4);
 assert.throws(()=>prepareVehicleMaterial({map:tex(0)},[geometry({uv:{itemSize:2,count:2}})]),/missing or invalid uv/);
 assert.deepEqual(prepareVehicleMaterial({map:tex(0),normalMap:tex(1)},[a]),[]);
});

test('tyre trails: two strips per segment at the vehicle track, ageing from each point',async()=>{
 const {TYRE_TRAIL,trailOffset,buildTrailQuads}=await import('../public/vehicle-art.mjs');
 const pts=[{x:0,y:10,z:0,yaw:0,t:1},{x:0,y:10,z:2,yaw:0,t:2},{x:0,y:11,z:4,yaw:0,t:3}];
 const out={position:new Float32Array(64*3),birth:new Float32Array(64),edge:new Float32Array(64)};
 const v=buildTrailQuads(pts,trailOffset('car'),TYRE_TRAIL.widthM,out,0);
 assert.equal(v,16); // 2 segments x 2 tyres x 4 vertices
 const xs=new Set();for(let i=0;i<v;i++)xs.add(Math.round(out.position[i*3]*100)/100);
 assert.deepEqual([...xs].sort((a,b)=>a-b),[-.91,-.65,.65,.91]);
 assert.ok(Math.abs(out.position[1]-10.07)<1e-5);assert.equal(out.birth[0],1);assert.equal(out.birth[2],2);
 assert.ok(trailOffset('truck')>trailOffset('car'));
 assert.ok(TYRE_TRAIL.heatK>1&&TYRE_TRAIL.heatK<5&&TYRE_TRAIL.keepS>=3*TYRE_TRAIL.tauS);
});
