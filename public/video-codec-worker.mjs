// Generic local video preview. No world, position, radio or networking inputs.
let encoder,decoder,generation=0,config,ready=false,first=true,lastKey=-Infinity,ending=false;
const encodeTimes=new Map(),decodeTimes=new Map();
function mark(map,t){map.set(t,performance.now());if(map.size>64)map.delete(map.keys().next().value)}
function elapsed(map,t){const start=map.get(t);map.delete(t);return start===undefined?null:performance.now()-start}
function closeCodecs(){ready=false;encodeTimes.clear();decodeTimes.clear();for(const c of [encoder,decoder])try{if(c&&c.state!=='closed')c.close()}catch{}encoder=decoder=null;}
function fail(g,error){if(g!==generation)return;closeCodecs();postMessage({type:'error',generation:g,message:String(error?.message||error)});}
async function init(m){
 closeCodecs();generation=m.generation;const g=generation;
 try{
  if(typeof VideoEncoder==='undefined'||typeof VideoDecoder==='undefined')throw Error('WebCodecs unavailable');
  let selected=null;
  for(const codec of ['avc1.640033','avc1.4d0033','avc1.420033']){
   const candidate={codec,width:m.width,height:m.height,bitrate:m.bitrate,framerate:m.fps,latencyMode:'realtime',bitrateMode:'variable',avc:{format:'avc'},hardwareAcceleration:'prefer-hardware'};
   try{const support=await VideoEncoder.isConfigSupported(candidate);if(g!==generation)return;if(support.supported){selected=candidate;break}}catch{}
  }
  if(!selected)throw Error('AVC encoder not supported for this viewport');
  config=selected;first=true;lastKey=-Infinity;ending=false;
  decoder=new VideoDecoder({output(frame){if(g!==generation||!ready){frame.close();return}try{postMessage({type:'decoded',generation:g,frame,ms:elapsed(decodeTimes,frame.timestamp)},[frame])}catch{frame.close()}},error:e=>fail(g,e)});
  encoder=new VideoEncoder({output(chunk,metadata){
   if(g!==generation||!ready)return;
   try{
    if(metadata?.decoderConfig)decoder.configure({...metadata.decoderConfig,optimizeForLatency:true,hardwareAcceleration:'prefer-hardware'});
    if(decoder.state!=='configured')throw Error('Missing AVC decoder configuration');
    const ms=elapsed(encodeTimes,chunk.timestamp);mark(decodeTimes,chunk.timestamp);decoder.decode(chunk);
    postMessage({type:'bytes',generation:g,bytes:chunk.byteLength,ms});
   }catch(e){fail(g,e)}
  },error:e=>fail(g,e)});
  encoder.configure(config);ready=true;postMessage({type:'ready',generation:g,codec:config.codec});
 }catch(e){fail(g,e)}
}
// Flush encoding first, then decoding: decoded outputs precede the drain acknowledgement.
async function flush(g){
 if(g!==generation||ending)return;
 ending=true;const enc=encoder,dec=decoder;
 try{
  if(ready&&enc?.state==='configured')await enc.flush();
  if(g!==generation||!ready)return;
  if(dec?.state==='configured')await dec.flush();
  if(g===generation&&ready)postMessage({type:'drained',generation:g});
 }catch(e){fail(g,e)}
}
self.onmessage=({data:m})=>{
 if(m.type==='init'){init(m);return}
 if(m.type==='flush'){void flush(m.generation);return}
 if(m.type==='rate'&&m.generation===generation&&ready&&!ending){
  try{config={...config,bitrate:m.bitrate};encoder.configure(config);first=true}catch(e){fail(generation,e)}return;
 }
 if(m.type!=='frame')return;
 const f=m.frame;
 try{
  if(m.generation!==generation||!ready||ending)return;
  if(!m.terminal&&(encoder.encodeQueueSize>=2||decoder.decodeQueueSize>=4)){postMessage({type:'dropped',generation});return}
  const keyFrame=first||f.timestamp-lastKey>=2000000;
  mark(encodeTimes,f.timestamp);encoder.encode(f,{keyFrame});first=false;if(keyFrame)lastKey=f.timestamp;
 }catch(e){fail(m.generation,e)}
 finally{f.close();postMessage({type:'ack',generation:m.generation})}
};
