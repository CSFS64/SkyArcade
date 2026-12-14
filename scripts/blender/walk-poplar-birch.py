"""Lombardy poplar and silver birch for the walking view and the tree impostors, built in Blender.

Procedural trunks and branches with real taper, bark textures (the Poly Haven tree_small_02 bark for
the poplar, a generated birch bark with lenticels and a dark fissured base), and leaf sprigs cut from the
tree_small_02 leaf photograph (same cards as orchard.glb; the game tints them per species). Run from the project root:

  python3.13 scripts/blender/walk-poplar-birch.py
"""
import math
import random
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path('public/assets/models').resolve()
SRC = ROOT / 'tree_small_02' / 'textures'
OUT = ROOT / 'village-kit'


def leaf_material(name, tint):
    image = bpy.data.images.load(str(SRC / 'tree_small_02_leaves_diff_1k.jpg'))
    px = np.array(image.pixels[:], dtype=np.float32).reshape(-1, 4)
    px[:, 3] = np.clip((px[:, 1] - .065) * 10, 0, 1)
    img = bpy.data.images.new(name + ' cut', *image.size, alpha=True)
    img.pixels.foreach_set(px.ravel())
    img.file_format = 'PNG'
    img.pack()
    m = bpy.data.materials.new('Orchard leaves')
    m.use_nodes = True
    m.blend_method = 'CLIP'
    t = m.node_tree
    bs = t.nodes.get('Principled BSDF')
    tex = t.nodes.new('ShaderNodeTexImage'); tex.image = img
    t.links.new(tex.outputs['Color'], bs.inputs['Base Color'])
    t.links.new(tex.outputs['Alpha'], bs.inputs['Alpha'])
    bs.inputs['Roughness'].default_value = .85
    return m, tint


