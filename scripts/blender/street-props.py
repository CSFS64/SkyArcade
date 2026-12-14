"""Street furniture and yard structures for first-person scenes, modelled in Blender (bpy, headless).

Bin enclosure with steel and plastic containers, courtyard playground (swing, slide, roundabout, arch
ladder, sandbox with a canopy, pull-up bars), lock-up garages, a concrete bus shelter with a tiled
mosaic, a war memorial, a village well, benches, a litter urn, street-lamp heads for the concrete
poles and a free-standing lamp post, a cloth flag and fallen branches. Generic designs.

Game coordinates (Y up, front toward -Z, origin on the ground at the footprint centre unless noted).
Ambient occlusion is baked in Cycles; paint chipping, rust and grime go into the vertex colour on
top of each part's paint. One material per surface role; UVs in metres packed as uv/64+.5.

Run:  python3.13 scripts/blender/street-props.py /tmp/props-raw.glb
      npx @gltf-transform/cli meshopt /tmp/props-raw.glb public/assets/models/village-kit/props.glb --level high
"""
import math
import random
import runpy
import sys
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parent
kit = runpy.run_path(str(ROOT / 'village-kit.py'))
Mesh, add, sub, mul, norm, cross, dot, lerp = (kit[k] for k in ('Mesh', 'add', 'sub', 'mul', 'norm', 'cross', 'dot', 'lerp'))
OUT = sys.argv[-1]
rng = random.Random(4721)
UV_SPAN = 64.
ROLES = ['paint', 'steel', 'concrete', 'stone', 'granite', 'brick', 'wood', 'bark', 'felt', 'plastic', 'rubber', 'lens', 'cloth', 'sand', 'leaf', 'tile', 'gold', 'glass']

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.world = bpy.data.worlds.new('W')
scene.world.light_settings.distance = .9
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -.001))
GROUND = bpy.context.object
MATS = {}
for k in ROLES:
    m = bpy.data.materials.new(k)
    m.use_nodes = True
    MATS[k] = m

M = Mesh()


def K(role, hex_):
    return role + ':' + hex_


# ------------------------------------------------------------------ primitives

def box(k, c, s, yaw=0., cell=None, skip=()):
    M.box(k, c, s, yaw, cell=cell, skip=skip)


def tube(k, a, b, r, seg=8, caps=True, cell=.5):
    M.cyl(k, a, b, r, seg=seg, cell=cell, caps=k if caps else None)


def path(k, pts, r, seg=8, caps=True):
    for i in range(len(pts) - 1):
        tube(k, pts[i], pts[i + 1], r, seg, caps=caps and (i == 0 or i == len(pts) - 2), cell=.6)
        if 0 < i: ball(k, pts[i], r * 1.02, 6)


def ball(k, c, r, seg=8):
    rows = seg // 2
    ring = lambda j, i: add(c, (r * math.sin(math.pi * j / rows) * math.cos(2 * math.pi * i / seg), r * math.cos(math.pi * j / rows), r * math.sin(math.pi * j / rows) * math.sin(2 * math.pi * i / seg)))
    for j in range(rows):
        for i in range(seg):
            a, b, cc, d = ring(j, i), ring(j, i + 1), ring(j + 1, i + 1), ring(j + 1, i)
            n = norm(sub(add(add(a, b), add(cc, d)), mul(c, 4)))
            if j == 0: M.tri(k, a, cc, d, n=n)
            elif j == rows - 1: M.tri(k, a, b, d, n=n)
            else: M.quad(k, a, b, cc, d, n=n, cell=None)


def obox(k, a, b, w, h, up=(0, 1, 0)):
    """Box from a to b (centre line), cross-section w (sideways) by h (along `up`)."""
    ax = norm(sub(b, a))
    side = norm(cross(ax, up)) if abs(dot(ax, norm(up))) < .99 else (1, 0, 0)
    upv = norm(cross(side, ax))
    corner = lambda p, s, u: add(p, add(mul(side, s * w / 2), mul(upv, u * h / 2)))
    for p0, p1, n in (((1, 1), (-1, 1), upv), ((-1, -1), (1, -1), mul(upv, -1)), ((1, -1), (1, 1), side), ((-1, 1), (-1, -1), mul(side, -1))):
        M.quad(k, corner(a, *p0), corner(b, *p0), corner(b, *p1), corner(a, *p1), n=n, cell=.4)
    for p, n in ((a, mul(ax, -1)), (b, ax)):
        M.quad(k, corner(p, -1, -1), corner(p, 1, -1), corner(p, 1, 1), corner(p, -1, 1), n=n, cell=None)


def frustum(k, y0, y1, w0, d0, w1, d1, cx=0., cz=0., bottom=True, inner=None, cell=.3):
    """Tapered box (bins, plinths, obelisk). inner: wall thickness for an open top."""
    P = lambda y, w, d, sx, sz: (cx + sx * w / 2, y, cz + sz * d / 2)
    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    for i in range(4):
        (ax, az), (bx, bz) = corners[i], corners[(i + 1) % 4]
        n = norm(((ax + bx) / 2 * (1 if ax == bx else 0), .05, (az + bz) / 2 * (1 if az == bz else 0)))
        M.quad(k, P(y0, w0, d0, ax, az), P(y0, w0, d0, bx, bz), P(y1, w1, d1, bx, bz), P(y1, w1, d1, ax, az), n=n, cell=cell)
        if inner:
            t = inner
            M.quad(k, P(y0 + t, w0 - 2 * t, d0 - 2 * t, bx, bz), P(y0 + t, w0 - 2 * t, d0 - 2 * t, ax, az), P(y1, w1 - 2 * t, d1 - 2 * t, ax, az), P(y1, w1 - 2 * t, d1 - 2 * t, bx, bz), n=mul(n, -1), cell=cell)
            M.quad(k, P(y1, w1, d1, ax, az), P(y1, w1, d1, bx, bz), P(y1, w1 - 2 * t, d1 - 2 * t, bx, bz), P(y1, w1 - 2 * t, d1 - 2 * t, ax, az), n=(0, 1, 0), cell=None)
    if bottom: M.quad(k, P(y0, w0, d0, -1, 1), P(y0, w0, d0, 1, 1), P(y0, w0, d0, 1, -1), P(y0, w0, d0, -1, -1), n=(0, -1, 0), cell=cell)
    if inner: M.quad(k, P(y0 + inner, w0 - 2 * inner, d0 - 2 * inner, -1, -1), P(y0 + inner, w0 - 2 * inner, d0 - 2 * inner, 1, -1), P(y0 + inner, w0 - 2 * inner, d0 - 2 * inner, 1, 1), P(y0 + inner, w0 - 2 * inner, d0 - 2 * inner, -1, 1), n=(0, 1, 0), cell=cell)
    elif inner is None: M.quad(k, P(y1, w1, d1, -1, -1), P(y1, w1, d1, 1, -1), P(y1, w1, d1, 1, 1), P(y1, w1, d1, -1, 1), n=(0, 1, 0), cell=cell)


