import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeDepthCapture,smokeGridAxis} from '../public/crash-render-depth.mjs';
function harness(){
 const gl={DRAW_FRAMEBUFFER_BINDING:1,READ_FRAMEBUFFER_BINDING:2,VIEWPORT:3,READ_FRAMEBUFFER:4,DRAW_FRAMEBUFFER:5,FRAMEBUFFER_COMPLETE:6,DEPTH_BUFFER_BIT:7,NEAREST:8,NO_ERROR:0,
  draw:null,read:null,vp:[0,0,512,512],error:0,blits:[],getParameter(k){return k===1?this.draw:k===2?this.read:this.vp;},
  bindFramebuffer(k,v){if(k===4)this.read=v;else this.draw=v;},checkFramebufferStatus(){return 6;},
  blitFramebuffer(...args){this.blits.push({src:this.read,dst:this.draw,args});},getError(){const e=this.error;this.error=0;return e;}};
 const target=(w,h,name)=>({width:w,height:h,depthBuffer:true,stencilBuffer:false,fb:{name},depthTexture:{name},setSize(w,h){this.width=w;this.height=h;},dispose(){this.disposed=true;}});
 const renderer={current:null,getRenderTarget(){return this.current;},getContext(){return gl;},setRenderTarget(t){this.current=t;gl.draw=gl.read=t?.fb??null;if(t)gl.vp=[0,0,t.width,t.height];}};
 const capture=makeDepthCapture((w,h)=>target(w,h,'copy'),{warn:()=>{},restoreViewport:(_r,v)=>{gl.vp=v;}});
 return {gl,renderer,target,capture};
}
test('reflection and main camera at different resolutions cannot reuse depth',()=>{
 const {gl,renderer,target,capture}=harness(),reflection=target(512,512,'reflection'),main=target(1536,864,'main'),a={isPerspectiveCamera:true},b={isPerspectiveCamera:true};
 renderer.setRenderTarget(reflection);const ra=capture.capture(renderer,a);assert.equal(ra.valid,true);
 assert.equal(capture.capture(renderer,a).valid,true);assert.equal(gl.blits.length,1);
 renderer.setRenderTarget(main);const rb=capture.capture(renderer,b);assert.equal(rb.valid,true);
 assert.ok(ra.texture!==rb.texture);assert.equal(gl.blits.length,2);assert.equal(gl.blits[1].src,main.fb);assert.equal(gl.blits[1].args[2],1536);
 assert.equal(renderer.current,main);assert.equal(gl.read,main.fb);assert.equal(gl.draw,main.fb);
 renderer.setRenderTarget(reflection);capture.capture(renderer,a);assert.equal(gl.blits.length,3);
 capture.reset();capture.capture(renderer,a);assert.equal(gl.blits.length,4);
});
test('same target with a different camera, viewport, or resized buffer recaptures',()=>{
 const {gl,renderer,target,capture}=harness(),main=target(800,600,'main'),a={isPerspectiveCamera:true},b={isPerspectiveCamera:true};
 renderer.setRenderTarget(main);capture.capture(renderer,a);capture.capture(renderer,b);assert.equal(gl.blits.length,2);
 gl.vp=[20,10,400,300];assert.deepEqual(capture.capture(renderer,b).viewport,[20,10,400,300]);assert.equal(gl.blits.length,3);assert.deepEqual(gl.vp,[20,10,400,300]);
 main.setSize(1280,720);renderer.setRenderTarget(main);capture.capture(renderer,b);assert.equal(gl.blits.length,4);
});
test('failed depth blit and direct rendering never expose stale depth',()=>{
 const {gl,renderer,target,capture}=harness(),main=target(800,600,'main'),a={isPerspectiveCamera:true};
 renderer.setRenderTarget(main);assert.equal(capture.capture(renderer,a).valid,true);
 capture.reset();gl.error=1282;const fail=capture.capture(renderer,a);assert.equal(fail.valid,false);assert.equal(fail.texture,null);assert.equal(renderer.current,main);
 renderer.setRenderTarget(null);assert.equal(capture.capture(renderer,a).valid,false);
});
test('snapped grid leaves a minimum two-voxel empty margin',()=>{
 let previous=0;
 for(let i=0;i<1000;i++){const lo=Math.sin(i*.01)*150-i*.08,hi=lo+16+i*.3;const g=smokeGridAxis(lo,hi,previous);previous=g.voxel;
  assert.ok(lo-g.min>=2*g.voxel-1e-8);assert.ok(g.min+g.size-hi>=2*g.voxel-1e-8);
 }
});
test('shader uses current camera and bounds-checks depth before fetching',()=>{
 const source=readFileSync(new URL('../public/crash-fx.mjs',import.meta.url),'utf8');
 assert.ok(source.includes('vec3 ro=cameraPosition'));
 assert.ok(source.includes('textureSize(sceneZ,0)'));
 assert.ok(source.includes('depthInverseProjection*vec4(ndc,z*2.-1.,1.)'));
 assert.ok(source.includes('const back=snapshot.valid||inside'));
 assert.ok(source.includes('fold*4.2'));
 assert.ok(source.includes('smokeGridAxis(lo[axis],hi[axis]'));
 assert.ok(!source.includes('depthReady'));
});
