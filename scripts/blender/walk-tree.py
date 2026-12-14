"""Blender 4.3: reduce Poly Haven tree_small_02 for the nearest walking LOD.
Read canopy points from the original glTF, replace dense leaves with twig cards,
retain the scanned wood and use the same leaf photograph. Run from project root.
"""
from pathlib import Path
import json
import random
import math
import tempfile
import bpy
from mathutils import Vector
import numpy as np

root = Path('public/assets/models/tree_small_02').resolve()
target = root.parent / 'village-kit' / 'orchard.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
g = json.loads((root/'tree.gltf').read_text())
leaf = g['meshes'][0]['primitives'].pop(1)
acc = g['accessors'][leaf['attributes']['POSITION']]
buf = g['bufferViews'][acc['bufferView']]
assert acc['componentType']==5126 and 'byteStride' not in buf
points = np.fromfile(root/g['buffers'][0]['uri'],dtype='<f4',count=acc['count']*3,
                     offset=buf.get('byteOffset',0)+acc.get('byteOffset',0)).reshape(-1,3)
with tempfile.NamedTemporaryFile(dir=root,suffix='.gltf',mode='w',delete=False) as tmp:
    json.dump(g,tmp)
try:
    bpy.ops.import_scene.gltf(filepath=tmp.name)
finally:
    Path(tmp.name).unlink()

wood = bpy.context.active_object
dec = wood.modifiers.new('Thin branches','DECIMATE')
dec.ratio = .112
bpy.ops.object.modifier_apply(modifier=dec.name)
# Anchor the tree at its trunk, not the asymmetrical crown's bounding centre.
bpy.context.view_layer.update()
low = [p.co for p in wood.data.vertices if p.co.z<.085]
cx = sum(p.x for p in low)/len(low)
cy = sum(p.y for p in low)/len(low)
print('Root',cx,cy)

def cutout():
    image=bpy.data.images.load(str(root/'textures/tree_small_02_leaves_diff_1k.jpg'))
    pixels=np.array(image.pixels[:],dtype=np.float32).reshape(-1,4)
    pixels[:,3]=np.clip((pixels[:,1]-.065)*10,0,1)
    image=bpy.data.images.new('Foliage',*image.size,alpha=True)
    image.pixels.foreach_set(pixels.ravel())
    image.file_format='PNG'
    image.pack()
    mat=bpy.data.materials.new('Orchard leaves')
    mat.use_nodes=True
    mat.blend_method='CLIP'
    tree=mat.node_tree
    bs=tree.nodes.get('Principled BSDF')
    tex=tree.nodes.new('ShaderNodeTexImage')
    tex.image=image
    tree.links.new(tex.outputs['Color'],bs.inputs['Base Color'])
    tree.links.new(tex.outputs['Alpha'],bs.inputs['Alpha'])
    bs.inputs['Roughness'].default_value=.87
    return mat

rng=random.Random(175)
verts,faces,coords=[],[],[]
seen=set()
for i in rng.sample(range(len(points)),18000):
    x,y,z=points[i]
    cell=tuple(int(a*12) for a in (x,y,z))
    if cell in seen: continue
    seen.add(cell)
    # Spread curved sprigs around the ends of the scanned branches.
    a=rng.uniform(-math.pi,math.pi)
    u=Vector((math.cos(a),math.sin(a),rng.uniform(-.6,.6))).normalized()
    n=Vector((-math.sin(a),math.cos(a),0))
    slope=rng.uniform(-1.1,1.2)
    v=n*math.sin(slope)+Vector((0,0,math.cos(slope)))
    size=rng.uniform(.21,.39)
    o=Vector((x,-z,y))
    for j in range(3):
        for s in [-1,1]:
            verts.append(o+size*(u*s*.232+v*(j-1)*.5+n*(.10 if j==1 else 0)))
            coords.append((.516 if s<0 else .858,1-(.676-j*.327)))
    start=len(verts)-6
    for k in [start,start+2]:
        faces.append((k,k+1,k+3,k+2))
    if len(seen)>=2600:break
mesh=bpy.data.meshes.new('Sprigs')
mesh.from_pydata(verts,[],faces)
uv=mesh.uv_layers.new(name='UVMap')
for loop in mesh.loops:uv.data[loop.index].uv=coords[loop.vertex_index]
mesh.materials.append(cutout())
canopy=bpy.data.objects.new('Sprigs',mesh)
bpy.context.scene.collection.objects.link(canopy)
for ob in (wood,canopy):
    ob.location.x-=cx
    ob.location.y-=cy
bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',export_yup=True)