def lathe(k, prof, c=(0, 0, 0), seg=16, cap_top=False):
    """Surface of revolution about the vertical through c; prof: [(r, y)] bottom-up."""
    for j in range(len(prof) - 1):
        (r0, y0), (r1, y1) = prof[j], prof[j + 1]
        for i in range(seg):
            a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
            p = lambda r, y, a: (c[0] + r * math.cos(a), c[1] + y, c[2] + r * math.sin(a))
            n = norm((math.cos((a0 + a1) / 2) * (y1 - y0), r0 - r1 + 1e-6, math.sin((a0 + a1) / 2) * (y1 - y0)))
            if abs(y1 - y0) < 1e-6: n = (0, 1 if r1 < r0 else -1, 0)
            M.quad(k, p(r0, y0, a0), p(r0, y0, a1), p(r1, y1, a1), p(r1, y1, a0), n=n, cell=None)
    if cap_top:
        r, y = prof[-1]
        for i in range(seg):
            a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
            M.tri(k, (c[0], c[1] + y, c[2]), (c[0] + r * math.cos(a0), c[1] + y, c[2] + r * math.sin(a0)), (c[0] + r * math.cos(a1), c[1] + y, c[2] + r * math.sin(a1)), n=(0, 1, 0))


def chain(a, b, sag=0., k=K('steel', '6b6e70'), link=.07):
    """Chain: thin rod with alternating flat links (reads as a chain at walking distance)."""
    n = max(2, int(math.dist(a, b) / link))
    prev = a
    for i in range(1, n + 1):
        t = i / n
        p = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t), a[2] + (b[2] - a[2]) * t)
        mid = lerp(prev, p, .5)
        obox(k, prev, p, .022 if i % 2 else .006, .006 if i % 2 else .022)
        prev = p


def corrugated(k, a, b, y0, y1, pitch=.13, depth=.028, both=True):
    """Trapezoidal steel sheet from a to b (x,z on the ground), y0..y1."""
    L = math.dist((a[0], a[2]), (b[0], b[2]))
    ux, uz = (b[0] - a[0]) / L, (b[2] - a[2]) / L
    nx, nz = -uz, ux
    n = max(2, int(L / pitch * 2))
    pts = []
    for i in range(n + 1):
        t = L * i / n
        off = depth if (i // 1) % 2 else 0
        pts.append((a[0] + ux * t + nx * off, a[2] + uz * t + nz * off))
    for i in range(n):
        (x0, z0), (x1, z1) = pts[i], pts[i + 1]
        dn = norm((-(z1 - z0), 0, x1 - x0))
        M.quad(k, (x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0), n=dn, cell=.45)
        if both: M.quad(k, (x1, y0, z1), (x0, y0, z0), (x0, y1, z0), (x1, y1, z1), n=mul(dn, -1), cell=.45)


# ------------------------------------------------------------------ colour, wear and export

def hexrgb(h):
    return [(int(h[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)]


def vnoise(x, y, z):
    xi, yi, zi = math.floor(x), math.floor(y), math.floor(z)
    xf, yf, zf = x - xi, y - yi, z - zi
    s = lambda t: t * t * (3 - 2 * t)
    h = lambda a, b, c: kit['rnd'](a, b, c)
    def L(a, b, t): return a + (b - a) * t
    return L(L(L(h(xi, yi, zi), h(xi + 1, yi, zi), s(xf)), L(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), s(xf)), s(yf)),
             L(L(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), s(xf)), L(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), s(xf)), s(yf)), s(zf))


RUST = hexrgb('6a3a22')
AO_KEEP = {'glass': 0, 'lens': 0, 'cloth': .25, 'leaf': .5, 'sand': .7, 'steel': .8, 'gold': .6}


def wear(role, rgb, x, y, z, ao, rust=1.):
    a = AO_KEEP.get(role, 1.)
    occ = 1 - a * (1 - (.25 + .75 * ao ** .85))
    grain = .94 + .12 * vnoise(x * 9.1, y * 9.3, z * 8.7)
    c = list(rgb)
    if role in ('paint',):
        chip = vnoise(x * 7.3 + 3, y * 6.1, z * 7.7 + 9) * .6 + vnoise(x * 23, y * 21, z * 25) * .4
        low = max(0., 1 - y / .35) * .7
        t = min(1., max(0., (chip - (.70 - .25 * rust * low)) / .08)) * rust
        streak = max(0., vnoise(x * 13, y * 1.2, z * 13) - .55) * 1.4 * rust
        c = [lerp((ci,) * 3, (ri,) * 3, min(1, t + streak * .5))[0] for ci, ri in zip(c, RUST)]
    elif role in ('concrete', 'stone', 'brick', 'tile', 'felt'):
        damp = .82 + .18 * min(1, max(0, y / .45))
        stain = 1 - .14 * max(0., vnoise(x * 2.3, y * .6, z * 2.1) - .45)
        c = [ci * damp * stain for ci in c]
    elif role in ('wood', 'bark'):
        grey = .25 * vnoise(x * 3, y * 3, z * 3)
        c = [ci * (1 - grey) + .12 * grey for ci in c]
    return [max(0., min(1., ci * occ * grain)) for ci in c]


def emit(name, rust=1.):
    """Bake AO for the accumulated mesh, apply paint and wear into the vertex colour, add the object."""
    global M
    me = bpy.data.meshes.new(name)
    me.from_pydata([(p[0], -p[2], p[1]) for p in M.verts], [], [f[0] for f in M.faces])
    uv = me.uv_layers.new(name='UVMap')
    roles = []
    for key in M.mats:
        role = key.split(':')[0]
        if role not in roles: roles.append(role)
    for role in roles: me.materials.append(MATS[role])
    for poly, f in zip(me.polygons, M.faces):
        poly.material_index = roles.index(M.mats[f[2]].split(':')[0])
        poly.use_smooth = f[3]
        for k in range(poly.loop_total):
            uv.data[poly.loop_start + k].uv = (f[1][k][0] / UV_SPAN + .5, f[1][k][1] / UV_SPAN + .5)
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    for o in bpy.data.objects:
        if o.type == 'MESH': o.hide_render = o not in (ob, GROUND)
    ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
    me.color_attributes.active_color = ca
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    ao = [ca.data[i].color[0] for i in range(len(me.vertices))]
    final = [None] * len(me.vertices)
    for poly, f in zip(me.polygons, M.faces):
        role, h = M.mats[f[2]].split(':')
        rgb = hexrgb(h)
        for vi in poly.vertices:
            if final[vi] is None:
                v = me.vertices[vi].co
                final[vi] = wear(role, rgb, v.x, v.z, -v.y, ao[vi], rust)
    for i, c in enumerate(final): ca.data[i].color = (*(c or (1, 1, 1)), 1)
    ob.hide_render = True
    print(name, len(M.faces), 'faces', flush=True)
    M = Mesh()
    return ob


# ------------------------------------------------------------------ benches and urn