def bark_material(name, path):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    bs = t.nodes.get('Principled BSDF')
    tex = t.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(str(path)) if isinstance(path, Path) else path
    t.links.new(tex.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = .9
    return m


def birch_bark_image():
    W, H = 256, 2048
    rng = np.random.default_rng(31)
    y = np.linspace(0, 1, H)[:, None]
    base = .86 + .05 * rng.standard_normal((H, W)) * .4
    img = np.ones((H, W, 3), np.float32) * base[..., None] * np.array([1., .985, .95])
    # Horizontal lenticels and dark patches.
    for _ in range(900):
        cy, cx = rng.integers(0, H), rng.integers(0, W)
        h, w = rng.integers(2, 7), rng.integers(12, 70)
        tone = rng.uniform(.08, .35)
        ys, xs = slice(cy, min(H, cy + h)), (np.arange(cx, cx + w) % W)
        img[ys, xs] = img[ys, xs] * .2 + tone * .8
    for _ in range(60):
        cy, cx = rng.integers(int(H * .1), H), rng.integers(0, W)
        r = rng.integers(10, 40)
        yy, xx = np.ogrid[:H, :W]
        d = ((yy - cy) / 1.6) ** 2 + ((xx - cx + W // 2) % W - W // 2) ** 2
        img[d < r * r] *= .35
    # Dark, fissured base (the lowest tenth of the trunk), blending up.
    base_dark = np.clip(1 - (y - .02) / .1, 0, 1)
    fiss = (rng.random((H, W)) < .5).astype(np.float32)
    fiss = np.maximum(fiss, np.roll(fiss, 1, 0))
    dark = np.stack([.12 + .08 * fiss, .11 + .07 * fiss, .1 + .06 * fiss], -1)
    img = img * (1 - base_dark[..., None]) + dark * base_dark[..., None]
    im = bpy.data.images.new('birch bark', W, H)
    rgba = np.concatenate([img[::-1], np.ones((H, W, 1), np.float32)], -1)
    im.pixels.foreach_set(np.ascontiguousarray(rgba[::-1], dtype=np.float32).ravel())
    im.file_format = 'PNG'
    im.pack()
    return im


class Tree:
    def __init__(s, seed):
        s.rng = random.Random(seed)
        s.wood = ([], [], [])  # verts, faces, uvs (per face loops)
        s.twig = ([], [], [])
        s.leaves = ([], [], [])

    def limb(s, target, a, b, r0, r1, seg, along0=0., circ=1.2, v_span=None):
        verts, faces, uvs = target
        ax = (b - a)
        L = ax.length
        ax.normalize()
        ref = Vector((0, 0, 1)) if abs(ax.z) < .9 else Vector((1, 0, 0))
        e1 = ax.cross(ref).normalized(); e2 = ax.cross(e1)
        n = max(1, int(L / .6))
        rings = []
        for j in range(n + 1):
            t = j / n
            c = a + (b - a) * t
            r = r0 + (r1 - r0) * t
            ring = []
            for k in range(seg + 1):
                th = 2 * math.pi * k / seg
                verts.append(c + (e1 * math.cos(th) + e2 * math.sin(th)) * r)
                ring.append(len(verts) - 1)
            rings.append((ring, along0 + L * t))
        for j in range(n):
            (ra, va), (rb, vb) = rings[j], rings[j + 1]
            for k in range(seg):
                faces.append((ra[k], ra[k + 1], rb[k + 1], rb[k]))
                u0, u1 = k / seg * circ, (k + 1) / seg * circ
                f = (lambda v: v / v_span) if v_span else (lambda v: v / 2.5)
                uvs.append(((u0, f(va)), (u1, f(va)), (u1, f(vb)), (u0, f(vb))))

    def sprig(s, o, up, size):
        """Two crossed curved leaf cards (orchard.glb layout of the leaf photograph)."""
        verts, faces, uvs = s.leaves
        a = s.rng.uniform(-math.pi, math.pi)
        u = Vector((math.cos(a), math.sin(a), s.rng.uniform(-.6, .6))).normalized()
        n = Vector((-math.sin(a), math.cos(a), 0))
        slope = s.rng.uniform(-1.1, 1.2)
        v = (n * math.sin(slope) + up * math.cos(slope)).normalized()
        base = len(verts)
        for j in range(3):
            for sg in (-1, 1):
                verts.append(o + size * (u * sg * .232 + v * (j - 1) * .5 + n * (.1 if j == 1 else 0)))
        for k in (base, base + 2):
            faces.append((k, k + 1, k + 3, k + 2))
            uvs.append(((.516, 1 - .676), (.858, 1 - .676), (.858, 1 - .349), (.516, 1 - .349)) if k == base else
                       ((.516, 1 - .349), (.858, 1 - .349), (.858, 1 - .022), (.516, 1 - .022)))

    def emit(s, name, mats, out):
        obs = []
        for (verts, faces, uvs), mat, label in zip((s.wood, s.twig, s.leaves), mats, ('wood', 'twigs', 'leaves')):
            if not faces: continue
            me = bpy.data.meshes.new(name + '-' + label)
            me.from_pydata([tuple(v) for v in verts], [], faces)
            lay = me.uv_layers.new(name='UVMap')
            for poly, uv in zip(me.polygons, uvs):
                for li, c in zip(poly.loop_indices, uv): lay.data[li].uv = c
                poly.use_smooth = label != 'leaves'
            me.materials.append(mat)
            ob = bpy.data.objects.new(name + '-' + label, me)
            bpy.context.scene.collection.objects.link(ob)
            obs.append(ob)
        bpy.ops.object.select_all(action='DESELECT')
        for ob in obs: ob.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', use_selection=True, export_yup=True)
        tris = sum(len(f) - 2 for f in s.wood[1] + s.twig[1] + s.leaves[1])
        print(name, tris, 'triangles', flush=True)
        for ob in obs: bpy.data.objects.remove(ob)


def poplar():
    """Populus nigra 'Italica': a straight trunk and a narrow column of steep branches."""
    T = Tree(57)
    H = 21.
    trunk_pts = [Vector((0, 0, 0))]
    for i in range(1, 9):
        z = H * .92 * i / 8
        trunk_pts.append(Vector((T.rng.uniform(-.08, .08), T.rng.uniform(-.08, .08), z)))
    along = 0.
    for i in range(8):
        r0, r1 = .32 * (1 - i / 8) ** .9 + .04, .32 * (1 - (i + 1) / 8) ** .9 + .04
        T.limb(T.wood, trunk_pts[i].copy(), trunk_pts[i + 1].copy(), r0, r1, 10, along, circ=1.6)
        along += (trunk_pts[i + 1] - trunk_pts[i]).length
    # Branches from 1.6 m up, steeply upswept, longest a third of the way up.
    for k in range(96):
        h = 1.6 + (H * .86 - 1.6) * (k / 96) ** .9
        t = h / H
        a = k * 2.399 + T.rng.uniform(-.3, .3)
        reach = 1.9 * math.sin(math.pi * min(1, t * 1.05)) ** .7 + .25
        L = reach / math.sin(math.radians(18)) * .55
        base = Vector((0, 0, h))
        d = Vector((math.cos(a) * math.sin(math.radians(22)), math.sin(a) * math.sin(math.radians(22)), math.cos(math.radians(22))))
        tip = base + d * L
        tip.x *= 1; tip.y *= 1
        T.limb(T.twig, base, tip, .05 * (1 - t) + .02, .008, 5, circ=.4)
        # Leaf sprigs along the outer two thirds of each branch.
        for j in range(34):
            q = T.rng.uniform(.25, 1.)
            p = base + (tip - base) * q
            p += Vector((T.rng.uniform(-.45, .45), T.rng.uniform(-.45, .45), T.rng.uniform(-.3, .5)))
            T.sprig(p, Vector((0, 0, 1)), T.rng.uniform(.8, 1.25))
    # Top shoots.
    for j in range(90):
        p = Vector((T.rng.uniform(-.6, .6), T.rng.uniform(-.6, .6), H * T.rng.uniform(.84, 1.0)))
        T.sprig(p, Vector((0, 0, 1)), T.rng.uniform(.7, 1.0))
    bark = bark_material('Poplar bark', SRC / 'tree_small_02_diff_1k.jpg')
    twig = bark_material('Poplar twigs', SRC / 'tree_small_02_branch_diff_1k.jpg')
    leaves, _ = leaf_material('poplar', (.78, .88, .72))
    T.emit('poplar', (bark, twig, leaves), OUT / 'poplar.glb')


def birch():
    """Betula pendula: a slender white trunk, a light oval crown with hanging twigs."""
    T = Tree(91)
    H = 16.
    lean = Vector((.04, .02, 1)).normalized()
    pts = [Vector((0, 0, 0))]
    for i in range(1, 8):
        z = H * .88 * i / 7
        pts.append(lean * z + Vector((math.sin(i * 1.3) * .12, math.cos(i * .9) * .1, 0)))
    along = 0.
    span = sum((pts[i + 1] - pts[i]).length for i in range(7))
    for i in range(7):
        r0, r1 = .2 * (1 - i / 7) ** .8 + .03, .2 * (1 - (i + 1) / 7) ** .8 + .03
        T.limb(T.wood, pts[i].copy(), pts[i + 1].copy(), r0, r1, 10, along, circ=1., v_span=span)
        along += (pts[i + 1] - pts[i]).length
    for k in range(60):
        h = 4.2 + (H * .85 - 4.2) * k / 60
        t = (h - 4.2) / (H - 4.2)
        a = k * 2.399
        reach = 3.0 * math.sin(math.pi * min(1, .15 + t * .9)) + .3
        base = lean * h
        out = Vector((math.cos(a), math.sin(a), 0))
        mid = base + out * reach * .55 + Vector((0, 0, reach * .45))
        tip = base + out * reach + Vector((0, 0, reach * .25 - 1.2 * t * .2))
        T.limb(T.twig, base, mid, .045 * (1 - t) + .015, .02, 5, circ=.3)
        T.limb(T.twig, mid, tip, .02, .006, 4, circ=.2)
        # Pendulous twigs hanging from the branch with leaves along them.
        for j in range(6):
            q = mid + (tip - mid) * T.rng.uniform(0, 1)
            drop = T.rng.uniform(.9, 2.2)
            end = q + Vector((T.rng.uniform(-.2, .2), T.rng.uniform(-.2, .2), -drop))
            T.limb(T.twig, q, end, .008, .003, 3, circ=.1)
            for m in range(5):
                p = q + (end - q) * (m + .5) / 5
                T.sprig(p, Vector((0, 0, -1)), T.rng.uniform(.6, .85))
        for j in range(14):
            p = mid + (tip - mid) * T.rng.uniform(-.3, 1) + Vector((T.rng.uniform(-.6, .6), T.rng.uniform(-.6, .6), T.rng.uniform(-.3, .5)))
            T.sprig(p, Vector((0, 0, 1)), T.rng.uniform(.65, .95))
    bark = bark_material('Birch bark', birch_bark_image())
    twig = bark_material('Birch twigs', SRC / 'tree_small_02_branch_diff_1k.jpg')
    leaves, _ = leaf_material('birch', (.95, 1., .72))
    T.emit('birch', (bark, twig, leaves), OUT / 'birch.glb')


def willow():
    """Forked trunk, arched scaffold branches and hanging sprays of silver willow.
    The walking renderer borrows the poplar's bark and cut leaf textures."""
    t = Tree(149)
    up = Vector((0, 0, 1))
    fork = up * 3.7
    t.limb(t.wood, up * 0, fork, .32, .23, 10)
    for i in range(7):
        a = i * 2.399
        axis = Vector((math.cos(a), math.sin(a), 0))
        tip = fork + up * t.rng.uniform(4.7, 6.4) + axis * t.rng.uniform(.8, 1.7)
        t.limb(t.wood, fork, tip, .112, .027, 7)
        for k in range(5):
            b = a + t.rng.uniform(-.86, .86)
            out = Vector((math.cos(b), math.sin(b), 0))
            start = fork.lerp(tip, .32 + k * .16)
            bend = start + out * (1.9 - .23*k) + up * 1.5
            end = bend + out * .82 - up * .52
            t.limb(t.twig, start, bend, .054, .019, 5)
            t.limb(t.twig, bend, end, .019, .007, 4)
            for j in range(10):
                q = bend.lerp(end, t.rng.uniform(-.55, 1.))
                q += Vector((t.rng.uniform(-.48,.48), t.rng.uniform(-.48,.48), .24))
                fall = q - up * t.rng.uniform(1.6, 3.6) + out * .23
                t.limb(t.twig, q, fall, .008, .002, 3)
                for l in range(7):
                    t.sprig(q.lerp(fall, l/6), -up, t.rng.uniform(.78, 1.17))
            for j in range(12):
                t.sprig(bend + Vector([t.rng.uniform(-.77,.77) for _ in range(3)]), up, 1.2)
    mats = [bpy.data.materials.new(k) for k in ('wood','twigs','leaves')]
    t.emit('willow', mats, OUT / 'willow.glb')


bpy.ops.wm.read_factory_settings(use_empty=True)
if '--willow' in sys.argv:
    willow()
else:
    poplar()
    birch()
