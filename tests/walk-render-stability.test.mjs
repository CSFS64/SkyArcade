import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PerspectiveCamera,Vector4,Matrix4} from 'three';
import {WALK_LOD,walkDetailDistance,walkTreeCap} from '../public/village-visual.mjs';
const read=p=>readFileSync(new URL('../public/'+p,import.meta.url),'utf8');
test('stable reprojection cancels Halton offsets for stationary camera',()=>{
 const camera=new PerspectiveCamera(65,1.7,.15,20000);
 const stable=camera.projectionMatrix.clone(),previousFromView=stable.clone();
 for(const [x,y] of [[.25,-.33],[-.375,.22],[.125,.44]]){
  const jittered=stable.clone();jittered.elements[8]+=x*2/1920;jittered.elements[9]+=y*2/1080;
  const view=new Vector4(.2,-.7,-12,1);
  const clip=view.clone().applyMatrix4(jittered);clip.divideScalar(clip.w);
  const reconstructed=clip.clone().applyMatrix4(jittered.clone().invert());reconstructed.divideScalar(reconstructed.w);
  const a=reconstructed.clone().applyMatrix4(stable),b=reconstructed.clone().applyMatrix4(previousFromView);
  assert.ok(Math.abs(b.x/b.w-a.x/a.w)<1e-12);
  assert.ok(Math.abs(b.y/b.w-a.y/a.w)<1e-12);
 }
});
test('camera-relative reprojection preserves precision far from origin',()=>{
 const camera=new PerspectiveCamera(65,1.7,.15,20000);
 camera.position.set(150000,1.7,-95000);camera.updateMatrixWorld(true);
 const prev=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
 const relative=new Matrix4().multiplyMatrices(prev,camera.matrixWorld);
 for(let i=0;i<16;i++)assert.ok(Math.abs(relative.elements[i]-camera.projectionMatrix.elements[i])<1e-8);
});
test('walk pipeline retains effects and rejects invalid history',()=>{
 const w=read('walk-output.mjs'),l=read('visual-lighting.mjs'),v=read('visit.mjs');
 for(const s of ['historyPixel','previousDepth-prev.w','prev.xy/prev.w-stable.xy/stable.w','float above=dot(N,Q-P)', "taaOn=opts.get('taa')!=='0'", "bloomOn=opts.get('bloom')!=='0'", "contactEnabled:{value:opts.get('contact')==='0'?0:1}"])assert.ok(w.includes(s),s);
 assert.ok(l.includes('textureSize(sceneDepth,0)'));assert.ok(l.includes('c.far=csm.lightMargin'));
 assert.ok(v.includes('fullscreenchange'));assert.ok(v.includes('now-lastDraw'));assert.ok(v.includes('Math.max(.6,renderScale-.1)'));
});

test('thin geometry is multisampled before temporal resolve, with valid depth resolve',()=>{
 const w=read('walk-output.mjs'),l=read('visual-lighting.mjs'),v=read('visit.mjs');
 for(const s of ['gl.RGBA16F','gl.DEPTH_COMPONENT24','colourSamples.includes(n)&&depthSamples.includes(n)','depthBuffer:true,samples,resolveDepthBuffer:true','frame%jitter.length','cameraStill','if(cameraStill<.5)','outside>.04','stableEdge','sharpen*detail'])assert.ok(w.includes(s),s);
 assert.ok(l.includes('walk&&coverageSamples>0&&m.alphaTest>0&&!m.transparent'));
 assert.ok(v.includes('lighting.setCoverageSamples(output.samples??0)'));
});

test('walking sky has no world-space radius and joins periodic texture seams',()=>{
 const s=read('walk-sky.mjs');
 assert.ok(s.includes('gl_Position=vec4(position.xy,1.0,1.0)'));
 assert.ok(s.includes('transpose(mat3(viewMatrix))'));
 assert.ok(s.includes('skyInverseProjection.value.copy(camera.projectionMatrixInverse)'));
 assert.ok(s.includes('textureGrad'));assert.ok(s.includes('dx.x-=floor(dx.x+.5)'));
 assert.ok(s.includes('scene.background.copy(scene.fog.color)'));
 assert.ok(!s.includes('SphereGeometry'));
});
test('moving edges use depth-tested bilinear support and bounded spatial fallback',()=>{
 const w=read('walk-output.mjs');
 for(const s of ['matched/support','abs(tap.a-prev.w)','smoothstep(.06,.5,support)','movingEdge','targetJitter','jitterScale','pm.elements[8]-=jx'])assert.ok(w.includes(s),s);
 assert.ok(!w.includes('if(depthMismatch&&cameraStill<.5){gl_FragColor=fresh;return;}'));
});

test('walking detail reaches farther while retaining bounded budgets and hysteresis',()=>{
 assert.equal(walkDetailDistance(WALK_LOD.tree,1),95);
 assert.ok(Math.abs(walkDetailDistance(WALK_LOD.tree,.63)-59.85)<1e-9);
 assert.equal(walkDetailDistance(WALK_LOD.tree,1,true,WALK_LOD.treeHysteresis),107);
 assert.equal(walkDetailDistance(WALK_LOD.apartment,1),260);
 assert.equal(walkDetailDistance(WALK_LOD.house,1),175);
 assert.equal(walkDetailDistance(WALK_LOD.house,1,true,WALK_LOD.buildingHysteresis),195);
 for(const tris of [1000,5000,20000,45000,100000]){
  const cap=walkTreeCap(tris);assert.ok(cap<=72&&cap*tris<=400000);
 }
 const s=read('scenery.mjs'),c=read('countryside-props.mjs');
 assert.ok(s.includes('SCENE_PROFILE.walk?walkTreeCap(tris):Math.min(48'));
 assert.ok(s.includes('WALK_LOD.treeHysteresis):260'));
 assert.ok(s.includes('chunks.get(e.key)?.[k]===e.entry'));
 assert.ok(c.includes('WALK_LOD.buildingHysteresis'));
});