def bench():
    """Courtyard bench: cast steel side frames, painted slats, backrest."""
    frame, slat = K('paint', '262826'), K('wood', '5b7448')
    for x in (-.78, .78):
        obox(frame, (x, 0, -.2), (x, .43, -.17), .045, .06, up=(1, 0, 0))
        obox(frame, (x, 0, .2), (x, .43, .17), .045, .06, up=(1, 0, 0))
        obox(frame, (x, .43, -.24), (x, .43, .2), .05, .05, up=(1, 0, 0))
        obox(frame, (x, .43, .17), (x, .92, .31), .045, .05, up=(1, 0, 0))
        obox(frame, (x, .62, -.2), (x, .62, .05), .04, .035, up=(1, 0, 0))
        box(frame, (x, .01, -.2), (.1, .02, .14)); box(frame, (x, .01, .2), (.1, .02, .14))
    for z in (-.17, -.05, .07):
        box(slat, (0, .465, z), (1.86, .035, .1), cell=.3)
    for t in (.62, .82):
        y = .43 + (.92 - .43) * (t - .4) / .6; z = .17 + (.31 - .17) * (t - .4) / .6
        obox(slat, (-.93, y, z + .02), (.93, y, z + .02), .1, .035, up=(0, .28, -1))
    emit('bench', rust=.6)


def bench_plain():
    """Backless gate bench: two concrete posts and a thick weathered plank."""
    for x in (-.65, .65):
        box(K('concrete', 'a7a398'), (x, .2, 0), (.12, .4, .32), cell=.2)
    box(K('wood', '958670'), (0, .42, 0), (1.7, .05, .32), cell=.3)
    emit('bench-plain')


def urn():
    lathe(K('concrete', 'b3aea2'), [(.2, 0), (.2, .06), (.27, .62), (.27, .68), (.22, .68), (.18, .1), (0, .1)], seg=14)
    lathe(K('paint', '2f3330'), [(.215, .66), (.215, .7), (.19, .7)], seg=14)
    for i in range(3):
        a = i * 2.1
        ball(K('plastic', ['2a2c2e', '5c6f8a', 'c9c4b8'][i]), (math.cos(a) * .08, .64, math.sin(a) * .08), .09, 6)
    emit('urn')


# ------------------------------------------------------------------ bin enclosure

def steel_bin(cx, cz, color, full):
    k = K('paint', color)
    frustum(k, .12, 1.08, 1.12, .74, 1.3, .9, cx, cz, inner=.018)
    for sx in (-1, 1):
        box(K('steel', '4a4c4a'), (cx + sx * .44, .06, cz), (.08, .12, .8))
        tube(k, (cx + sx * .62, .86, cz), (cx + sx * .76, .86, cz), .035, 8)
        box(k, (cx + sx * .6, .86, cz), (.05, .14, .14))
    for sz in (-1, 1): box(k, (cx, 1.09, cz + sz * .45), (1.32, .03, .05))
    for sx in (-1, 1): box(k, (cx + sx * .655, 1.09, cz), (.05, .03, .92))
    for i in range(full):
        a = rng.uniform(0, 6.28); r = rng.uniform(.1, .3)
        ball(K('plastic', rng.choice(['202224', '2b2d30', '3d4e66', 'cbc6b8', '5b6e52'])), (cx + math.cos(a) * r * 1.3, 1.0 + rng.uniform(-.05, .1), cz + math.sin(a) * r * .8), rng.uniform(.16, .24), 7)


def euro_bin(cx, cz, color):
    k = K('plastic', color)
    frustum(k, .16, 1.16, 1.24, .96, 1.34, 1.06, cx, cz)
    # Lid hinged at the back, slightly lifted, with ribs; front handle bar; wheels.
    frustum(k, 1.17, 1.23, 1.4, 1.12, 1.36, 1.08, cx, cz - .01)
    for x in (-.4, 0, .4): box(k, (cx + x, 1.245, cz), (.06, .03, 1.0))
    tube(K('steel', '545a58'), (cx - .5, 1.05, cz - .58), (cx + .5, 1.05, cz - .58), .016, 6)
    for sx in (-1, 1):
        tube(K('steel', '545a58'), (cx + sx * .5, 1.05, cz - .58), (cx + sx * .5, 1.05, cz - .52), .016, 6)
        for sz in (-1, 1):
            box(K('steel', '3a3c3b'), (cx + sx * .5, .13, cz + sz * .38), (.06, .06, .1))
            tube(K('rubber', '1c1d1e'), (cx + sx * .5 - .03, .09, cz + sz * .38), (cx + sx * .5 + .03, .09, cz + sz * .38), .09, 10)


def bins():
    """Three-sided corrugated enclosure on a steel frame with two steel bins and a plastic one."""
    w, d, h = 5.0, 2.4, 1.62
    sheet = K('paint', '627683')
    corrugated(sheet, (-w / 2, 0, d / 2), (w / 2, 0, d / 2), .06, h)
    corrugated(sheet, (-w / 2, 0, -d / 2 + .2), (-w / 2, 0, d / 2), .06, h)
    corrugated(sheet, (w / 2, 0, d / 2), (w / 2, 0, -d / 2 + .2), .06, h)
    post = K('paint', '3c4146')
    for x, z in ((-w / 2, -d / 2 + .2), (-w / 2, d / 2), (w / 2, d / 2), (w / 2, -d / 2 + .2), (0, d / 2), (-w / 2, 0.2), (w / 2, .2)):
        box(post, (x, (h + .08) / 2 - .02, z), (.06, h + .1, .06))
    for a, b in (((-w / 2, h, d / 2), (w / 2, h, d / 2)), ((-w / 2, h, -d / 2 + .2), (-w / 2, h, d / 2)), ((w / 2, h, -d / 2 + .2), (w / 2, h, d / 2))):
        obox(post, a, b, .05, .05)
        obox(post, (a[0], .45, a[2]), (b[0], .45, b[2]), .045, .045)
    steel_bin(-1.45, .2, '5d6b5a', 3)
    steel_bin(0, .2, '6b6a62', 2)
    euro_bin(1.5, .15, '2c5e3a')
    ball(K('plastic', '1f2123'), (-.75, .16, -.7), .2, 7)
    ball(K('plastic', '3b4e6a'), (2.35, .14, -1.05), .17, 7)
    emit('bins')


# ------------------------------------------------------------------ playground

def footing(x, z, r=.12):
    box(K('concrete', 'a29d92'), (x, .02, z), (r * 2, .06, r * 2))


def swing():
    leg, beam = K('paint', '3e6c8d'), K('paint', 'b8952e')
    for x in (-1.75, 1.75):
        for z in (-.95, .95):
            tube(leg, (x, -.05, z), (x, 2.33, 0), .036, 8)
            footing(x, z)
        tube(leg, (x, .9, -.58), (x, .9, .58), .025, 6)
    tube(beam, (-1.88, 2.38, 0), (1.88, 2.38, 0), .046, 10)
    for x in (-.75, .75):
        for s in (-1, 1):
            box(K('steel', '5d6062'), (x + s * .22, 2.33, 0), (.05, .06, .06))
            chain((x + s * .22, 2.32, 0), (x + s * .22, .52, 0))
        box(K('steel', '4b4e50'), (x, .5, 0), (.5, .03, .05))
        box(K('rubber', '27292a'), (x, .47, 0), (.46, .035, .2), cell=.2)
    emit('swing')


