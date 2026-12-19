import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Independent, read-only companion grants. No access to flight control routes.
export const GROUND_COOKIE='sky_ground_auto',GROUND_TTL=12*3600000;
export function autoCookieToken(req){
 for(const part of String(req.headers.cookie||'').split(';')){
  const i=part.indexOf('=');if(i<0||part.slice(0,i).trim()!==GROUND_COOKIE)continue;
  const v=part.slice(i+1).trim();if(/^[a-f0-9]{64}$/.test(v))return v;
 }
 return '';
}
export function groundCookie(token,{secure=false,domain=null,maxAge=GROUND_TTL/1000}={}){
 if(domain&&!/^\.?[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(domain))throw Error('Invalid SKY_GROUND_COOKIE_DOMAIN');
 if(token&&!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid ground credential');
 return GROUND_COOKIE+'='+token+'; Path=/api; Max-Age='+maxAge+'; HttpOnly; SameSite=Lax'+(secure?'; Secure':'')+(domain?'; Domain='+domain:'');
}
export function groundGrants(){
 const pending=new Map(),sessions=new Map(),autoByPlayer=new Map();
 function remove(token,session){sessions.delete(token);if(session?.auto&&autoByPlayer.get(session.id)===token)autoByPlayer.delete(session.id);}
 function sweep(now){for(const [k,v] of pending)if(v.until<=now)pending.delete(k);for(const [k,v] of sessions)if(v.until<=now)remove(k,v);}
 function playerFor(token,now=Date.now()){
  const v=sessions.get(token);if(!v)return null;if(v.until<=now){remove(token,v);return null;}return v.id;
 }
 return {
  issue(id,now=Date.now()){sweep(now);for(const [k,v] of pending)if(v.id===id)pending.delete(k);if(pending.size>=512)return null;const code=randomBytes(24).toString('hex');pending.set(code,{id,until:now+90000});return code;},
  redeem(code,now=Date.now()){sweep(now);const p=pending.get(code);if(!p||sessions.size>=2048)return null;pending.delete(code);const token=randomBytes(32).toString('hex');sessions.set(token,{id:p.id,until:now+GROUND_TTL});return token;},
  issueAuto(id,now=Date.now()){
   let token=autoByPlayer.get(id),v=sessions.get(token);
   if(v&&v.until>now){const renewed=v.until-now<3600000;if(renewed)v.until=now+GROUND_TTL;return {token,renewed};}
   sweep(now);if(sessions.size>=2048)return null;
   token=randomBytes(32).toString('hex');sessions.set(token,{id,until:now+GROUND_TTL,auto:true});autoByPlayer.set(id,token);return {token,renewed:true};
  },
  revoke(id){for(const [k,v] of pending)if(v.id===id)pending.delete(k);for(const [k,v] of sessions)if(v.id===id)remove(k,v);},
  playerFor,
  requestPlayer(req,now=Date.now()){
   // Browser association takes precedence over an obsolete manual pairing token.
   return playerFor(autoCookieToken(req),now)??playerFor(String(req.headers.authorization||'').replace(/^Bearer /,''),now);
  }
 };
}
export const groundMapAssets=new Map([['/',['ground-station.html','text/html']],...['ground-station.css','ground-station-client.mjs','world-light.mjs','ground-map-worker.mjs','ground-map.mjs','ground-overlay.mjs','world-pack.mjs','terrain.mjs','countryside-layout.mjs','building-assets.mjs','settlement-catalog.mjs','assets/landscape-art.js','scene-build.mjs','village-life.mjs','kit-footprints.mjs','village-visual.mjs','street-art.mjs','placement.mjs'].map(f=>['/'+f,[f,f.endsWith('.css')?'text/css':'text/javascript']])]);


// Only the closed static dependency graph is immutable. The document and authenticated
// telemetry/pairing endpoints must still be fetched from their respective live origins.
export function groundMapBundle(root,clientDist=null){
 const file=(name)=>resolve(root,'public',name);
 const resources=new Map(),version=createHash('sha256');
 for(const [path,[name,type]] of groundMapAssets){
  if(path==='/')continue;
  const key='public/'+name,source=clientDist?.[key];
  const data=typeof source==='string'?Buffer.from(source):readFileSync(file(name));
  version.update(path).update('\0').update(createHash('sha256').update(data).digest());
  resources.set(path,{type,data});
 }
 const prefix='/_ground/'+version.digest('hex').slice(0,24);
 const document=readFileSync(file('ground-station.html'),'utf8')
  .replace('href="/ground-station.css"','href="'+prefix+'/ground-station.css"')
  .replace('src="/ground-station-client.mjs"','src="'+prefix+'/ground-station-client.mjs"')
  .replace('</head>',['ground-station-client.mjs','ground-map.mjs','ground-overlay.mjs','world-pack.mjs']
   .map(f=>'<link rel="modulepreload" href="'+prefix+'/'+f+'">').join('')+'</head>');
 return {document,serve(req,res,path){
  if(!['GET','HEAD'].includes(req.method)||!path.startsWith(prefix+'/'))return false;
  const entry=resources.get(path.slice(prefix.length));if(!entry)return false;
  res.writeHead(200,{'Content-Type':entry.type+'; charset=utf-8','Content-Length':entry.data.length,
   'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'});
  res.end(req.method==='HEAD'?undefined:entry.data);return true;
 }};
}
export function makeGroundStation({root,world,readFlight,port,host,publicUrl=null,cookieOptions={},readMissions=()=>null,readMissionPresentation=()=>null,readSites=()=>[],requestWatch=()=>false,readVisualClock=null,status=()=>({status:'online',serverTime:Date.now()}),bundle=groundMapBundle(root)}){
 const grants=groundGrants();let listening=false;
 // Validate configuration before serving requests.
 groundCookie('',cookieOptions);
 const assets=groundMapAssets;
 const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 const server=createServer(async(req,res)=>{
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'");
  try{
   const url=new URL(req.url,'http://local'),path=url.pathname;
   if(req.method==='GET'&&path==='/api/clock')return readVisualClock?send(res,200,readVisualClock()):send(res,503,{error:'World clock unavailable'});
   if(req.method==='GET'&&path==='/api/server-status')return send(res,200,status());
   if(req.method==='GET'&&path==='/api/world')return send(res,200,{world,sites:readSites()});
   if(req.method==='GET'&&path==='/api/missions')return send(res,200,{round:readMissions(grants.requestPlayer(req)),presentation:readMissionPresentation()});
   if(req.method==='POST'&&path==='/api/pair'){
    if(!String(req.headers['content-type']||'').startsWith('application/json'))return send(res,415,{error:'JSON required'});
    let body='';for await(const b of req){body+=b;if(body.length>1024)throw Error('body too large');}
    const code=JSON.parse(body).code,token=typeof code==='string'&&/^[a-f0-9]{48}$/.test(code)?grants.redeem(code):null;
    return token?send(res,200,{token}):send(res,401,{error:'Pairing expired or invalid'});
   }
   if(req.method==='POST'&&path==='/api/watch'){
    if(!String(req.headers['content-type']||'').startsWith('application/json'))return send(res,415,{error:'JSON required'});
    let body='';for await(const b of req){body+=b;if(body.length>1024)throw Error('body too large');}
    const id=grants.requestPlayer(req);
    if(!id)return send(res,401,{error:'Pairing required'});
    if(!requestWatch(id,JSON.parse(body)?.pilot))return send(res,409,{error:'只可观战正在飞行的队友，且需先退出自己的飞行。'});
    return send(res,202,{ok:true});
   }
   if(req.method==='GET'&&path==='/api/telemetry'){
    const id=grants.requestPlayer(req);
    return id?send(res,200,{revision:world.revision,...readFlight(id,url.searchParams)}):send(res,401,{error:'Pairing required'});
   }
   if(bundle.serve(req,res,path))return;
   if(req.method==='GET'&&path==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(bundle.document);}
   if(req.method==='GET'&&path==='/favicon.ico'){res.writeHead(204,{'Cache-Control':'public, max-age=86400'});return res.end();}
   if(req.method==='GET'&&assets.has(path)){const [f,type]=assets.get(path),data=readFileSync(resolve(root,'public',f));res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-cache'});return res.end(data);}
   return send(res,404,{error:'not found'});
  }catch{if(!res.headersSent)send(res,400,{error:'Invalid request'});else res.end();}
 });
 server.on('error',e=>{listening=false;console.warn('Ground station unavailable: '+e.message);});
 server.on('listening',()=>{listening=true;console.log('Ground station: http://'+host+':'+server.address().port);});
 if(port>0)server.listen(port,host);
 return {server,issue:grants.issue,revokePlayer:grants.revoke,info:()=>({enabled:listening,port,publicUrl}),
  bindBrowser(req,res,id){
   if(!listening)return false;
   const grant=grants.issueAuto(id);if(!grant)return false;
   if(grant.renewed||autoCookieToken(req)!==grant.token)res.setHeader('Set-Cookie',groundCookie(grant.token,cookieOptions));
   return true;
  },
  leaveBrowser(req,res,id){
   const ownsCookie=grants.playerFor(autoCookieToken(req))===id;
   grants.revoke(id);
   if(ownsCookie)res.setHeader('Set-Cookie',groundCookie('',{...cookieOptions,maxAge:0}));
  },
  close(){if(server.listening)server.close();}
 };
}
