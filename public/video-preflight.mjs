// Browser-local generic AVC compatibility and resolution test. Uses synthetic pixels only.
import {videoDimensions} from './video-preview.mjs';
export function candidateSizes(w,h,settings){
 const bounds=videoDimensions(w,h,settings.maxWidth,settings.maxHeight);
 const tiers=settings.autoResolution?[[1920,1080],[1280,720],[960,540],[640,360]]:[[bounds.width,bounds.height]];
 const seen=new Set(),out=[];
 for(const [x,y] of tiers){
  const size=videoDimensions(bounds.width,bounds.height,x,y),key=size.width+'x'+size.height;
  if(!seen.has(key)){seen.add(key);out.push(size);}
 }
 return out;
}
const PROBE_MS=1400;
export function usableSample(s,fps){
 const minFrames=Math.ceil(fps*PROBE_MS/1000*.85);
 return s.decoded>=minFrames&&s.decoded>=Math.ceil(s.sent*.85)&&s.p90<=180&&s.mean<=120;
}
// A successful real AVC round-trip is required; slow/off/unsupported are not admission.
export function canEnterWorld(result){return result?.status==='pass'&&Number.isFinite(result.sample?.width)&&Number.isFinite(result.sample?.height)&&result.sample.width>=2&&result.sample.height>=2;}
export function tutorialPath(ua='',brave=false){
 const mobile=/Android|iPhone|iPad|iPod/i.test(ua);
 let section='general';
 if(/iPhone|iPad|iPod/i.test(ua))section='mobile';
 else if(/Edg/i.test(ua))section='edge';
 else if(/Firefox|FxiOS/i.test(ua))section='firefox';
 else if(/OPR|Opera/i.test(ua))section='opera';
 else if(brave||/Brave/i.test(ua))section='brave';
 else if(/Chrome|Chromium|CriOS/i.test(ua))section='chrome';
 else if(/Safari/i.test(ua))section='safari';
 else if(mobile)section='mobile';
 return '/hardware-acceleration.html#'+section;
}
export function graphicsInfo(gl){
 try{const e=gl.getExtension('WEBGL_debug_renderer_info');return e?String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)):'浏览器未公开设备名称';}catch{return '浏览器未公开设备名称';}
}
export function browserHelp(ua=navigator.userAgent){
 const safari=/Safari/i.test(ua)&&!/Chrome|Chromium|Edg|OPR|CriOS|FxiOS/i.test(ua);
 const mobile=/Android|iPhone|iPad|iPod/i.test(ua);
 let browser='Chrome / Chromium：设置 → 系统 → 使用图形加速（如果可用），重新启动；地址栏 chrome://gpu 检查 Video Encode、Video Decode、WebGL。';
 if(/Edg/i.test(ua))browser='Edge：设置 → 系统和性能 → 使用图形加速（如果可用），重新启动；地址栏 edge://gpu 检查 Video Encode、Video Decode、WebGL。';
 else if(/Firefox|FxiOS/i.test(ua))browser='Firefox：设置 → 常规 → 性能，取消使用推荐的性能设置，启用可用的硬件加速，重新启动；about:support 查看图形信息。若仍缺少 AVC 编码支持，可试用最新版 Chrome / Edge。';
 else if(/OPR/i.test(ua))browser='Opera：设置中搜索硬件加速并开启，重新启动；opera://gpu 查看图形状态。';
 else if(safari)browser='Safari：更新 macOS / iOS 和 Safari；Safari 没有通用的强制硬件编解码开关。若系统不支持 AVC WebCodecs，桌面可尝试其他最新版浏览器。';
 else if(/Brave/i.test(ua))browser='Brave：设置 → 系统 → 使用图形加速，重新启动；brave://gpu 检查图形状态。';
 return [mobile?'移动设备：更新系统与浏览器，关闭省电模式及其他视频应用。iOS 浏览器能力受系统限制。':browser,
  /Windows/i.test(ua)?'Windows 双显卡：设置 → 系统 → 显示 → 图形，为当前浏览器选择高性能 GPU，保存后完全退出并重新打开浏览器。任务管理器 → 性能 → GPU，分别观察 Video Encode / Decode。':'桌面设备：更新系统和显卡驱动，关闭省电模式，接通电源，重启浏览器。',
  '请通过 HTTPS 或本机 localhost / 127.0.0.1 打开。若浏览器仍不支持完整 AVC 编解码或未达到性能要求，不能进入游戏。网页不能强制指定显卡，也不能可靠读取实际编解码器硬件类型。'].join('\n');
}
export async function probeAvc(size,fps,bitrate){
 const source=document.createElement('canvas');source.width=size.width;source.height=size.height;
 const ctx=source.getContext('2d',{alpha:false});if(!ctx)throw Error('Canvas 不可用');
 const w=new Worker('/video-codec-worker.mjs',{type:'module'});
 return new Promise(resolve=>{
  let timer=null,deadline=null,done=false,sent=0,pending=0,started=0,ages=[],codec='',lastSend=0;
  const duration=PROBE_MS;
  function finish(reason=''){
   if(done)return;done=true;clearInterval(timer);clearTimeout(deadline);w.terminate();
   const sorted=ages.slice().sort((a,b)=>a-b);
   resolve({...size,sent,decoded:ages.length,mean:ages.length?ages.reduce((a,b)=>a+b,0)/ages.length:Infinity,p90:sorted.length?sorted[Math.ceil(sorted.length*.9)-1]:Infinity,codec,reason});
  }
  w.onerror=()=>finish('视频 Worker 启动失败');
  w.onmessage=({data:m})=>{
   if(done){m.frame?.close();return}
   if(m.type==='error'){finish(m.message||'编解码失败');return}
   if(m.type==='ready'){
    if(started!==0||timer!==null)return;
    codec=m.codec||'AVC';clearTimeout(deadline);started=performance.now();
    const tick=()=>{
     if(done)return;
     const now=performance.now();
     if(now-started>=duration){clearInterval(timer);timer=null;deadline=setTimeout(()=>finish(),500);return;}
     if(pending>=2)return;
     let frame;
     try{
      const n=sent;ctx.fillStyle='#354655';ctx.fillRect(0,0,size.width,size.height);
      for(let y=0;y<12;y++)for(let x=0;x<20;x++){
       ctx.fillStyle='hsl('+((x*19+y*31+n*4)%360)+' 45% '+(25+(x+y)%5*10)+'%)';
       ctx.fillRect((x*size.width/20+n*3)%size.width,y*size.height/12,size.width/20+1,size.height/12+1);
      }
      const t=Math.max(lastSend+1,Math.round(performance.now()*1000));lastSend=t;
      frame=new VideoFrame(source,{timestamp:t});w.postMessage({type:'frame',generation:1,frame},[frame]);sent++;pending++;
     }catch(e){frame?.close();finish(String(e.message||e))}
    };
    timer=setInterval(tick,1000/fps);deadline=setTimeout(()=>finish('测试超时'),duration+1200);tick();
   }else if(m.type==='ack')pending=Math.max(0,pending-1);
   else if(m.type==='decoded'){
    ages.push(Math.max(0,performance.now()-m.frame.timestamp/1000));m.frame.close();
   }
  };
  deadline=setTimeout(()=>finish('视频初始化超时'),3500);
  try{w.postMessage({type:'init',generation:1,width:size.width,height:size.height,bitrate:Math.round(bitrate*1e6),fps});}catch(e){finish(String(e.message||e))}
 });
}
export async function runVideoPreflight({w,h,settings,fps,renderer,onProgress=()=>{},probe=probeAvc,env=globalThis}){
 const gpu=graphicsInfo(renderer.getContext());
 if(!settings.enabled)return {status:'off',gpu};
 if(!env.isSecureContext)return {status:'unsupported',gpu,reason:'当前页面不是安全上下文，需要 HTTPS 或本机地址。'};
 if(!env.VideoFrame||!env.Worker)return {status:'unsupported',gpu,reason:'浏览器缺少 VideoFrame 或 Worker 支持。'};
 const attempts=[];let working=null;
 for(const size of candidateSizes(w,h,settings)){
  onProgress(size);
  let sample;
  try{sample=await probe(size,fps,settings.bitrate)}catch(e){sample={...size,sent:0,decoded:0,p90:Infinity,mean:Infinity,reason:String(e.message||e)}}
  attempts.push(sample);
  if(!sample.reason&&sample.decoded>0)working=sample;
  if(!sample.reason&&usableSample(sample,fps))return {status:'pass',gpu,sample,attempts};
 }
 return working?{status:'slow',gpu,sample:working,attempts,reason:'实际编解码可以运行，但处理速度不足。'}:{status:'unsupported',gpu,attempts,reason:attempts.at(-1)?.reason||'未能完成 AVC 编码和解码测试。'};
}