def slide():
    post, panel, chute = K('paint', '5b7f4a'), K('paint', 'a24434'), K('steel', 'b5b8b6')
    ph = 1.5
    for x in (-.55, .55):
        for z in (-.45, .45):
            tube(post, (x, -.05, z), (x, ph + .95, z), .04, 8); footing(x, z)
    box(K('wood', '8a6b4a'), (0, ph, 0), (1.16, .05, 1.0), cell=.25)
    for x in (-.55, .55):
        tube(post, (x, ph + .55, -.45), (x, ph + .55, .45), .022, 6)
        tube(post, (x, ph + .9, -.45), (x, ph + .9, .45), .022, 6)
        box(panel, (x, ph + .4, 0), (.025, .55, .82), cell=.2)
    # Ladder at the back.
    for x in (-.32, .32): tube(post, (x, -.02, 1.75), (x, ph + .95, .5), .03, 8)
    for i in range(1, 7):
        t = i / 7; y = ph * t; z = 1.75 - 1.25 * t
        tube(K('steel', '8a8d8f'), (-.32, y, z), (.32, y, z), .02, 6)
    # Chute: steel channel curving down to a flat run-out.
    prof = []
    N = 14
    for i in range(N + 1):
        t = i / N
        z = -.5 - 3.1 * t
        y = .3 + (ph - .3) * (1 - (3 * t * t - 2 * t * t * t)) if t < .88 else .3
        prof.append((z, y))
    for i in range(N):
        (z0, y0), (z1, y1) = prof[i], prof[i + 1]
        M.quad(chute, (-.26, y0, z0), (.26, y0, z0), (.26, y1, z1), (-.26, y1, z1), n=(0, 1, 0), cell=None)
        M.quad(chute, (-.26, y1 - .02, z1), (.26, y1 - .02, z1), (.26, y0 - .02, z0), (-.26, y0 - .02, z0), n=(0, -1, 0), cell=None)
        for s in (-1, 1):
            x = s * .26
            M.quad(chute, (x, y0, z0), (x, y1, z1), (x, y1 + .16, z1), (x, y0 + .16, z0), n=(-s, 0, 0), cell=None)
            M.quad(chute, (x + s * .02, y1 - .02, z1), (x + s * .02, y0 - .02, z0), (x + s * .02, y0 + .16, z0), (x + s * .02, y1 + .16, z1), n=(s, 0, 0), cell=None)
            M.quad(chute, (x, y0 + .16, z0), (x, y1 + .16, z1), (x + s * .02, y1 + .16, z1), (x + s * .02, y0 + .16, z0), n=(0, 1, 0), cell=None)
    for s in (-1, 1): tube(post, (s * .3, -.05, -3.35), (s * .3, .3, -3.35), .03, 6)
    emit('slide', rust=.8)


def carousel():
    deck, rail = K('paint', '7f8b86'), K('paint', 'a3392d')
    tube(K('steel', '55585a'), (0, -.1, 0), (0, .35, 0), .09, 10)
    lathe(deck, [(1.02, .3), (1.02, .36), (0, .36)], seg=28)
    lathe(deck, [(0, .3), (1.02, .3)], seg=28)
    for i in range(12):
        a = i * math.pi / 6
        obox(K('steel', '6c6f70'), (math.cos(a) * .1, .365, math.sin(a) * .1), (math.cos(a) * 1.0, .365, math.sin(a) * 1.0), .03, .008)
    for i in range(4):
        a = i * math.pi / 2 + .4
        p0 = (math.cos(a) * .92, .36, math.sin(a) * .92)
        pts = [p0, (math.cos(a) * .92, .8, math.sin(a) * .92), (math.cos(a) * .6, .95, math.sin(a) * .6), (math.cos(a) * .16, .98, math.sin(a) * .16)]
        path(rail, pts, .022, 8)
    lathe(rail, [(.16, .94), (.16, 1.02), (0, 1.02)], seg=12)
    emit('carousel')


def climber():
    """Arch ladder: two semicircular rails joined by painted rungs."""
    R, n = 1.25, 11
    cols = ['a23a2e', 'c39a2c', '3d6a8c', '4b7b46']
    for z in (-.45, .45):
        pts = [(R * math.cos(math.pi * i / 16), R * math.sin(math.pi * i / 16), z) for i in range(17)]
        path(K('paint', '535a5c'), pts, .03, 8)
        for x in (-R, R): footing(x, z, .1)
    for i in range(1, n):
        a = math.pi * i / n
        x, y = R * math.cos(a), R * math.sin(a)
        tube(K('paint', cols[i % 4]), (x, y, -.45), (x, y, .45), .02, 6)
    emit('climber')


def sandbox():
    """Board frame with corner seats, sand, and a canopy on a post."""
    s = 1.25
    for a, b in (((-s, 0, -s), (s, 0, -s)), ((s, 0, -s), (s, 0, s)), ((s, 0, s), (-s, 0, s)), ((-s, 0, s), (-s, 0, -s))):
        obox(K('wood', '8c6c48'), (a[0], .15, a[2]), (b[0], .15, b[2]), .06, .32)
    for sx in (-1, 1):
        for sz in (-1, 1):
            p = lambda u, v: (sx * (s - u), .33, sz * (s - v))
            box(K('wood', '7d5f40'), (sx * (s - .13), .33, sz * (s - .13)), (.32, .04, .32))
    for i in range(10):
        for j in range(10):
            x0, z0 = -s + .03 + (2 * s - .06) * i / 10, -s + .03 + (2 * s - .06) * j / 10
            x1, z1 = -s + .03 + (2 * s - .06) * (i + 1) / 10, -s + .03 + (2 * s - .06) * (j + 1) / 10
            hgt = lambda x, z: .19 + .06 * math.exp(-((x - .3) ** 2 + (z + .2) ** 2) / .3) - .04 * math.exp(-((x + .5) ** 2 + (z - .4) ** 2) / .15)
            M.quad(K('sand', 'c4ad84'), (x0, hgt(x0, z0), z0), (x1, hgt(x1, z0), z0), (x1, hgt(x1, z1), z1), (x0, hgt(x0, z1), z1), n=(0, 1, 0), cell=None)
    tube(K('paint', 'cfc8b4'), (s + .45, -.05, s + .45), (s + .45, 2.0, s + .45), .06, 10)
    lathe(K('paint', '9d3a2f'), [(1.25, 1.88), (1.2, 1.96), (.06, 2.42), (0, 2.44)], c=(s + .45, 0, s + .45), seg=16)
    lathe(K('paint', '8f8a80'), [(0, 1.86), (1.25, 1.88)], c=(s + .45, 0, s + .45), seg=16)
    for i in range(9):
        a = i * 2.39; r = .25 + .8 * ((i * .37) % 1)
        ball(K('paint', 'ddd6c6'), (s + .45 + math.cos(a) * r, 2.42 - .5 * r / 1.2 + .02, s + .45 + math.sin(a) * r), .07, 6)
    emit('sandbox')


def bars():
    post = K('paint', '44515a')
    for x in (-1.0, 1.0):
        tube(post, (x, -.05, 0), (x, 2.42, 0), .045, 10); footing(x, 0)
        tube(post, (x * 1.0, -.05, .9), (x * 1.0, 1.45, .9), .04, 8); footing(x, .9)
    tube(K('steel', '9a9d9f'), (-1.0, 2.3, 0), (1.0, 2.3, 0), .017, 8)
    tube(K('steel', '9a9d9f'), (-1.0, 1.35, .9), (1.0, 1.35, .9), .017, 8)
    emit('bars')


# ------------------------------------------------------------------ garages

