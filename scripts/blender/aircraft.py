"""Build the shared SkyArcade visual and collision asset from the supplied game FBX.
python scripts/blender/aircraft.py "path/to/Aircraft 1"  (Pillow and Blender 4.3)
"""
import sys, json, struct, io, subprocess, tempfile
from pathlib import Path
from math import floor, pi

def clip(poly, axis, level, sign):
    out=[]
    for a,b in zip(poly[-1:]+poly[:-1],poly):
        u=(a[axis]-level)*sign
        v=(b[axis]-level)*sign
        if (u<0)!=(v<0):
            out.append(tuple(x+(y-x)*u/(u-v) for x,y in zip(a,b)))
        if v>=0:
            out.append(b)
    return out

def cells(poly, axes, key, bounds):
    # Clip faces to local cells, retaining tight thickness even for long thin wing faces.
    if axes:
        a=axes[0]
        step=(.19,.135,.15)[a]
        lo,hi=min(p[a] for p in poly),max(p[a] for p in poly)
        for i in range(floor(lo/step),floor(hi/step)+1):
            part=clip(clip(poly,a,i*step,1),a,(i+1)*step,-1)
            if part: cells(part,axes[1:],key+(i,),bounds)
        return
    box=bounds.setdefault(key,[10,10,10,-10,-10,-10])
    for p in poly:
        for j in range(3):
            box[j]=min(box[j],p[j])
            box[3+j]=max(box[3+j],p[j])

def build(src,out):
    import bpy
    from mathutils import Matrix,Vector
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(src/'FP1_PropellerGame.fbx'))
    objects=list(bpy.context.scene.objects)
    world={o:o.matrix_world.copy() for o in objects}
    hull=next(o for o in objects if o.name=='Chassis')
    pts=[world[hull]@v.co for v in hull.data.vertices]
    scale=6/(max(v.y for v in pts)-min(v.y for v in pts))
    # Keep the supplied horizontal anchor. Centre vertically on the fuselage.
    M=Matrix.Scale(scale,4)@Matrix.Rotation(pi/2,4,'Z')@Matrix.Translation((0,0,-1.04))
    bounds={}
    for o in objects:
        blade=o.name=='Helice_LS_1'
        mat=o.data.materials[0]
        mat.name='Body' if o==hull else 'Elements'
        pivot=M@world[o].translation if blade else Vector()
        o.parent=None
        o.matrix_world=Matrix.Translation(pivot)
        o.data.transform(Matrix.Translation(-pivot)@M@world[o])
        if blade:
            o.name='Rotor'
            disk=[pivot.x,pivot.z,-pivot.y,max(v.co.x**2+v.co.z**2 for v in o.data.vertices)**.5,
                  max(abs(v.co.y) for v in o.data.vertices)]
        else:
            vertices=[(v.co.x,v.co.z,-v.co.y) for v in o.data.vertices]
            o.data.calc_loop_triangles()
            for t in o.data.loop_triangles:
                cells([vertices[i] for i in t.vertices],(0,2,1),(),bounds)
    bpy.context.view_layer.update()
    bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_materials='PLACEHOLDER',
                             export_animations=False,export_tangents=True)
    out.with_suffix('.json').write_text(json.dumps({'cells':[[round(v,5) for v in b] for b in bounds.values()],
                                                     'rotor':[round(v,5) for v in disk]}))

def pack(src):
    from PIL import Image
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'aircraft.glb'
        subprocess.run(['blender','-b','--python-exit-code','1','-P',__file__,'--',str(src),str(path)],check=True)
        data=path.read_bytes()
        n=struct.unpack_from('<I',data,12)[0]
        g=json.loads(data[20:20+n])
        binary=bytearray(data[28+n:])
        g.update(images=[],textures=[],materials=[],extras=json.loads(path.with_suffix('.json').read_text()))
        def texture(image,quality):
            buf=io.BytesIO()
            image.save(buf,format='JPEG',quality=quality,subsampling=0,optimize=True)
            raw=buf.getvalue()
            binary.extend(b'\0'*(-len(binary)%4))
            g['images'].append(dict(bufferView=len(g['bufferViews']),mimeType='image/jpeg'))
            g['bufferViews'].append(dict(buffer=0,byteOffset=len(binary),byteLength=len(raw)))
            binary.extend(raw)
            g['textures'].append(dict(source=len(g['images'])-1))
            return dict(index=len(g['textures'])-1)
        for name in ['Body','Elements']:
            def load(suffix):
                return Image.open(src/('FP1_'+name+suffix+'.png'))
            color=texture(load('').convert('RGB'),94)
            normal=texture(load('_NM'),94)
            orm=texture(Image.merge('RGB',tuple(load(s).convert('L') for s in ['_O','_R','_M'])),92)
            g['materials'].append(dict(name=name,normalTexture=normal,occlusionTexture=orm,
                pbrMetallicRoughness=dict(baseColorTexture=color,metallicRoughnessTexture=orm)))
        for node in g['nodes']:
            if 'mesh' not in node: continue
            for p in g['meshes'][node['mesh']]['primitives']:
                assert 'TEXCOORD_0' in p['attributes']
                p['material']=0 if node['name']=='Chassis' else 1
        binary.extend(b'\0'*(-len(binary)%4))
        g['buffers'][0]['byteLength']=len(binary)
        raw=json.dumps(g,separators=(',',':')).encode()
        raw+=b' '*(-len(raw)%4)
        dest=Path('public/assets/models/aircraft/aircraft.glb')
        dest.parent.mkdir(exist_ok=True,parents=True)
        dest.write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(raw)+len(binary),len(raw),b'JSON')+
                         raw+struct.pack('<I4s',len(binary),b'BIN\0')+binary)
        print(dest,dest.stat().st_size,len(g['extras']['cells']),'collision cells')
if __name__=='__main__':
    if '--' in sys.argv: build(*map(Path,sys.argv[-2:]))
    else: pack(Path(sys.argv[1]).resolve())
