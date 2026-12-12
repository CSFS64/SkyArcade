import {inflateRawSync} from 'node:zlib';
// Extract selected maps only; never use archive paths as output paths.
export function extractMaps(zip,id,channels){
 let end=-1;
 for(let i=zip.length-22;i>=Math.max(0,zip.length-65557);i--)if(zip.readUInt32LE(i)===0x06054b50&&i+22+zip.readUInt16LE(i+20)===zip.length){end=i;break;}
 if(end<0)throw Error('Missing ZIP directory');
 const count=zip.readUInt16LE(end+10),start=zip.readUInt32LE(end+16),size=zip.readUInt32LE(end+12);
 if(zip.readUInt16LE(end+4)||zip.readUInt16LE(end+6)||count>1024||start+size>end)throw Error('Unsupported ZIP directory');
 const out=new Map();let p=start;
 for(let i=0;i<count;i++){
  if(p+46>end||zip.readUInt32LE(p)!==0x02014b50)throw Error('Invalid ZIP entry');
  const flags=zip.readUInt16LE(p+8),method=zip.readUInt16LE(p+10),compressed=zip.readUInt32LE(p+20),length=zip.readUInt32LE(p+24),nl=zip.readUInt16LE(p+28),xl=zip.readUInt16LE(p+30),cl=zip.readUInt16LE(p+32),local=zip.readUInt32LE(p+42);
  if(p+46+nl+xl+cl>end)throw Error('Invalid ZIP name');
  const filename=zip.toString('utf8',p+46,p+46+nl).split('/').pop();p+=46+nl+xl+cl;
  const channel=channels.find(c=>filename.startsWith(id+'_')&&filename.toLowerCase().endsWith('_'+c.toLowerCase()+'.jpg'));
  if(!channel)continue;
  if(out.has(channel)||flags&1||length>32*1024*1024||local+30>end||zip.readUInt32LE(local)!==0x04034b50)throw Error('Invalid map '+filename);
  const offset=local+30+zip.readUInt16LE(local+26)+zip.readUInt16LE(local+28);
  if(offset+compressed>start)throw Error('Truncated map');
  const raw=zip.subarray(offset,offset+compressed),bytes=method===0?raw:method===8?inflateRawSync(raw,{maxOutputLength:32*1024*1024}):null;
  if(!bytes||bytes.length!==length||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('Invalid JPEG '+filename);
  out.set(channel,bytes);
 }
 for(const c of channels)if(!out.has(c))throw Error(id+': missing '+c);
 return out;
}
