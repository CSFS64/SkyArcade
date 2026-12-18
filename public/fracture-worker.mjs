// Fracturing off the main thread (destruction.mjs). In: an element's box and triangle soups (building frame).
// Out: its pieces, every vertex relative to the piece's centre (building axes, scaled), ready to draw.
import {fracture} from './fracture.mjs';

export function fracturePieces({box,sources,opts,scale=1}){
 const map=new Map(sources.map(([key,layout,stride,data,count])=>[key,{layout,stride,data,count}]));
 const pieces=fracture(box,map,opts),out=[],transfer=[];
 for(const f of pieces){
  const c=f.centroid,parts=[];
  for(const [key,soup] of f.parts){if(!soup.count)continue;
   const st=soup.stride,data=soup.data.slice(0,soup.count*st);
   for(let i=0;i<soup.count;i++){const o=i*st;data[o]=(data[o]-c[0])*scale;data[o+1]=(data[o+1]-c[1])*scale;data[o+2]=(data[o+2]-c[2])*scale;}
   parts.push([key,soup.layout,st,data,soup.count]);transfer.push(data.buffer);}
  out.push({centroid:c,hull:f.hull.map(q=>[(q[0]-c[0])*scale,(q[1]-c[1])*scale,(q[2]-c[2])*scale]),size:f.size.map(v=>v*scale),volume:f.volume*scale**3,parts});
 }
 return {pieces:out,transfer};
}

if(typeof self!=='undefined'&&typeof window==='undefined'&&typeof self.postMessage==='function'){
 self.onmessage=({data})=>{const {pieces,transfer}=fracturePieces(data);self.postMessage({id:data.id,pieces},transfer);};
}
