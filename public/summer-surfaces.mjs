// Summer Nostalgic Realism. World-space fragments, shared by all near tiles.
// Reuse resident mip chains. These snippets are only compiled for walking.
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
   diffuseColor.rgb=mix(diffuseColor.rgb,turf,closeUp*grassZone);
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
    float fresh=.92-.56*smoothstep(.53,.75,age);
    vec3 finish=texture2D(intactRoad,vMapUv*1.36).rgb;
    diffuseColor.rgb=mix(diffuseColor.rgb,finish*${key==='roadCracked'?'1.14':'.82'},fresh*(1.-band));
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
