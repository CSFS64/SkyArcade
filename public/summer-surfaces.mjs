// Summer Nostalgic Realism. World-space fragments, shared by all near tiles.
// Reuse resident mip chains. These snippets are only compiled for walking.
// One resident texture per walking scene. A tile can be compiled before
// the walker is ready. A zero inverse width disables the extra blend.
export function turfUniforms(scene){
 return scene.userData.walkTurf??={
  turfMask:{value:null},turfWindow:{value:new Float32Array(3)}
 };
}

// The same 1 m sample drives soil exposure, herb density and blade colour.
// R dry fraction, G exposed earth, B valid soft ground, A live cover.
export function writeTurfSample(mask,offset,density,dry,clump,cover){
 if(density<=0||cover>=1){mask.fill(0,offset,offset+4);return;}
 const t=Math.max(0,Math.min(1,(.43-clump+.10*dry)/.34));
 const bare=Math.min(1,t*t*(3-2*t)*.94+cover*.95);
 const live=density*(1-.22*dry)*(1-bare)*(1-cover*.46);
 mask[offset]=Math.round(dry*255);
 mask[offset+1]=Math.round(bare*255);
 mask[offset+2]=255;
 mask[offset+3]=Math.round(live*255);
}
export const MEADOW_DETAIL = `
  float closeUp=1.-smoothstep(9.,43.,length(vViewPosition)/summerRange);
  if(closeUp>0.){
   vec2 grainUV=mat2(.6,.8,-.8,.6)*wp;
   float fleck=groundNoise(wp*3.7+3.2);
   float tuft=n3*.42+n4*.32+fleck*.26;
   float wear=smoothstep(.53,.78,tuft+.18*shoulder);
   float grassZone=veg*(1.-bare);
   float straw=smoothstep(.52,.76,n2*.40+(1.-n4)*.35+fleck*.25)*(.28+.72*dry);
   vec3 blades=texture(photo_ground,vec3(grainUV/1.28,2.)).rgb;
   float bladeLight=clamp(dot(blades,luma)/.121,.47,1.62);
   vec3 turf=diffuseColor.rgb*mix(1.,bladeLight,.44*photoNearReady.x);
   turf=mix(turf,vec3(.196,.158,.077)*bladeLight,.46*straw*photoNearReady.x);
   vec3 loam=texture(photo_ground,vec3(grainUV/.97,4.)).rgb;
   turf=mix(turf,loam*vec3(.86,.81,.74),wear*.52*photoNearReady.z);
   vec2 texel=(wp-turfWindow.xy+.5)*turfWindow.z;
   vec4 cover=texture2D(turfMask,texel);
   // Stay inside the moving window even the frame before it recentres.
   float influence=(1.-smoothstep(17.,29.,length(vViewPosition)/summerRange))
      *step(.001,turfWindow.z)*cover.b*(1.-roadCore)*(1.-rock);
   float patchiness=(fleck-.5)*.42+(n4-.5)*.26+(bladeLight-1.)*.14;
   float soil=smoothstep(.18,.83,cover.g+patchiness);
   vec3 roots=mix(vec3(.081,.114,.041),vec3(.174,.151,.065),cover.r);
   vec3 sod=mix(turf,roots*bladeLight,.54)*mix(1.,.85,cover.a);
   float soilGrain=clamp(dot(loam,luma)/.13,.48,1.67);
   vec3 dust=mix(vec3(.116,.087,.052),vec3(.178,.142,.095),n3)*soilGrain;
   vec3 bankSoil=mix(sod,dust,soil*.88);
   diffuseColor.rgb=mix(diffuseColor.rgb,turf,closeUp*grassZone);
   diffuseColor.rgb=mix(diffuseColor.rgb,bankSoil,influence*photoNearReady.x*photoNearReady.z);
   float bank=clamp(shoulder*1.5+bare*.42,0.,1.)*(1.-roadCore);
   float chips=clamp(dot(texture2D(photo_gravel,grainUV/1.23).rgb,luma)/max(photoRefRoad.z,.01),.4,1.84);
   vec3 gritColor=mix(vec3(.14,.115,.083),vec3(.174,.165,.148),fleck)*chips;
   diffuseColor.rgb=mix(diffuseColor.rgb,gritColor,bank*closeUp*photoRoadReady.z*(.23+.38*wear));
  }`;

// Soft banks, shallow hollows and granular relief using the existing normal map.
// Perturb in view space after the terrain's ordinary tangent-space normal.
export const MEADOW_NORMAL = `
  float reliefFade=(1.-smoothstep(6.,34.,length(vViewPosition)/summerRange))*(1.-normalRoad)*maskReady;
  #ifdef USE_NORMALMAP
  if(reliefFade>.001){
   vec2 micro=texture2D(normalMap,tileWorld.xz/1.68).xy*2.-1.;
   vec2 hollow=texture2D(normalMap,tileWorld.xz/8.41).xy*2.-1.;
   vec2 tilt=(micro*.43+hollow*.31)*reliefFade;
   normal=normalize(normal+mat3(viewMatrix)*vec3(tilt.x,0.,tilt.y));
  }
  #endif`;

// An occasional flush repair, sealed hairline seam and loose aggregate.
// The seam is limited to isolated pieces, never a grid or a network of potholes.
export function streetFinish(key,intact=false) {
 const paved=['roadClean','roadWorn','roadCracked','roadConcrete','asphalt','patchAsphalt'].includes(key);
 const loose=key==='gravel'||key==='dirt';
 if(!loose&&!paved)return '';
 return `
    ${intact?`
    float age=edgeNoise(w*.116)*.72+edgeNoise(w*.53)*.28;
    float fresh=${key==='patchAsphalt'?'.80':'.92'}-.56*smoothstep(.53,.75,age);
    vec3 finish=texture2D(intactRoad,vMapUv*1.36).rgb;
    diffuseColor.rgb=mix(diffuseColor.rgb,finish*${key==='roadCracked'?'1.14':key==='patchAsphalt'?'1.17':'.82'},fresh*(1.-band));
    `:''}
    float nearWear=1.-smoothstep(10.,52.,length(vViewPosition)/summerRange);
    if(nearWear>.001){
     vec2 localUV=mat2(.8,.6,-.6,.8)*w;
     float chips=edgeNoise(localUV*19.);
     float grain=edgeNoise(w*6.3);
     float zone=edgeNoise(w*.42);
     diffuseColor.rgb*=1.+nearWear*((zone-.5)*.18+(chips-.5)*.23);
     ${paved?`
     vec2 cell=floor(w/7.);
     vec2 p=fract(w/7.)*7.-3.5;
     float seed=edgeHash(cell+5.);
     vec2 q=abs(mix(p,p.yx,step(.5,seed)))-vec2(.42+.68*seed,1.06+.61*seed);
     float border=max(q.x,q.y)+(grain-.5)*.13+(chips-.5)*.046;
     float refill=(1.-smoothstep(-.023,.023,border))*step(.73,edgeHash(cell+19.));
     float seam=abs(p.x+.48*p.y+.36*(zone-.5)+.19*(grain-.5)+.05*(chips-.5));
     float fissure=(1.-smoothstep(.005,.024,seam))*(1.-smoothstep(.6,2.4,abs(p.y)))*step(.64,edgeHash(cell+31.));
     diffuseColor.rgb*=1.-nearWear*(refill*(.17+.09*grain)+(1.-refill)*fissure*.32);
     `:`
     float stones=smoothstep(.63,.78,chips)*smoothstep(.32,.67,grain);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.23,.212,.18),nearWear*stones*.52);
     `}
    }`;
}
