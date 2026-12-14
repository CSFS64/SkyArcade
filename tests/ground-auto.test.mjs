import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {groundGrants,groundCookie,autoCookieToken,makeGroundStation,GROUND_TTL} from '../ground-station.mjs';
import {nextFlightFocus} from '../public/ground-overlay.mjs';
test('browser grants are stable, renew before expiry, and are separate from flight credentials',()=>{
 const g=groundGrants(),a=g.issueAuto('a',0),b=g.issueAuto('b',0);
 assert.notEqual(a.token,b.token);assert.equal(g.issueAuto('a',1).token,a.token);assert.equal(g.issueAuto('a',1).renewed,false);
 const req={headers:{cookie:groundCookie(a.token),authorization:'Bearer '+b.token}};
 assert.equal(g.requestPlayer(req,1),'a');assert.equal(g.requestPlayer({headers:{cookie:'invalid=%; sky_ground_auto=bad'}},1),null);
 assert.equal(g.issueAuto('a',GROUND_TTL-1000).renewed,true);assert.equal(g.playerFor(a.token,GROUND_TTL+1),'a');
 g.revoke('a');assert.equal(g.playerFor(a.token,GROUND_TTL+1),null);
 assert.equal(g.playerFor(b.token,100), 'b');
 assert.match(groundCookie(b.token,{secure:true,domain:'example.com'}),/HttpOnly; SameSite=Lax; Secure; Domain=example.com/);
 assert.throws(()=>groundCookie(b.token,{domain:'x; Path=/'}));
});
test('opening before or during flight centers each active flight once',()=>{
 const idle={state:null,status:'idle'},held={state:{id:'a'},status:'held',trail:{id:'one'}},active={...held,status:'active'};
 assert.deepEqual(nextFlightFocus(null,idle),{id:null,focus:false});
 assert.deepEqual(nextFlightFocus(null,held),{id:null,focus:false});
 assert.deepEqual(nextFlightFocus(null,active),{id:'one',focus:true});
 assert.deepEqual(nextFlightFocus('one',active),{id:'one',focus:false});
 assert.deepEqual(nextFlightFocus('one',{...active,trail:{id:'two'}}),{id:'two',focus:true});
 assert.deepEqual(nextFlightFocus('one',{...active,status:'ended'}),{id:'one',focus:false});
});
test('actual ground HTTP endpoint waits for cookie, associates own flight, and revokes on leave',async()=>{
 let active=false;
 const g=makeGroundStation({root:process.cwd(),world:{revision:'test'},port:0,host:'127.0.0.1',readFlight(id){return {name:id,status:active?'active':'idle',state:active?{id,x:10,z:20}:null};}});
 g.server.listen(0,'127.0.0.1');await once(g.server,'listening');
 const base='http://127.0.0.1:'+g.server.address().port,headers={},call=()=>fetch(base+'/api/telemetry',{headers});
 const res={setHeader(k,v){headers.cookie=v.split(';')[0];}};
 try{
  assert.equal((await call()).status,401);
  assert.ok(g.bindBrowser({headers:{}},res,'alice'));assert.ok(autoCookieToken({headers}));
  assert.equal((await (await call()).json()).status,'idle');
  active=true;const r=await (await call()).json();assert.equal(r.state.id,'alice');assert.equal(r.state.x,10);
  const cookie=headers.cookie;assert.equal((await fetch(base+'/api/civilian/step',{method:'POST',headers})).status,404);
  g.leaveBrowser({headers},res,'alice');assert.equal((await call()).status,401);
  headers.cookie=cookie;assert.equal((await call()).status,401);
 }finally{g.server.closeAllConnections();await new Promise(resolve=>g.server.close(resolve));}
});
