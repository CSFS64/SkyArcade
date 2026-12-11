// Block-level damage model for the simulated video link. Pure logic, no DOM, so node tests can run it.
// It imitates what an H.264 link does when packets are lost:
//  1. a lost packet wipes out a run of macroblocks and the decoder hides the hole by repeating the old picture (FROZEN);
//  2. the next P-frames still predict from that wrong picture, so those blocks slide along with the scene motion
//     and only slowly pick up new detail (SMEAR);
//  3. the damage stays until intra refresh or the next IDR frame repairs it, so blocks pop back one by one or all at once.
// Inputs are only time, user settings and a motion estimate taken from the rendered pixels.
export const MB=16,FROZEN=1,SMEAR=2,IDR_MS=2000;
const PATCH_RATIO=.5;        // share of loss events that are rectangular patches instead of raster-order runs
const LEAK=[.025,.055,.10];  // per-frame share of new picture leaking into a stale block; tiers make blocks drift out of sync
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const expo=(rng,mean)=>-Math.log(1-rng())*mean;

// settings used: blocks (0-100 severity), burst (mean bad-link duration, ms), heal (0-100 refresh speed).
export function createLinkModel(width,height,rng=Math.random){
 const cols=Math.ceil(width/MB),rows=Math.ceil(height/MB),n=cols*rows,sliceMbs=cols*2;
 const mode=new Uint8Array(n),tier=new Uint8Array(n);
 let bad=false,badUntil=0,last=null,nextIdr=0,quality=1,pendingRate=null,damaged=0;
 function corrupt(i){if(!mode[i])damaged++;mode[i]=FROZEN;tier[i]=Math.floor(rng()*3);}
 // Called once per presented frame. Returns the damaged rectangles to paint over the freshly decoded picture.
 function step(now,s){
  const dt=last===null?0:clamp(now-last,0,250);last=now;
  const sev=clamp(s.blocks/100,0,1);
  if(sev===0&&bad){bad=false;pendingRate=1;}
  // Bursty link: a two-state good/bad chain, so damage arrives in clusters instead of independent coin flips.
  if(!bad){
   if(sev>0&&rng()<1-Math.exp(-sev*dt/1000)){bad=true;badUntil=now+Math.max(200,expo(rng,s.burst));pendingRate=.12+.25*rng();}
  }else if(now>=badUntil){bad=false;pendingRate=1;}
  // Picture quality falls fast when the link drops and recovers slowly, like a rate controller.
  quality+=((bad?.3:1)-quality)*(1-Math.exp(-dt/(bad?120:900)));
  // Blocks lost last frame are now stale blocks that keep predicting from the wrong picture.
  if(damaged)for(let i=0;i<n;i++)if(mode[i]===FROZEN)mode[i]=SMEAR;
  // Repair: an IDR frame repairs everything it reaches (losses below can still hit the IDR itself);
  // otherwise blocks are intra-refreshed one at a time.
  if(now>=nextIdr){nextIdr=now+IDR_MS;if(damaged){mode.fill(0);damaged=0;}}
  else if(damaged){
   const p=.01+.07*clamp(s.heal/100,0,1);
   for(let i=0;i<n;i++)if(mode[i]&&rng()<p){mode[i]=0;damaged--;}
  }
  // New loss events only while the link is bad.
  if(bad){
   const events=rng()<.55+.4*sev?1+Number(rng()<.45)+Number(rng()<.2):0;
   for(let e=0;e<events;e++){
    const at=Math.floor(rng()*n);
    if(rng()<PATCH_RATIO){
     const bw=2+Math.floor(rng()*(3+5*sev)),bh=2+Math.floor(rng()*(2+4*sev)),c0=at%cols,r0=Math.floor(at/cols);
     for(let r=r0;r<Math.min(rows,r0+bh);r++)for(let c=c0;c<Math.min(cols,c0+bw);c++)corrupt(r*cols+c);
    }else{
     // From the lost packet to the end of its slice, in raster order.
     const len=1+Math.floor(expo(rng,16+60*sev)),end=Math.min(n,(Math.floor(at/sliceMbs)+1)*sliceMbs);
     for(let i=at;i<Math.min(end,at+len);i++)corrupt(i);
    }
   }
  }
  const runs=[];
  if(damaged)for(let r=0;r<rows;r++){
   for(let c=0;c<cols;){
    const i=r*cols+c,m=mode[i];
    if(!m){c++;continue}
    const t=m===SMEAR?tier[i]:0;let c2=c+1;
    while(c2<cols&&mode[r*cols+c2]===m&&(m===FROZEN||tier[r*cols+c2]===t))c2++;
    runs.push({mode:m,x:c*MB,y:r*MB,w:Math.min(width,c2*MB)-c*MB,h:Math.min(height,(r+1)*MB)-r*MB,leak:LEAK[t]});
    c=c2;
   }
  }
  const rate=pendingRate;pendingRate=null;
  // rate: null, or a new target bitrate scale (only on link state changes); quality: smooth 0-1 picture quality.
  return {runs,quality,rate,bad};
 }
 return {step,get damaged(){return damaged}};
}

// Global motion between two grayscale thumbnails (w*h bytes each), in thumbnail pixels.
// Content moved by (dx,dy) from prev to cur: cur(x,y)=prev(x-dx,y-dy). Sub-pixel by parabola fit.
export function estimateShift(prev,cur,w,h,range=4){
 const size=2*range+1,sad=new Float64Array(size*size).fill(Infinity);
 let best=Infinity,bx=0,by=0;
 for(let my=-range;my<=range;my++)for(let mx=-range;mx<=range;mx++){
  let sum=0,count=0;
  for(let y=Math.max(0,my);y<Math.min(h,h+my);y++){
   const row=y*w,prow=(y-my)*w-mx;
   for(let x=Math.max(0,mx);x<Math.min(w,w+mx);x++){sum+=Math.abs(cur[row+x]-prev[prow+x]);count++}
  }
  // Tiny bias toward "no motion" so flat sky does not report a random shift.
  const v=sum/count+.05*(Math.abs(mx)+Math.abs(my));
  sad[(my+range)*size+mx+range]=v;
  if(v<best){best=v;bx=mx;by=my}
 }
 const at=(x,y)=>sad[(y+range)*size+x+range];
 const refine=(a,b,c)=>{const d=a-2*b+c;return d>1e-9?clamp(.5*(a-c)/d,-.5,.5):0};
 return {
  dx:bx+(Math.abs(bx)<range?refine(at(bx-1,by),at(bx,by),at(bx+1,by)):0),
  dy:by+(Math.abs(by)<range?refine(at(bx,by-1),at(bx,by),at(bx,by+1)):0)
 };
}