def garage(name, wall, wall_hex, gate_hex, rust):
    """One lock-up: front at -z (3.3 m wide, 6 m deep), shared side walls half thick."""
    W, D, H = 3.3, 6.0, 2.55
    wk = K(wall, wall_hex)
    for sx in (-1, 1):
        box(wk, (sx * (W / 2 - .07), (H - .12) / 2 - .1, .12), (.14, H - .12 + .2, D - .24), cell=.5, skip=('-y',))
    box(wk, (0, (H - .15) / 2 - .1, D / 2 - .1), (W - .28, H + .05, .2), cell=.5, skip=('-y',))
    for sx in (-1, 1):
        box(wk, (sx * (W / 2 - .2), H / 2 - .1, -D / 2 + .12), (.4, H + .2, .24), cell=.4, skip=('-y',))
    box(K('concrete', 'b2ada1'), (0, H - .15, -D / 2 + .12), (W, .3, .26), cell=.4)
    # Roof slab with roofing felt laid in strips, overhanging at the front with a drip edge.
    slope = .12
    for i in range(7):
        z0, z1 = -D / 2 - .3 + i * (D + .4) / 7, -D / 2 - .3 + (i + 1) * (D + .4) / 7
        y0, y1 = H + .02 - slope * (i / 7), H + .02 - slope * ((i + 1) / 7)
        M.quad(K('felt', '33322f'), (-W / 2 - .03, y0 + .012 * (i % 2), z0), (W / 2 + .03, y0 + .012 * (i % 2), z0), (W / 2 + .03, y1, z1), (-W / 2 - .03, y1, z1), n=(0, 1, 0), cell=.6)
    box(K('concrete', 'a9a499'), (0, H - .05, -D / 2 - .15), (W + .04, .12, .32))
    box(K('steel', '5d6061'), (0, H + .015, -D / 2 - .31), (W + .06, .06, .03))
    for sx in (-1, 1): M.quad(K('felt', '33322f'), (sx * (W / 2 + .03), H + .02, -D / 2 - .3), (sx * (W / 2 + .03), H - .1, -D / 2 - .3), (sx * (W / 2 + .03), H - .1 - slope, D / 2 + .1), (sx * (W / 2 + .03), H + .02 - slope, D / 2 + .1), n=(sx, 0, 0), cell=.8)
    # Steel gate leaves, frame angles, stiffeners, hinges, a wicket door, a hasp and padlock.
    g = K('paint', gate_hex)
    gz = -D / 2 + .1
    box(K('steel', '3d3f40'), (0, .02, gz - .02), (W - .8, .04, .1))
    for sx in (-1, 1):
        cx = sx * .625
        box(g, (cx, 1.12, gz), (1.23, 2.18, .03), cell=.3)
        for y in (.06, 1.12, 2.19): box(g, (cx, y, gz - .025), (1.23, .05, .03))
        for x in (cx - .59, cx + .59): box(g, (x, 1.12, gz - .025), (.05, 2.18, .03))
        for y in (.35, 1.9): tube(K('steel', '2e3031'), (sx * 1.24, y - .06, gz - .04), (sx * 1.24, y + .06, gz - .04), .025, 8)
    for a, b in (((.12, .1), (.12, 1.85)), ((.95, .1), (.95, 1.85)), ((.12, 1.85), (.95, 1.85))):
        obox(K('steel', '2f3132'), (a[0], a[1], gz - .045), (b[0], b[1], gz - .045), .012, .012, up=(0, 0, 1))
    box(K('steel', '2b2c2d'), (0, 1.05, gz - .06), (.18, .06, .04))
    box(K('steel', '62605a'), (.02, .98, gz - .08), (.07, .09, .035))
    box(K('concrete', 'a39e93'), (0, .03, -D / 2 - .25), (W, .08, .5), cell=.4)
    emit(name, rust=rust)


# ------------------------------------------------------------------ bus shelter

def mosaic_colour(u, v):
    """Abstract tiled mural: blue field, an ochre sun, ears of wheat."""
    base = ['2f5f8a', '356c96', '2a5680', '3b77a0', '4a86ab']
    c = base[int(kit['rnd'](round(u * 50), round(v * 50), 3) * len(base))]
    du, dv = (u - .72) * 4.4, (v - .64) * 2.0
    if du * du + dv * dv < .3: c = ['d8a23c', 'e0b04a', 'cf9330'][int(kit['rnd'](round(u * 50), round(v * 50), 4) * 3)]
    elif du * du + dv * dv < .46 and kit['rnd'](round(u * 50), round(v * 50), 5) < .55: c = 'e8c66a'
    for k, x0 in enumerate((.12, .22, .32)):
        stem = x0 + .06 * v
        if abs(u - stem) < .012 and v < .75: c = 'c9a646'
        if v > .4 and v < .78 and abs(u - stem) < .035 and (round(v * 50) % 2 == 0): c = 'e2c15a'
    if v < .08: c = 'd9d4c4'
    return c


def busstop():
    conc = K('concrete', 'c9c4b6')
    box(K('concrete', 'b5b0a4'), (0, .06, -.05), (5.6, .12, 2.5), cell=.6)
    box(conc, (0, 1.36, 1.0), (4.7, 2.5, .16), cell=.5)
    for sx in (-1, 1):
        box(conc, (sx * 2.27, 1.36, .25), (.16, 2.5, 1.35), cell=.5)
    # Window in the left side wall: frame of the wall around an opening.
    box(K('steel', '30353a'), (-2.27, 1.6, .2), (.18, .9, .8))
    box(K('concrete', 'bcb7aa'), (0, 2.72, -.05), (5.3, .22, 2.3), cell=.5)
    box(K('paint', '8c3b2c'), (0, 2.73, -1.205), (5.32, .2, .02))
    # Mosaic of 12 cm tiles on the inside of the back wall.
    nu, nv = 36, 17
    for i in range(nu):
        for j in range(nv):
            u0, v0 = -2.2 + 4.4 * i / nu, .38 + 2.0 * j / nv
            u1, v1 = u0 + 4.4 / nu - .012, v0 + 2.0 / nv - .012
            M.quad(K('tile', mosaic_colour(i / nu, j / nv)), (u0, v0, .915), (u1, v0, .915), (u1, v1, .915), (u0, v1, .915), n=(0, 0, -1), cell=None)
    # Bench on steel brackets, litter urn, sign post with a plate.
    for x in (-1.5, 0, 1.5):
        obox(K('steel', '30343a'), (x, .45, .9), (x, .45, .5), .05, .04)
        tube(K('steel', '30343a'), (x, .12, .7), (x, .45, .7), .025, 6)
    for z in (.55, .68, .81): box(K('wood', '7a5c3e'), (0, .47, z), (3.6, .035, .11), cell=.3)
    tube(K('paint', '9ea3a6'), (3.2, -.1, -1.0), (3.2, 2.75, -1.0), .04, 8)
    box(K('paint', '2a57a5'), (3.2, 2.45, -1.03), (.48, .48, .02))
    box(K('paint', 'e8e6df'), (3.2, 2.47, -1.045), (.3, .16, .01))
    for x in (3.12, 3.28): box(K('rubber', '202020'), (x, 2.37, -1.05), (.06, .06, .01))
    emit('busstop')


# ------------------------------------------------------------------ war memorial

