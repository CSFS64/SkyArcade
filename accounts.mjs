import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt),opts={N:16384,r:8,p:1,maxmem:64*1024*1024};
export function username(value){
 const name=typeof value==='string'?value.normalize('NFKC').trim():'';
 if(!/^[\p{L}\p{N}_-]{3,24}$/u.test(name))throw Error('用户名需要3–24个字母、数字、下划线或连字符');
 return {name,key:name.toLowerCase()};
}
function passwordOK(p){return typeof p==='string'&&p.length>=8&&p.length<=128&&Buffer.byteLength(p)<=512;}
export function makeAccounts(db){
 db.exec('CREATE TABLE IF NOT EXISTS accounts(player_id TEXT PRIMARY KEY, username TEXT NOT NULL, username_key TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, digest TEXT NOT NULL)');
 const byId=db.prepare('SELECT player_id,username FROM accounts WHERE player_id=?'),byName=db.prepare('SELECT * FROM accounts WHERE username_key=?');
 const add=db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)');
 let inflight=0;const attempts=new Map();
 function throttle(ip){
  const now=Date.now();for(const [k,v] of attempts)if(now-v.start>=60000)attempts.delete(k);
  const key=String(ip||'unknown'),v=attempts.get(key)||{start:now,n:0};
  if(v.n>=12||inflight>=4||(!attempts.has(key)&&attempts.size>=4096))throw Object.assign(Error('尝试过多，请稍后再试'),{status:429});
  v.n++;attempts.set(key,v);
 }
 async function hash(password,salt,ip){throttle(ip);inflight++;try{return await derive(password,Buffer.from(salt,'hex'),64,opts);}finally{inflight--;}}
 return {get:id=>byId.get(id)??null,
  async prepare(name,password,ip){
   const u=username(name);if(!passwordOK(password))throw Error('密码需要8–128个字符');
   const salt=randomBytes(16).toString('hex'),digest=(await hash(password,salt,ip)).toString('hex');return {...u,salt,digest};
  },
  attach(id,u){if(byName.get(u.key)||byId.get(id))throw Object.assign(Error('用户名已存在或账号已经注册'),{status:409});add.run(id,u.name,u.key,u.salt,u.digest);},
  async login(name,password,ip){
   const u=username(name);if(!passwordOK(password))throw Error('用户名或密码错误');
   const a=byName.get(u.key),digest=await hash(password,a?.salt??'0'.repeat(32),ip);
   if(!a||!timingSafeEqual(digest,Buffer.from(a.digest,'hex')))throw Object.assign(Error('用户名或密码错误'),{status:401});
   return {id:a.player_id,name:a.username};
  }
 };
}
