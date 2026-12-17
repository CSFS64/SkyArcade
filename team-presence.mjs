// Server-owned room presence. An unload hint shortens one document's lease;
// a replacement document or an already-open tab can keep the same room alive.
export const TEAM_LEASE_MS=165000,TEAM_REOPEN_GRACE_MS=16000;
const MAX_DOCUMENTS=16;
export function makeTeamPresence({now=Date.now,leaseMs=TEAM_LEASE_MS,reopenMs=TEAM_REOPEN_GRACE_MS}={}){
 const views=new Map();
 function track(id,credential){
  let p=views.get(id);
  if(!p||p.credential!==credential){
   p={credential,unclaimedUntil:now()+leaseMs,documents:new Map()};views.set(id,p);
  }
  return p;
 }
 function update(id,credential,doc,seq,closing){
  if(typeof doc!=='string'||!/^[a-f0-9]{24}$/.test(doc)||!Number.isSafeInteger(seq)||seq<0)return false;
  const t=now(),p=track(id,credential),previous=p.documents.get(doc);
  if(previous&&seq<=previous.seq)return true;
  if(!previous&&closing)return true;
  if(!previous&&p.documents.size>=MAX_DOCUMENTS){
   const oldest=[...p.documents].sort((a,b)=>a[1].until-b[1].until)[0];
   p.documents.delete(oldest[0]);
  }
  p.unclaimedUntil=0;
  p.documents.set(doc,{seq,until:closing?t+reopenMs:t+leaseMs});
  return true;
 }
 function expired(ids,credentialFor){
  const t=now(),members=new Set(ids),out=[];
  for(const id of views.keys())if(!members.has(id))views.delete(id);
  for(const id of members){
   const credential=credentialFor(id);
   const p=track(id,credential);
   if(p.unclaimedUntil>t||[...p.documents.values()].some(doc=>doc.until>t))continue;
   out.push(id);
  }
  return out;
 }
 return {update,expired,forget:id=>views.delete(id)};
}
