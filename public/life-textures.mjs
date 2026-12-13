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
// Vegetable plants for garden rows: a low leafy clump (potato/beet) and a corn stalk with arching leaves.
export function leafyPixels(W=64,H=64,seed=1){
 const px=new Uint8Array(W*H*4);
 for(let k=0;k<26;k++){const cx=W*(.18+.64*rnd(k,seed)),cy=H*(.12+.62*rnd(k,seed+1)*rnd(k,seed+5)),rx=W*(.07+.06*rnd(k,seed+2)),ry=H*(.05+.05*rnd(k,seed+3)),g=.65+.35*rnd(k,seed+4);
  for(let y=Math.max(0,Math.floor(cy-ry));y<Math.min(H,cy+ry);y++)for(let x=Math.max(0,Math.floor(cx-rx));x<Math.min(W,cx+rx);x++){const d=((x-cx)/rx)**2+((y-cy)/ry)**2;if(d>1)continue;const i=(y*W+x)*4,shade=g*(.82+.18*(1-d));
   px[i]=Math.round(66*shade);px[i+1]=Math.round(112*shade);px[i+2]=Math.round(46*shade);px[i+3]=255;}}
 for(let i=0;i<px.length;i+=4)if(!px[i+3]){px[i]=64;px[i+1]=118;px[i+2]=48;}
 return {data:px,width:W,height:H};
}
export function cornPixels(W=64,H=128){
 const px=new Uint8Array(W*H*4),put=(x,y,c)=>{x=Math.round(x);y=Math.round(y);if(x<0||y<0||x>=W||y>=H)return;const i=(y*W+x)*4;px[i]=c[0];px[i+1]=c[1];px[i+2]=c[2];px[i+3]=255;};
 for(let y=0;y<H*.92;y++)for(let dx=-1.5;dx<=1.5;dx+=.5)put(W/2+dx,y,[96,128,58]);
 for(let k=0;k<9;k++){const y0=H*(.15+.08*k),dir=k%2?1:-1,len=W*(.32+.12*rnd(k,9));
  for(let t=0;t<1;t+=.01){const x=W/2+dir*len*t,y=y0+H*.18*t-H*.26*t*t,w=2.4*(1-t)+.6;for(let dy=-w;dy<=w;dy+=.5)put(x,y+dy,[88+20*t,140-10*t,56]);}}
 for(let y=H*.9;y<H;y++)for(let dx=-2;dx<=2;dx+=.5)put(W/2+dx,y,[190,160,70]);
 for(let i=0;i<px.length;i+=4)if(!px[i+3]){px[i]=90;px[i+1]=128;px[i+2]=56;}
 return {data:px,width:W,height:H};
}
// Pavements: one metre of 0.5 m concrete slabs with seams, chipped corners and tone per slab.
export function slabPixels(W=128,H=128){
 const px=new Uint8Array(W*H*4),n=2;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=(y*W+x)*4,sx=Math.floor(x/(W/n)),sy=Math.floor(y/(H/n)),fx=x%(W/n),fy=y%(H/n),edge=Math.min(fx,fy,W/n-1-fx,H/n-1-fy);
  const tone=.86+.16*rnd(sx,sy,3),grain=.93+.12*rnd(x,y,4)+.04*Math.sin(x*.7+y*.3);
  let c=180*tone*grain;if(edge<1.2)c*=.52;else if(edge<2.4)c*=.82;
  if(rnd(sx*7+Math.floor(fx/9),sy*5+Math.floor(fy/9),6)<.025)c*=.78;
  px[i]=Math.min(255,c*1.02);px[i+1]=Math.min(255,c);px[i+2]=Math.min(255,c*.95);px[i+3]=255;
 }
 return {data:px,width:W,height:H};
}
// Paving stones (one metre): staggered 20 x 10 cm blocks in two greys and a red-brown.
export function paverPixels(W=128,H=128){
 const px=new Uint8Array(W*H*4),bw=W/5,bh=H/10;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=(y*W+x)*4,row=Math.floor(y/bh),off=(row%2)*bw/2,bx=Math.floor((x+off)/bw),fx=(x+off)%bw,fy=y%bh,edge=Math.min(fx,fy,bw-1-fx,bh-1-fy);
  const k=rnd(bx,row,8),base=k<.12?[150,92,78]:k<.55?[170,166,158]:[140,138,132],g=.9+.14*rnd(x,y,9);
  const m=edge<1?.55:edge<2?.85:1;for(let c=0;c<3;c++)px[i+c]=Math.min(255,base[c]*g*m);px[i+3]=255;
 }
 return {data:px,width:W,height:H};
}