def star(k, c, r, depth, n=(0, 0, -1)):
    pts = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        rr = r if i % 2 == 0 else r * .4
        pts.append((c[0] + rr * math.cos(a), c[1] + rr * math.sin(a)))
    z0, z1 = c[2], c[2] - depth
    for i in range(10):
        (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % 10]
        M.tri(k, (c[0], c[1], z1), (x0, y0, z1), (x1, y1, z1), n=(0, 0, -1))
        M.quad(k, (x0, y0, z0), (x1, y1, z0), (x1, y1, z1), (x0, y0, z1), n=norm((y1 - y0, -(x1 - x0), 0)), cell=None)


def memorial():
    stone, granite = K('stone', 'b7b2a8'), K('granite', '3a3937')
    box(stone, (0, .08, 0), (7.2, .16, 7.2), cell=.6)
    box(stone, (0, .23, .3), (5.0, .14, 5.0), cell=.6)
    for i in range(2): box(stone, (0, .08 + .07 * i, -2.75 - .2 * i), (2.6, .14, .4))
    frustum(granite, .3, 1.7, 2.0, 2.0, 1.85, 1.85, 0, .5, cell=.4)
    box(granite, (0, 1.76, .5), (2.05, .12, 2.05))
    frustum(K('stone', 'c4c0b6'), 1.82, 7.0, .95, .95, .52, .52, 0, .5, cell=.6)
    lathe(K('stone', 'c4c0b6'), [(.37, 7.0), (0, 7.45)], c=(0, 0, .5), seg=4)
    star(K('gold', 'b08a45'), (0, 5.9, .19), .3, .05)
    # Plaque with engraved lines on the plinth face.
    box(K('stone', '9b9891'), (0, 1.05, -.47), (1.4, .95, .03))
    for r in range(9):
        w = 1.15 if r == 0 else .4 + .6 * kit['rnd'](r, 3, 1)
        for col in ((-.33, .33) if r else (0,)):
            box(K('granite', '2a2928'), (col, 1.43 - r * .095, -.488), (w if r == 0 else .5 * w, .025, .008))
    # Wreath leaning on the plinth.
    for i in range(28):
        a = i * 2 * math.pi / 28
        p = (math.cos(a) * .32, .64 + math.sin(a) * .32, -.56 + math.sin(a) * .05)
        ball(K('leaf', rng.choice(['2c4528', '345230', '263d22'])), p, .08, 6)
    for s in (-1, 1): obox(K('cloth', '9c2a26'), (s * .05, .4, -.7), (s * .2, .05, -.74), .07, .01, up=(0, 0, 1))
    # Flower beds with kerbs on both sides of the steps.
    for sx in (-1, 1):
        cx = sx * 2.3
        for a, b in (((-.8, -1.9), (.8, -1.9)), ((.8, -1.9), (.8, -1.1)), ((.8, -1.1), (-.8, -1.1)), ((-.8, -1.1), (-.8, -1.9))):
            obox(K('concrete', 'a9a49a'), (cx + a[0], .3, a[1]), (cx + b[0], .3, b[1]), .08, .14)
        M.quad(K('sand', '4a3c2e'), (cx - .76, .34, -1.86), (cx + .76, .34, -1.86), (cx + .76, .34, -1.14), (cx - .76, .34, -1.14), n=(0, 1, 0), cell=.3)
        for i in range(34):
            x, z = cx + rng.uniform(-.7, .7), rng.uniform(-1.8, -1.2)
            hgt = rng.uniform(.12, .3)
            tube(K('leaf', '3f5d34'), (x, .34, z), (x, .34 + hgt, z), .006, 3, caps=False)
            ball(K('cloth', rng.choice(['b82a2c', 'c83a34', 'e2ddd0', 'a8222a'])), (x, .34 + hgt, z), .035, 6)
    # Posts with a hanging chain around the platform (open at the front).
    posts = [(-3.4, -3.4), (-3.4, 0), (-3.4, 3.4), (0, 3.4), (3.4, 3.4), (3.4, 0), (3.4, -3.4)]
    for x, z in posts: tube(K('paint', '2b2b2a'), (x, .16, z), (x, .72, z), .04, 8); ball(K('paint', '2b2b2a'), (x, .74, z), .055, 8)
    for (x0, z0), (x1, z1) in zip(posts, posts[1:]): chain((x0, .66, z0), (x1, .66, z1), .16, K('paint', '2b2b2a'), .09)
    emit('memorial', rust=.3)


# ------------------------------------------------------------------ well

def well():
    """Concrete rings, a plank lid with a hatch, a gabled wooden hood over a winding drum and crank."""
    lathe(K('concrete', 'b8b3a6'), [(.62, -.1), (.62, .3), (.605, .31), (.605, .33), (.62, .34), (.62, .64), (.605, .65), (.605, .67), (.62, .68), (.62, .9), (.52, .9), (.52, .2)], seg=20)
    lathe(K('granite', '161a19'), [(.52, .25), (0, .25)], seg=20)
    for i in range(7):
        x = -.48 + i * .14
        if x > 0: continue
        hl = math.sqrt(max(.01, .6 ** 2 - x * x))
        box(K('wood', '8a7a62'), (x + .07, .92, 0), (.13, .04, 2 * hl - .04))
    box(K('wood', '7a6a52'), (.3, .93, 0), (.58, .04, .7))
    wood = K('wood', '7b6248')
    for sx in (-1, 1):
        box(wood, (sx * .78, .8, 0), (.12, 1.9, .12), cell=.3)
        box(wood, (sx * .78, .05, 0), (.4, .1, .14))
    box(wood, (0, 1.78, 0), (1.72, .1, .1))
    for sz in (-1, 1):
        M.quad(K('wood', '6e5841'), (-.95, 1.55, sz * .62), (.95, 1.55, sz * .62), (.95, 2.12, 0), (-.95, 2.12, 0), n=(0, .8, sz * .6), cell=.25)
        M.quad(K('wood', '6e5841'), (.95, 1.53, sz * .62), (-.95, 1.53, sz * .62), (-.95, 2.1, 0), (.95, 2.1, 0), n=(0, -.8, -sz * .6), cell=.25)
    for sx in (-1, 1):
        M.tri(wood, (sx * .84, 1.55, -.6), (sx * .84, 1.55, .6), (sx * .84, 2.1, 0), n=(sx, 0, 0))
        M.tri(wood, (sx * .84, 1.55, .6), (sx * .84, 1.55, -.6), (sx * .84, 2.1, 0), n=(-sx, 0, 0))
    tube(K('bark', '6b5a46'), (-.72, 1.18, 0), (.72, 1.18, 0), .1, 12)
    for x in (-.3, -.15, 0, .15): tube(K('steel', '4a4746'), (x - .03, 1.18, 0), (x + .03, 1.18, 0), .108, 12, caps=False)
    path(K('steel', '3e3c3a'), [(.72, 1.18, 0), (.9, 1.18, 0), (.9, 1.18, -.32), (1.02, 1.18, -.32)], .016, 6)
    chain((0, 1.08, .06), (0, .55, .06))
    lathe(K('steel', 'a3a7a5'), [(.13, 0), (.15, .02), (.16, .28), (.15, .28), (.12, .02), (0, .02)], c=(.38, .92, -.28), seg=12)
    path(K('steel', '6b6e6f'), [(.22, 1.2, -.28), (.38, 1.35, -.28), (.54, 1.2, -.28)], .006, 4)
    emit('well', rust=.7)


