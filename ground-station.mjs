import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Independent, read-only companion grants. No access to flight control routes.
export function groundGrants(){
 const pending=new Map(),sessions=new Map();
 function sweep(now){for(const m of [pending,sessions])for(const [k,v] of m)if(v.until<=now)m.delete(k);}
 return {
  issue(id,now=Date.now()){sweep(now);for(const [k,v] of pending)if(v.id===id)pending.delete(k);if(pending.size>=512)return null;const code=randomBytes(24).toString('hex');pending.set(code,{id,until:now+90000});return code;},
  redeem(code,now=Date.now()){sweep(now);const p=pending.get(code);if(!p||sessions.size>=2048)return null;pending.delete(code);const token=randomBytes(32).toString('hex');sessions.set(token,{id:p.id,until:now+12*3600000});return token;},
  playerFor(token,now=Date.now()){sweep(now);return sessions.get(token)?.id??null;}
 };
}
export function makeGroundStation({root,world,readFlight,port,host,publicUrl=null}){
 const grants=groundGrants();let listening=false;
 const assets=new Map([['/',['ground-station.html','text/html']],...['ground-station.css','ground-station-client.mjs','ground-map-worker.mjs','ground-map.mjs','ground-overlay.mjs','world-pack.mjs','terrain.mjs','countryside-layout.mjs','building-assets.mjs','settlement-catalog.mjs','assets/landscape-art.js','scene-build.mjs','village-life.mjs'].map(f=>['/'+f,[f,f.endsWith('.css')?'text/css':'text/javascript']])]);
 const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 const server=createServer(async(req,res)=>{
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'");
  try{
   const url=new URL(req.url,'http://local'),path=url.pathname;
   if(req.method==='GET'&&path==='/api/world')return send(res,200,{world});
   if(req.method==='POST'&&path==='/api/pair'){
    if(!String(req.headers['content-type']||'').startsWith('application/json'))return send(res,415,{error:'JSON required'});
    let body='';for await(const b of req){body+=b;if(body.length>1024)throw Error('body too large');}
    const code=JSON.parse(body).code,token=typeof code==='string'&&/^[a-f0-9]{48}$/.test(code)?grants.redeem(code):null;
    return token?send(res,200,{token}):send(res,401,{error:'Pairing expired or invalid'});
   }
   if(req.method==='GET'&&path==='/api/telemetry'){
    const id=grants.playerFor(String(req.headers.authorization||'').replace(/^Bearer /,''));
    return id?send(res,200,{revision:world.revision,...readFlight(id,url.searchParams)}):send(res,401,{error:'Pairing required'});
   }
   if(req.method==='GET'&&assets.has(path)){const [f,type]=assets.get(path),data=readFileSync(resolve(root,'public',f));res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-cache'});return res.end(data);}
   return send(res,404,{error:'not found'});
  }catch{if(!res.headersSent)send(res,400,{error:'Invalid request'});else res.end();}
 });
 server.on('error',e=>{listening=false;console.warn('Ground station unavailable: '+e.message);});
 server.on('listening',()=>{listening=true;console.log('Ground station: http://'+host+':'+server.address().port);});
 if(port>0)server.listen(port,host);
 return {server,issue:grants.issue,info:()=>({enabled:listening,port,publicUrl}),close(){if(server.listening)server.close();}};
}
