// Procedural RGBA texture pixels for fences (no Three.js; rows run bottom-up like a DataTexture).
const fract=n=>n-Math.floor(n),rnd=(a,b,c=0)=>fract(Math.sin(a*127.1+b*311.7+c*74.7)*43758.5453);
// One metre of picket fence, 1.5 m high: seven painted boards with pointed tops, two rails behind.
// Light neutral grey with grain, tinted by vertex colour; alpha cuts the gaps.
export function picketPixels(W=128,H=192){
 const px=new Uint8Array(W*H*4),boards=7,pitch=W/boards,board=pitch*.66;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=(y*W+x)*4,b=Math.floor(x/pitch),bx=x-b*pitch-(pitch-board)/2,inBoard=bx>=0&&bx<board,v=y/H;
  const tipH=board*.55,top=H-2-(rnd(b,1)*3),tip=top-tipH,edge=Math.abs(bx-board/2)/(board/2);
  let a=0,c=0;
  if(inBoard&&(y<tip||(y<top&&edge<1-(y-tip)/tipH))){a=255;const grain=.86+.1*rnd(b,Math.floor(y/3))+.06*Math.sin(bx*.9+b*2.1+v*7);c=(edge>.82?.78:1)*grain;
   if(y<H*.04)c*=.62+.4*(y/(H*.04));}
  else{const rail=(Math.abs(v-.24)<.03)||(Math.abs(v-.78)<.03);if(rail){a=255;c=.58+.06*rnd(x,y);}}
  const g=Math.round(Math.min(1,c)*232);px[i]=g;px[i+1]=g;px[i+2]=Math.round(g*.97);px[i+3]=a;
 }
 return {data:px,width:W,height:H};
}
// Half a metre of chain-link mesh: diamond wires of galvanised steel, alpha elsewhere.
export function chainPixels(W=128,H=128){
 const px=new Uint8Array(W*H*4),cells=9;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=(y*W+x)*4,u=x/W*cells,v=y/H*cells,d1=Math.abs(fract(u+v)-.5),d2=Math.abs(fract(u-v)-.5);
  const wire=Math.min(.5-d1,.5-d2)<.07||Math.min(d1,d2)<.07;
  const g=Math.round(170+40*rnd(x,y));px[i]=g;px[i+1]=g;px[i+2]=g+6>255?255:g+6;px[i+3]=wire?255:0;
 }
 return {data:px,width:W,height:H};
}