# ------------------------------------------------------------------ lamps

def cobra(x0, y0, z0, k_body=K('paint', 'a2a6a6')):
    """Cobra-head luminaire: cast housing over a prismatic bowl, mounted at (x0,y0,z0), facing -z."""
    N, L = 10, .72
    def section(t):
        w = .13 + .07 * math.sin(math.pi * min(1, t * 1.25))
        h = .07 + .07 * math.sin(math.pi * min(1, t * 1.1)) * (1 - .4 * t)
        return w, h
    rings_top, rings_bot = [], []
    for i in range(N + 1):
        t = i / N
        w, h = section(t)
        z = z0 - t * L
        top, bot = [], []
        for j in range(9):
            a = math.pi * j / 8
            top.append((x0 + w * math.cos(a), y0 + h * math.sin(a), z))
            bot.append((x0 + w * .9 * math.cos(a), y0 - .02 - .06 * math.sin(a) * math.sin(math.pi * t) ** .6, z))
        rings_top.append(top); rings_bot.append(bot)
    for i in range(N):
        for j in range(8):
            a, b, c, d = rings_top[i][j], rings_top[i][j + 1], rings_top[i + 1][j + 1], rings_top[i + 1][j]
            mid = ((a[0] + c[0]) / 2 - x0, (a[1] + c[1]) / 2 - y0 + .01, 0)
            M.quad(k_body, a, b, c, d, n=norm(mid), cell=None)
            a, b, c, d = rings_bot[i][j], rings_bot[i][j + 1], rings_bot[i + 1][j + 1], rings_bot[i + 1][j]
            M.quad(K('lens', 'ffffff'), a, b, c, d, n=(0, -1, 0), cell=None)
        for s in (0, 8):
            M.quad(k_body, rings_top[i][s], rings_top[i + 1][s], rings_bot[i + 1][s], rings_bot[i][s], n=(1 if s == 0 else -1, 0, 0), cell=None)
    for ring, sgn in ((rings_top[0], 1), (rings_top[-1], -1)):
        c = (x0, y0 - .02, ring[0][2])
        for j in range(8): M.tri(k_body, c, ring[j], ring[j + 1], n=(0, 0, sgn))
    tube(k_body, (x0, y0 + .02, z0 + .12), (x0, y0 + .02, z0 - .05), .045, 8)


def lamp_arm():
    """Bracket for the concrete poles: clamp bands and a rising curved arm with a cobra head (toward -z)."""
    k = K('paint', '8c9294')
    for y in (0, -.45): lathe(k, [(.115, y - .04), (.115, y + .04)], seg=14)
    pts = [(0, -.4, -.115), (0, -.1, -.4), (0, .2, -.85), (0, .38, -1.35), (0, .45, -1.75)]
    path(k, pts, .026, 8)
    tube(k, (0, 0, -.115), (0, .2, -.6), .02, 6)
    cobra(0, .46, -1.78)
    emit('lamp-arm', rust=.5)


def lamppost():
    """Free-standing steel lamp post (8 m) with a single curved arm and cobra head."""
    k = K('paint', '7b8184')
    box(K('concrete', 'a29d92'), (0, .05, 0), (.5, .14, .5))
    box(K('steel', '565a5c'), (0, .13, 0), (.34, .025, .34))
    for sx in (-1, 1):
        for sz in (-1, 1): tube(K('steel', '444748'), (sx * .13, .13, sz * .13), (sx * .13, .19, sz * .13), .015, 6)
    lathe(k, [(.095, .14), (.095, 1.1), (.085, 1.12), (.075, 4.0), (.062, 7.9), (.05, 8.05), (0, 8.06)], seg=8)
    box(k, (0, .75, -.09), (.12, .32, .02))
    pts = [(0, 7.6, 0), (0, 8.05, -.35), (0, 8.3, -.95), (0, 8.36, -1.5)]
    path(k, pts, .032, 8)
    cobra(0, 8.37, -1.52)
    emit('lamppost', rust=.6)


# ------------------------------------------------------------------ flag and litter

def flag():
    """Flag cloth 1.5 x 1 m; origin at the top of the hoist; u (metres from the hoist) drives the wave."""
    nu, nv, Wf, Hf = 20, 12, 1.5, 1.0
    for i in range(nu):
        for j in range(nv):
            x0, x1 = .05 + Wf * i / nu, .05 + Wf * (i + 1) / nu
            y0, y1 = -Hf * (j + 1) / nv, -Hf * j / nv
            col = '2a5ab0' if j < nv / 2 else 'e3b52c'
            M.quad(K('cloth', col), (x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0), n=(0, 0, -1), cell=None)
    for y in (-.02, -.98): tube(K('steel', '8c8f90'), (0, y, 0), (.06, y, 0), .012, 6)
    emit('flag')


def branch(name, seed, length):
    r = random.Random(seed)
    bk = K('bark', '54473a')
    a = (-length / 2, .05, 0); m = (0, .09, r.uniform(-.15, .15)); b = (length / 2, .04, r.uniform(-.2, .2))
    tube(bk, a, m, .055, 7); tube(bk, m, b, .04, 7)
    for i in range(5):
        t = r.uniform(.15, .95)
        p = lerp(a, m, t * 2) if t < .5 else lerp(m, b, (t - .5) * 2)
        ang = r.uniform(-1.2, 1.2) + (math.pi if i % 2 else 0)
        L = r.uniform(.3, .8)
        q = (p[0] + math.cos(ang) * L * .5, p[1] + r.uniform(.02, .25), p[2] + math.sin(ang) * L)
        tube(bk, p, q, r.uniform(.012, .022), 5)
    emit(name)


def stump():
    lathe(K('bark', '4e4236'), [(.26, -.05), (.25, .12), (.22, .3)], seg=12)
    lathe(K('wood', '9c8263'), [(.22, .3), (0, .33)], seg=12)
    for i in range(4):
        a = i * 1.6 + .3
        tube(K('bark', '4e4236'), (math.cos(a) * .2, .05, math.sin(a) * .2), (math.cos(a) * .45, -.04, math.sin(a) * .45), .06, 6)
    emit('stump')


def mailbox(name, color):
    """Letterbox for a fence post: sloping lid over a slot with a flap, a door with a lock, hinges and a bracket."""
    k = K('paint', color)
    W, Hh, D = .32, .4, .14
    box(k, (0, Hh / 2, -D / 2), (W, Hh, D), cell=.12)
    M.quad(k, (-W / 2 - .02, Hh + .005, .01), (W / 2 + .02, Hh + .005, .01), (W / 2 + .02, Hh - .03, -D - .035), (-W / 2 - .02, Hh - .03, -D - .035), n=(0, .97, -.25), cell=None)
    M.quad(k, (W / 2 + .02, Hh - .002, .01), (-W / 2 - .02, Hh - .002, .01), (-W / 2 - .02, Hh - .037, -D - .035), (W / 2 + .02, Hh - .037, -D - .035), n=(0, -.97, .25), cell=None)
    box(K('steel', '1f2120'), (0, Hh - .09, -D - .001), (.22, .02, .004))
    box(k, (0, Hh - .07, -D - .008), (.24, .03, .01))
    box(k, (0, .15, -D - .006), (W - .05, .2, .008))
    for y in (.08, .22): tube(K('steel', '4d4f4e'), (-W / 2 + .03, y - .015, -D - .01), (-W / 2 + .03, y + .015, -D - .01), .008, 6)
    tube(K('steel', 'b9b3a0'), (W / 2 - .06, .15, -D - .01), (W / 2 - .06, .15, -D - .02), .012, 8)
    box(K('steel', '3a3c3b'), (0, .2, .015), (.06, .3, .03))
    emit(name, rust=1.2)


