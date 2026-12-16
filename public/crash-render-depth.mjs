// Depth snapshots belong to a camera and framebuffer, not a simulation tick.
export function makeDepthCapture(createTarget,{warn=console.warn,restoreViewport=()=>{}}={}){
 const copies=new Map();let key=null,result=null,warned=false;
 function reset(){key=null;result=null;}
 function dispose(){for(const {target} of copies.values())target.dispose();copies.clear();reset();}
 function capture(renderer,camera){
  const src=renderer.getRenderTarget(),gl=renderer.getContext();
  const draw=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),read=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  const viewport=Array.from(gl.getParameter(gl.VIEWPORT));
  const face=renderer.getActiveCubeFace?.()??0,mip=renderer.getActiveMipmapLevel?.()??0;
  const w=src?.width??0,h=src?.height??0,type=src?.depthTexture?.type??null;
  const current=[src,camera,draw,face,mip,w,h,type,...viewport];
  if(key&&current.every((v,i)=>v===key[i]))return result;
  key=current;result={valid:false,texture:null,viewport};
  if(!src?.depthBuffer||src.stencilBuffer||!camera.isPerspectiveCamera||!draw||mip!==0||w<1||h<1||
     viewport[0]<0||viewport[1]<0||viewport[2]<1||viewport[3]<1||viewport[0]+viewport[2]>w||viewport[1]+viewport[3]>h)return result;
  try{
   let slot=copies.get(src);
   if(!slot||slot.type!==type){
    slot?.target.dispose();
    slot={type,target:createTarget(w,h,type)};copies.set(src,slot);
   }
   while(copies.size>4){const oldest=copies.keys().next().value;if(oldest===src)break;copies.get(oldest).target.dispose();copies.delete(oldest);}
   const copy=slot.target;
   if(copy.width!==w||copy.height!==h)copy.setSize(w,h);
   renderer.setRenderTarget(copy);
   gl.bindFramebuffer(gl.READ_FRAMEBUFFER,draw);
   if(gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE||
      gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Incomplete depth framebuffer');
   gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.DEPTH_BUFFER_BIT,gl.NEAREST);
   if(gl.getError()!==gl.NO_ERROR)throw Error('Depth blit failed');
   result={valid:true,texture:copy.depthTexture,viewport};
  }catch(e){if(!warned){warned=true;warn('Smoke depth snapshot unavailable; using geometric occlusion:',e.message);}}
  finally{
   renderer.setRenderTarget(src,face,mip);
   gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read);
   restoreViewport(renderer,viewport);
  }
  return result;
 }
 return {capture,reset,dispose};
}
// Leave two empty voxels either side after snapping the world-space grid.
export function smokeGridAxis(lo,hi,previous=0,grid=64){
 const need=Math.max(16,hi-lo)/(grid-6);
 let voxel=previous;
 if(!voxel||need>voxel||need<voxel*.55)voxel=2**(Math.ceil(Math.log2(need)*4)/4)*1.12;
 const min=Math.floor(((lo+hi)*.5-voxel*grid*.5)/voxel)*voxel;
 return {min,voxel,size:voxel*grid};
}
