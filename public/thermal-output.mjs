import * as THREE from '/vendor/three.module.js';
import {THERMAL_SENSOR,THERMAL_PALETTES,THERMAL_PALETTE_LABELS,THERMAL_VERTEX,THERMAL_FRAGMENT,THERMAL_STATS_FRAGMENT,decodeStat,agcStep,equalizeCurve,percentile} from './thermal.mjs';
// Renders the scene at sensor resolution (temperature in the green channel). A small read-back grid drives the
// AGC: a smoothed range plus a plateau-equalised tone curve over the sky-excluded region of interest. The final
// pass applies optics blur, detector noise, the curve, digital detail enhancement and the palette.
export function makeThermalOutput(renderer,timed=(name,fn)=>fn()){
 const S=THERMAL_SENSOR,[gw,gh]=S.statsGrid,BINS=256;
 const target=new THREE.WebGLRenderTarget(Math.round(S.width*S.supersample),Math.round(S.height*S.supersample),{
  type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:true,stencilBuffer:false,samples:0});
 target.texture.colorSpace=THREE.LinearSRGBColorSpace;
 const statsTarget=new THREE.WebGLRenderTarget(gw,gh,{type:THREE.UnsignedByteType,format:THREE.RGBAFormat,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthBuffer:false});
 const curveData=new Float32Array(BINS);for(let i=0;i<BINS;i++)curveData[i]=i/(BINS-1);
 const curve=new THREE.DataTexture(curveData,BINS,1,THREE.RedFormat,THREE.FloatType);curve.minFilter=curve.magFilter=THREE.NearestFilter;curve.needsUpdate=true;
 const camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
 const quad=material=>{const scene=new THREE.Scene(),mesh=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);mesh.frustumCulled=false;scene.add(mesh);return scene;};
 const uniforms={sceneColor:{value:target.texture},thermalCurve:{value:curve},sensor:{value:new THREE.Vector2(S.width,S.height)},thermalLo:{value:-.1},thermalHi:{value:.3},thermalPalette:{value:0},thermalTime:{value:0},
  thermalNoise:{value:S.noiseK/100},thermalDdeGain:{value:S.ddeGain},thermalDdeRef:{value:S.ddeRefK/100},thermalVignette:{value:S.vignette},
  thermalHaloR:{value:new THREE.Vector2(...S.haloRadii)},thermalHaloGain:{value:new THREE.Vector2(...S.haloGain)}};
 const finalScene=quad(new THREE.ShaderMaterial({uniforms,vertexShader:THERMAL_VERTEX,fragmentShader:THERMAL_FRAGMENT,depthTest:false,depthWrite:false,toneMapped:false}));
 const statsScene=quad(new THREE.ShaderMaterial({uniforms:{sceneColor:{value:target.texture},grid:{value:new THREE.Vector2(gw,gh)}},vertexShader:THERMAL_VERTEX,fragmentShader:THERMAL_STATS_FRAGMENT,depthTest:false,depthWrite:false,toneMapped:false}));
 const buffer=new Uint8Array(gw*gh*4);
 // Read-back row 0 is the bottom of the frame; the top skyROI rows weigh less in the histogram.
 const roiRows=Math.max(1,Math.round(gh*(1-S.skyROI))),weights=new Float32Array(gw*gh).map((_,i)=>Math.floor(i/gw)<roiRows?1:S.skyWeight);
 let palette=0,frame=0,lastStats=-Infinity,lastAgc=null,reading=false,failures=0,spotC=null,generation=0,range={lo:-.1,hi:.3},fresh=true;
 function setRange(r){range={lo:r.lo,hi:r.hi};uniforms.thermalLo.value=range.lo;uniforms.thermalHi.value=range.hi;}
 function consume(now){
  const all=new Float64Array(gw*gh),max=new Float64Array(gw*gh);
  for(let i=0;i<all.length;i++){all[i]=decodeStat(buffer[i*4],buffer[i*4+1]);max[i]=decodeStat(buffer[i*4+2],buffer[i*4+3]);}
  const dt=lastAgc===null?1:Math.min(1,(now-lastAgc)/1000);lastAgc=now;
  setRange(agcStep(range,all,fresh?10:dt,undefined,max));
  // The linear share starts at the ground's coldest few percent (lower rows), not at the sky.
  const ground=Float64Array.from(all.subarray(0,roiRows*gw)).sort();
  const linearFrom=Math.min(range.hi-S.minSpanK/100,Math.max(range.lo,percentile(ground,S.groundPercentile)-.01));
  const next=equalizeCurve(all,range.lo,range.hi,{bins:BINS,weights,linearFrom});
  const k=fresh?1:1-Math.exp(-dt/S.curveTau);
  for(let i=0;i<BINS;i++)curveData[i]+=(next[i]-curveData[i])*k;
  curve.needsUpdate=true;fresh=false;
  // Centre spot meter: the four grid cells around the crosshair.
  const cx=gw/2,cy=gh/2;let sum=0;for(const [x,y] of [[cx-1,cy-1],[cx,cy-1],[cx-1,cy],[cx,cy]])sum+=all[y*gw+x];
  spotC=sum/4*100;
 }
 async function read(now,g){
  reading=true;
  try{
   if(renderer.readRenderTargetPixelsAsync)await renderer.readRenderTargetPixelsAsync(statsTarget,0,0,gw,gh,buffer);
   else renderer.readRenderTargetPixels(statsTarget,0,0,gw,gh,buffer);
   if(g===generation){consume(now);failures=0;}
  }catch(e){if(++failures===3)console.warn('Thermal AGC read-back unavailable; using a climate-based linear range',e);}
  finally{reading=false;}
 }
 function linearCurve(){for(let i=0;i<BINS;i++)curveData[i]=i/(BINS-1);curve.needsUpdate=true;}
 return {
  // Start from a sensible window so the first frames are not blank while statistics arrive.
  reset(air){generation++;lastAgc=null;lastStats=-Infinity;spotC=null;failures=0;fresh=true;linearCurve();setRange({lo:(air-12)/100,hi:(air+18)/100});},
  setAir(air){if(failures>=3&&Number.isFinite(air)){linearCurve();setRange({lo:(air-12)/100,hi:(air+18)/100});}},
  cycle(){palette=(palette+1)%THERMAL_PALETTES.length;uniforms.thermalPalette.value=palette;return THERMAL_PALETTES[palette];},
  info(){const id=THERMAL_PALETTES[palette];return {loC:range.lo*100,hiC:range.hi*100,spotC,palette:id,label:THERMAL_PALETTE_LABELS[id]};},
  render(scene,camera3d,now,statsOut){
   const prior=renderer.getRenderTarget();
   renderer.setRenderTarget(target);
   try{timed('thermalScene',()=>renderer.render(scene,camera3d));if(statsOut)Object.assign(statsOut,renderer.info.render);}finally{renderer.setRenderTarget(prior);}
   if(!reading&&failures<3&&now-lastStats>=100){
    lastStats=now;
    renderer.setRenderTarget(statsTarget);try{timed('thermalStats',()=>renderer.render(statsScene,camera));}finally{renderer.setRenderTarget(prior);}
    read(now,generation);
   }
   uniforms.thermalTime.value=(frame++%997)*.61803;
   renderer.setRenderTarget(null);timed('thermalPost',()=>renderer.render(finalScene,camera));
  },
  dispose(){target.dispose();statsTarget.dispose();curve.dispose();for(const s of [finalScene,statsScene])s.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});}
 };
}