def kiosk():
    """Small street kiosk: steel frame, glazed front with goods behind, a sign band, an overhanging roof."""
    W, D, Hh = 2.6, 1.9, 2.45
    frame, panel = K('paint', '4a6474'), K('paint', 'b9b6a8')
    box(K('concrete', 'a29d92'), (0, .06, 0), (W + .2, .12, D + .2), cell=.5)
    for sx in (-1, 1):
        for sz in (-1, 1): box(frame, (sx * (W / 2 - .04), .12 + Hh / 2, sz * (D / 2 - .04)), (.08, Hh, .08))
    for sx in (-1, 1): box(panel, (sx * (W / 2 - .02), .12 + Hh / 2, 0), (.04, Hh, D - .1), cell=.4)
    box(panel, (0, .12 + Hh / 2, D / 2 - .02), (W - .1, Hh, .04), cell=.4)
    box(panel, (0, .12 + .45, -D / 2 + .02), (W - .1, .9, .04), cell=.4)
    for x in (-.65, .65): box(frame, (x, .12 + .9 + .65, -D / 2 + .02), (.05, 1.3, .06))
    box(frame, (0, 1.02, -D / 2 + .01), (W - .1, .05, .08))
    M.quad(K('glass', '8fa3ad'), (-W / 2 + .06, 1.05, -D / 2 + .03), (W / 2 - .06, 1.05, -D / 2 + .03), (W / 2 - .06, 2.3, -D / 2 + .03), (-W / 2 + .06, 2.3, -D / 2 + .03), n=(0, 0, -1), cell=None)
    for i in range(5):
        for j in range(3):
            c = rng.choice(['b8432f', 'd9b44a', '3f6f9a', 'e6e1d3', '5c8a4e', '9a3b6a'])
            box(K('plastic', c), (-1.0 + i * .5 + rng.uniform(-.05, .05), 1.2 + j * .36, -D / 2 + .25), (.36, .26 + rng.uniform(-.05, .05), .2))
    box(K('wood', '8a6a48'), (0, 1.0, -D / 2 - .12), (W - .3, .04, .28))
    box(K('paint', '9b2f27'), (0, 2.42, -D / 2 - .03), (W + .1, .3, .04))
    box(K('paint', 'e8e2d0'), (0, 2.42, -D / 2 - .052), (W - .4, .14, .01))
    box(K('felt', '2f2e2b'), (0, 2.66, -.1), (W + .4, .08, D + .6), cell=.5)
    box(K('steel', '6d7072'), (0, 2.6, -D / 2 - .4), (W + .4, .06, .03))
    emit('kiosk', rust=.8)


def goal():
    """Mini football goal: 3 x 2 m steel tube frame with a sagging net, painted white long ago."""
    k = K('paint', 'cfccc2')
    path(k, [(-1.5, 0, 0), (-1.5, 2.0, 0), (1.5, 2.0, 0), (1.5, 0, 0)], .04, 10)
    path(k, [(-1.5, 0, 0), (-1.5, 0, .9), (1.5, 0, .9), (1.5, 0, 0)], .025, 8)
    for x in (-1.5, 1.5): tube(k, (x, 2.0, 0), (x, 0, .9), .025, 8)
    net = K('steel', '9a9a94')
    for i in range(13):
        x = -1.5 + i * .25
        path(net, [(x, 2.0, 0), (x, 1.2, .5), (x, 0, .9)], .004, 3, caps=False)
    for j in range(7):
        t = j / 6
        y, z = 2.0 * (1 - t), .9 * t ** .8
        tube(net, (-1.5, y, z), (1.5, y, z), .004, 3, caps=False)
    emit('goal', rust=1.1)


def hoop():
    """Basketball post: steel pole with an arm, a plywood backboard and a ring with a chain net."""
    k = K('paint', '3e5566')
    tube(k, (0, -.1, .6), (0, 3.2, .6), .06, 10)
    path(k, [(0, 3.2, .6), (0, 3.25, .2), (0, 3.25, 0)], .045, 8)
    box(K('concrete', 'a29d92'), (0, .02, .6), (.4, .06, .4))
    box(K('wood', 'c8c0ac'), (0, 3.25, -.02), (1.8, 1.05, .03), cell=.3)
    box(K('paint', 'b8442f'), (0, 3.05, -.04), (.6, .04, .01))
    ring = [(math.cos(a) * .23, 3.05, -.3 + math.sin(a) * .23) for a in [i * 2 * math.pi / 16 for i in range(17)]]
    path(K('paint', 'c45a2c'), ring, .01, 6, caps=False)
    for i in range(8):
        a = i * 2 * math.pi / 8
        chain((math.cos(a) * .23, 3.05, -.3 + math.sin(a) * .23), (math.cos(a) * .14, 2.65, -.3 + math.sin(a) * .14), 0, K('steel', '8a8d8f'), .05)
    emit('hoop', rust=.9)


def table():
    """Yard table for dominoes and chess: concrete legs, a weathered board top, two benches."""
    for x in (-.5, .5): box(K('concrete', 'a7a398'), (x, .36, 0), (.12, .72, .5), cell=.2)
    box(K('wood', '8e7a60'), (0, .76, 0), (1.5, .05, .8), cell=.25)
    for sz in (-1, 1):
        for x in (-.55, .55): box(K('concrete', 'a7a398'), (x, .21, sz * .75), (.1, .42, .3))
        box(K('wood', '8a765c'), (0, .45, sz * .75), (1.6, .045, .3), cell=.25)
    emit('domino')


bench(); bench_plain(); urn(); bins()
for nm, c in (('mailbox-a', '2e5b9a'), ('mailbox-b', '3d6b3c'), ('mailbox-c', '8a8d8f')): mailbox(nm, c)
kiosk(); goal(); hoop(); table()
swing(); slide(); carousel(); climber(); sandbox(); bars()
garage('garage-a', 'brick', 'b8a596', '3f5d44', .9)
garage('garage-b', 'brick', 'e2ddd2', '3b5878', .7)
garage('garage-c', 'concrete', 'b7b2a7', '6a4a36', 1.3)
busstop(); memorial(); well(); lamp_arm(); lamppost(); flag()
branch('branch-a', 3, 2.4); branch('branch-b', 7, 1.6); stump()
bpy.data.objects.remove(GROUND)
bpy.ops.export_scene.gltf(filepath=str(Path(OUT).resolve()), export_format='GLB', export_yup=True, export_apply=False,
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_materials='EXPORT', export_image_format='NONE',
                          export_normals=True, export_texcoords=True, export_cameras=False, export_lights=False)
