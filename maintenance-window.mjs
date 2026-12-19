import {statSync} from 'node:fs';
export const MAINTENANCE_GRACE=5*60_000;
const OBSERVED=45_000;
// The single window and recent participant hashes survive service restarts.
export function maintenanceWindow({db,file,now=Date.now,grace=MAINTENANCE_GRACE}){
 db.exec(`CREATE TABLE IF NOT EXISTS maintenance_window(slot INTEGER PRIMARY KEY CHECK(slot=1),identity TEXT NOT NULL,deadline INTEGER NOT NULL,finished INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS maintenance_players(player TEXT PRIMARY KEY,digest TEXT NOT NULL);`);
 const row=db.prepare('SELECT identity,deadline,finished FROM maintenance_window WHERE slot=1');
 const create=db.prepare('INSERT INTO maintenance_window VALUES(1,?,?,0) ON CONFLICT(slot) DO UPDATE SET identity=excluded.identity,deadline=excluded.deadline,finished=0');
 const clear=db.prepare('DELETE FROM maintenance_window'),done=db.prepare('UPDATE maintenance_window SET finished=1 WHERE slot=1');
 const reset=db.prepare('DELETE FROM maintenance_players'),known=db.prepare('SELECT player,digest FROM maintenance_players');
 const add=db.prepare('INSERT INTO maintenance_players VALUES(?,?) ON CONFLICT(player) DO UPDATE SET digest=excluded.digest');
 let current=row.get(),stored=new Map(known.all().map(x=>[x.player,x.digest])),checked=-Infinity;
 const active=new Map();
 function note(id,digest,t=now()){active.set(id,{digest,t});}
 function read(force=false){
  const t=now();
  if(force||t-checked>=200){
   checked=t;
   let identity=null;
   try{
    const fileInfo=statSync(file,{bigint:true});
    if(fileInfo.isFile())identity=[fileInfo.dev,fileInfo.ino,fileInfo.birthtimeNs].join(':');
   }catch(e){if(e.code!=='ENOENT')throw e}
   if(identity!==null&&current?.identity!==identity){
    reset.run();stored.clear();create.run(identity,t+grace);current=row.get();
   }else if(identity===null&&current){
    clear.run();reset.run();stored.clear();current=null;
   }
  }
  return current;
 }
 function poll(expire,force=false){
  const t=now();let window=read(force);
  if(window&&t>=window.deadline)window=read(true);
  for(const [id,{digest,t:seen}] of active){
   if(t-seen>OBSERVED){active.delete(id);continue}
   if(window&&!window.finished&&stored.get(id)!==digest){add.run(id,digest);stored.set(id,digest);}
  }
  if(window&&!window.finished&&t>=window.deadline){
   expire([...stored]);
   done.run();window.finished=1;
  }
  return window?{status:'maintenance',deadline:window.deadline,serverTime:t}:{status:'online',serverTime:t};
 }
 return {note,read,poll};
}
