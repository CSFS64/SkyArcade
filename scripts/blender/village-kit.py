"""Village house kit, modelled and baked in Blender (bpy, headless).

Builds every original house variant used by the game (village-visual.mjs originalVariant) as real
geometry: wall openings with reveals, framed and mullioned windows, carved surrounds, log walls with
notched corners, roofs with thickness, fascia, ridge caps, gutters, chimneys, porches with steps and
railings, verandas. Ambient occlusion is baked in Cycles into a vertex colour (with weathering),
then everything is exported as one glTF binary. UVs are in metres; the game divides them by each
material's texture repeat.

Coordinates in this file are the game's (Y up, the yard and door on +Z, the street on -Z).

Run:  python3.13 scripts/blender/village-kit.py specs.json out.glb
(specs.json from scripts/blender/kit-specs.mjs; pip install bpy needs Python 3.13.)
"""
import json, math, os, sys

import bpy

SPECS, OUT = sys.argv[-2], sys.argv[-1]
CELL = .55  # tessellation for the vertex-AO bake (metres)
UV_SPAN = 64.  # the game unpacks: metres = (uv - .5) * 64


def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def norm(a):
    l = math.sqrt(dot(a, a)) or 1
    return (a[0] / l, a[1] / l, a[2] / l)
def lerp(a, b, t): return add(a, mul(sub(b, a), t))


def rnd(*k):
    x = math.sin(sum((i + 1) * 12.9898 * (v + .37) for i, v in enumerate(k))) * 43758.5453
    return x - math.floor(x)


class Mesh:
    """Per-material vertex/face/uv lists; flat by default, smooth faces where asked."""

    def __init__(self):
        self.mats, self.verts, self.faces = [], [], []  # faces: (indices, uvs, mat, smooth)

    def mat(self, key):
        if key not in self.mats: self.mats.append(key)
        return self.mats.index(key)

    def vert(self, p):
        self.verts.append(p)
        return len(self.verts) - 1

    def face(self, key, pts, uvs, smooth=False):
        self.faces.append(([self.vert(p) for p in pts], uvs, self.mat(key), smooth))

    def quad(self, key, p0, p1, p2, p3, n=None, cell=CELL, uvp=None):
        """Planar quad, outward normal n, tessellated to `cell`; UV is a world-anchored projection in metres."""
        fn = norm(cross(sub(p1, p0), sub(p3, p0)))
        if n is not None and dot(fn, n) < 0: p1, p3 = p3, p1
        if n is None: n = fn
        n = norm(cross(sub(p1, p0), sub(p3, p0)))
        if abs(n[1]) < .985: U = norm(cross((0, 1, 0), n)); U = (-U[0], -U[1], -U[2])
        else: U = (1, 0, 0)
        V = cross(n, U)
        if uvp: U, V = uvp
        nu = max(1, math.ceil(math.dist(p0, p1) / cell)) if cell else 1
        nv = max(1, math.ceil(math.dist(p0, p3) / cell)) if cell else 1
        grid = [[None] * (nu + 1) for _ in range(nv + 1)]
        for j in range(nv + 1):
            a, b = lerp(p0, p3, j / nv), lerp(p1, p2, j / nv)
            for i in range(nu + 1): grid[j][i] = lerp(a, b, i / nu)
        idx = [[self.vert(grid[j][i]) for i in range(nu + 1)] for j in range(nv + 1)]
        m = self.mat(key)
        for j in range(nv):
            for i in range(nu):
                q = [idx[j][i], idx[j][i + 1], idx[j + 1][i + 1], idx[j + 1][i]]
                self.faces.append((q, [(dot(self.verts[k], U), dot(self.verts[k], V)) for k in q], m, False))

    def tri(self, key, a, b, c, n=None):
        fn = norm(cross(sub(b, a), sub(c, a)))
        if n is not None and dot(fn, n) < 0: b, c = c, b
        n = norm(cross(sub(b, a), sub(c, a)))
        U = norm(cross((0, 1, 0), n)) if abs(n[1]) < .985 else (1, 0, 0)
        U = (-U[0], -U[1], -U[2]) if abs(n[1]) < .985 else U
        V = cross(n, U)
        self.face(key, [a, b, c], [(dot(p, U), dot(p, V)) for p in (a, b, c)])

    def box(self, key, c, s, yaw=0., cell=None, skip=()):
        """Axis box centred at c with size s, rotated about Y; `skip` drops faces ('-y' etc.)."""
        cy, sy = math.cos(yaw), math.sin(yaw)
        R = lambda p: add(c, (p[0] * cy + p[2] * sy, p[1], -p[0] * sy + p[2] * cy))
        hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2
        P = lambda x, y, z: R((x * hx, y * hy, z * hz))
        Nn = lambda n: sub(R(n), c)
        faces = {'+x': ((1, -1, -1), (1, -1, 1), (1, 1, 1), (1, 1, -1)), '-x': ((-1, -1, 1), (-1, -1, -1), (-1, 1, -1), (-1, 1, 1)),
                 '+y': ((-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1)), '-y': ((-1, -1, 1), (1, -1, 1), (1, -1, -1), (-1, -1, -1)),
                 '+z': ((1, -1, 1), (-1, -1, 1), (-1, 1, 1), (1, 1, 1)), '-z': ((-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1))}
        normals = {'+x': (1, 0, 0), '-x': (-1, 0, 0), '+y': (0, 1, 0), '-y': (0, -1, 0), '+z': (0, 0, 1), '-z': (0, 0, -1)}
        for k, f in faces.items():
            if k in skip: continue
            self.quad(key, *[P(*v) for v in f], n=Nn(normals[k]), cell=cell)

    def cyl(self, key, a, b, r, seg=6, cell=1.5, caps=None, phase=0.):
        """Smooth-shaded prism from a to b; caps=material key for the ends."""
        ax = norm(sub(b, a))
        ref = (0, 1, 0) if abs(ax[1]) < .9 else (1, 0, 0)
        e1 = norm(cross(ax, ref)); e2 = cross(ax, e1)
        L = math.dist(a, b); n = max(1, math.ceil(L / cell))
        ring = lambda p, k: add(p, add(mul(e1, r * math.cos(phase + 2 * math.pi * k / seg)), mul(e2, r * math.sin(phase + 2 * math.pi * k / seg))))
        rows = [[self.vert(ring(lerp(a, b, j / n), k)) for k in range(seg + 1)] for j in range(n + 1)]
        m = self.mat(key)
        for j in range(n):
            for k in range(seg):
                q = [rows[j][k], rows[j + 1][k], rows[j + 1][k + 1], rows[j][k + 1]]
                self.faces.append((q, [(L * j / n, r * 2 * math.pi * k / seg), (L * (j + 1) / n, r * 2 * math.pi * k / seg),
                                       (L * (j + 1) / n, r * 2 * math.pi * (k + 1) / seg), (L * j / n, r * 2 * math.pi * (k + 1) / seg)], m, True))
        if caps:
            for p, s in ((a, -1), (b, 1)):
                pts = [ring(p, k) for k in range(seg)]
                if s < 0: pts = pts[::-1]
                self.face(caps, pts, [(dot(q, e1) * 2, dot(q, e2) * 2) for q in pts])


def spans(lo, hi, holes):
    """Intervals of [lo,hi] outside the holes (each (a,b))."""
    out, x = [], lo
    for a, b in sorted(holes):
        if b <= x or a >= hi: continue
        if a > x: out.append((x, a))
        x = max(x, b)
    if x < hi: out.append((x, hi))
    return out


class House:
    def __init__(s, spec, fam):
        s.spec, s.fam, s.M, s.F = spec, fam, Mesh(), Mesh()
        s.wall = fam['wall']
        s.log = s.wall == 'wood'
        s.brick = s.wall == 'brick'
        s.baseRects, s.front = [], None

    # A wall face: origin o (bottom-left seen from outside), along U for L, up for H, outward normal N.
    def wall_face(s, key, o, U, N, L, H, holes, depth=.16, jamb='wall'):
        M = s.M
        us = sorted({0, L, *[h[0] for h in holes], *[h[1] for h in holes]})
        vs = sorted({0, H, *[h[2] for h in holes], *[h[3] for h in holes]})
        P = lambda u, v: add(add(o, mul(U, u)), (0, v, 0))
        for i in range(len(us) - 1):
            for j in range(len(vs) - 1):
                cu, cv = (us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2
                if any(h[0] < cu < h[1] and h[2] < cv < h[3] for h in holes): continue
                M.quad(key, P(us[i], vs[j]), P(us[i + 1], vs[j]), P(us[i + 1], vs[j + 1]), P(us[i], vs[j + 1]), n=N)
        inn = mul(N, -depth)
        for (u0, u1, v0, v1) in holes:  # reveals
            a, b, c, d = P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)
            M.quad(jamb, a, add(a, inn), add(d, inn), d, n=U, cell=.4)
            M.quad(jamb, b, c, add(c, inn), add(b, inn), n=mul(U, -1), cell=.4)
            M.quad(jamb, d, add(d, inn), add(c, inn), c, n=(0, -1, 0), cell=.4)
            M.quad(jamb, a, b, add(b, inn), add(a, inn), n=(0, 1, 0), cell=.4)

    def window(s, o, U, N, u0, u1, v0, v1, depth, main):
        """Frame, T-mullion, glass, sill and (village style) a carved surround on wall face (o,U,N)."""
        M, spec = s.M, s.spec
        w, h = u1 - u0, v1 - v0
        cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
        P = lambda u, v, d: add(add(o, mul(U, u)), add((0, v, 0), mul(N, d)))
        yaw = math.atan2(N[0], N[2])
        fd = -depth + .07  # frame plane
        for (u, v, sw, sh) in ((cu, v1 - .03, w, .06), (cu, v0 + .03, w, .06), (u0 + .03, cv, .06, h), (u1 - .03, cv, .06, h),
                               (cu, v0 + h * .66, w, .05), (cu, cv, .05, h)):
            M.box('frame', P(u, v, fd), (sw, sh, .07), yaw)
        # A narrow opening light (форточка) in the upper left pane.
        M.box('frame', P(u0 + w * .25, v0 + h * .66 + (h * .34) / 2, fd + .01), (.035, h * .34 - .06, .05), yaw)
        M.quad('glass', P(u0, v0, fd - .02), P(u1, v0, fd - .02), P(u1, v1, fd - .02), P(u0, v1, fd - .02), n=N, cell=.3)
        # Inner curtain/darkness a little further in: reads as a room, not a sticker.
        M.quad('dark', P(u0, v0, -depth - .25), P(u1, v0, -depth - .25), P(u1, v1, -depth - .25), P(u0, v1, -depth - .25), n=N, cell=None)
        # Sill: galvanised drip sill on brick/plaster, a board on logs.
        M.box('sill' if not s.log else 'trim', P(cu, v0 - .02, .02), (w + .1, .04, depth + .1), yaw)
        off = .065 if s.log else 0
        P = lambda u, v, d: add(add(o, mul(U, u)), add((0, v, 0), mul(N, d + off)))
        if s.brick:
            M.box('wall', P(cu, v1 + .14, .035), (w + .24, .28, .07), yaw)  # segmental lintel band
            M.box('wall', P(cu, v0 - .1, .03), (w + .18, .1, .06), yaw)
        elif main:
            t = .035
            for sgn in (-1, 1):
                M.box('trim', P(cu + sgn * (w / 2 + .08), cv, t / 2), (.13, h + .22, t), yaw)
            M.box('trim', P(cu, v1 + .14, t / 2 + .005), (w + .44, .14, t + .01), yaw)
            # Crown: a small pediment and a cornice board.
            a, b, c = P(u0 - .22, v1 + .21, .05), P(u1 + .22, v1 + .21, .05), P(cu, v1 + .21 + min(.34, w * .3), .05)
            M.tri('trim', a, b, c, n=N)
            back = mul(N, -.045)
            M.tri('trim', add(a, back), add(c, back), add(b, back), n=mul(N, -1))
            M.quad('trim', a, add(a, back), add(c, back), c, n=norm(add(mul(U, -1), (0, 1, 0))), cell=None)
            M.quad('trim', c, add(c, back), add(b, back), b, n=norm(add(U, (0, 1, 0))), cell=None)
            M.box('trim', P(cu, v1 + .21, .03), (w + .5, .04, .07), yaw)
            # Apron below the sill with a scalloped edge (three drops).
            M.box('trim', P(cu, v0 - .17, t / 2), (w + .3, .16, t), yaw)
            for k in range(3):
                M.box('trim', P(cu + (k - 1) * w * .33, v0 - .28, t / 2), (.12, .08, t), yaw)
            if spec['shutters']:
                for sgn in (-1, 1):
                    sc = cu + sgn * (w / 2 + .17 + w / 4)
                    M.box('shutter', P(sc, cv, .03), (w / 2, h, .04), yaw)
                    for k in (-1, 0, 1):
                        M.box('trim', P(sc, cv + k * h * .33, .055), (w / 2 - .06, .05, .012), yaw)
        else:
            M.box('trim', P(cu, v1 + .05, .02), (w + .16, .08, .04), yaw)

    def logs(s, o, U, N, L, H, holes, course, odd, ext=.28):
        """A log wall: round logs stacked, split at openings, protruding past both corners."""
        M, r = s.M, course * .56
        y = (course / 2 if odd else 0) + r
        while y < H - r * .4:
            for a, b in spans(-ext, L + ext, [(h[0], h[1]) for h in holes if h[2] - r < y < h[3] + r]):
                pa = add(add(o, mul(U, a)), add((0, y, 0), mul(N, -r * .55)))
                pb = add(add(o, mul(U, b)), add((0, y, 0), mul(N, -r * .55)))
                M.cyl('log', pa, pb, r, seg=7, cell=1.6, caps='logend', phase=rnd(a, y) * 2)
            y += course
        for (u0, u1, v0, v1) in holes:  # casing boards (колода) around openings
            yaw = math.atan2(N[0], N[2])
            P = lambda u, v, d: add(add(o, mul(U, u)), add((0, v, 0), mul(N, d)))
            for u in (u0 - .05, u1 + .05):
                M.box('trim', P(u, (v0 + v1) / 2, -.1), (.1, v1 - v0, .3), yaw)
            M.box('trim', P((u0 + u1) / 2, v1 + .05, -.1), (u1 - u0 + .2, .1, .3), yaw)

    def body(s, x, z, ww, dd, hh, rr, hip, windows, main):
        spec, M, F = s.spec, s.M, s.F
        y0 = spec['plinth']
        top, peak, e = y0 + hh, y0 + hh + rr, spec['overhang'] + (.12 if s.log else 0)
        # Plinth a little wider than the wall, with a drip ledge; the skirt in the game continues it to the ground.
        M.box('base', (x, y0 / 2, z), (ww + .12, y0, dd + .12), cell=CELL, skip=('-y',))
        M.box('sill', (x, y0 + .015, z), (ww + .18, .03, dd + .18), skip=('-y',))
        s.baseRects.append({'x': x, 'z': z, 'w': ww + .12, 'd': dd + .12})
        F.box('base', (x, y0 / 2, z), (ww + .12, y0, dd + .12), skip=('-y',))
        F.box('wall', (x, y0 + hh / 2, z), (ww, hh, dd), skip=('-y', '+y'))
        if main: s.front = {'x0': x - ww / 2, 'x1': x + ww / 2, 'z': z - dd / 2, 'eave': top}
        # Openings per side: (u0,u1,v0,v1) in wall-local coordinates.
        wh = min(1.32, hh * .48); vs = min(.95, hh * .3); wwin = min(1.12, ww / (windows + 1) * .62)
        door_u = None
        sides = []
        # (origin, U, N, length) for -z (street), +x, +z (yard), -x; counter-clockwise from outside.
        sides.append(((x - ww / 2, y0, z - dd / 2), (1, 0, 0), (0, 0, -1), ww))
        sides.append(((x + ww / 2, y0, z - dd / 2), (0, 0, 1), (1, 0, 0), dd))
        sides.append(((x + ww / 2, y0, z + dd / 2), (-1, 0, 0), (0, 0, 1), ww))
        sides.append(((x - ww / 2, y0, z + dd / 2), (0, 0, -1), (-1, 0, 0), dd))
        veranda = main and spec['veranda']
        vw = min(ww * .48, 4.2); vx = x + ww * .18
        for k, (o, U, N, L) in enumerate(sides):
            holes = []
            if k in (0, 2):
                n = windows if (main or k == 0) else max(1, windows - 1)
                for i in range(n):
                    c = L * (i + 1) / (n + 1)
                    if k == 2 and main and not veranda and abs((x + ww / 2 - c) - x) < .9: continue
                    if k == 2 and veranda and abs((x + ww / 2 - c) - vx) < vw / 2 + .3: continue
                    holes.append((c - wwin / 2, c + wwin / 2, vs, vs + wh))
                if k == 2 and main:
                    du = (x + ww / 2) - (vx - vw * .25 if veranda else x)
                    holes.append((du - .5, du + .5, 0, min(2.05, hh - .25)))
                    door_u = du
            elif main and L > 6.5:
                holes.append((L / 2 - wwin / 2, L / 2 + wwin / 2, vs, vs + wh))
            if s.log:
                s.logs(o, U, N, L, hh, holes, .25, k % 2 == 1)
            else:
                s.wall_face('wall', o, U, N, L, hh, holes, depth=.2 if s.brick else .16)
            for (u0, u1, v0, v1) in holes:
                if v0 == 0:
                    s.door(o, U, N, u0, u1, v1, k, veranda, y0)
                else:
                    s.window(o, U, N, u0, u1, v0, v1, .2 if s.log else (.2 if s.brick else .16), main)
                F.quad('glass', add(add(o, mul(U, u0)), add((0, v0, 0), mul(N, .02))), add(add(o, mul(U, u1)), add((0, v0, 0), mul(N, .02))),
                       add(add(o, mul(U, u1)), add((0, v1, 0), mul(N, .02))), add(add(o, mul(U, u0)), add((0, v1, 0), mul(N, .02))), n=N, cell=None)
        # Wall corners: pilasters on brick, corner boards on plaster, nothing extra on logs.
        if not s.log:
            for cx in (-1, 1):
                for cz in (-1, 1):
                    p = (x + cx * ww / 2, y0 + hh / 2, z + cz * dd / 2)
                    if s.brick:
                        M.box('wall', add(p, (-cx * .2, 0, cz * .03)), (.46, hh, .06), skip=('-y', '+y'))
                        M.box('wall', add(p, (cx * .03, 0, -cz * .2)), (.06, hh, .46), skip=('-y', '+y'))
                    elif main:
                        M.box('trim', add(p, (-cx * .07, 0, cz * .015)), (.16, hh, .03), skip=('-y',))
                        M.box('trim', add(p, (cx * .015, 0, -cz * .07)), (.03, hh, .16), skip=('-y',))
            # Cornice under the eaves: stepped brick courses or a painted board.
            for st, (pr, hgt) in enumerate(((.05, .16), (.1, .08)) if s.brick else ((.03, .14),)):
                yy = top - .3 + st * .12
                M.box('wall' if s.brick else 'trim', (x, yy, z), (ww + 2 * pr, hgt, dd + 2 * pr), skip=('-y',) if st else ())
        ye = s.roof(x, z, ww, dd, top, peak, e, hip, main)
        if main and spec['chimney']:
            cx, cz = x + ww * .24, z - .3
            M.box('chimney', (cx, (top + peak + 1.2) / 2, cz), (.52, peak + 1.2 - top, .52), cell=.4, skip=('-y',))
            M.box('chimney', (cx, peak + 1.08, cz), (.64, .1, .64))
            M.box('base', (cx, peak + 1.2, cz), (.7, .06, .7))
            M.box('dark', (cx, peak + 1.235, cz), (.3, .02, .3))
            F.box('chimney', (cx, (top + peak + 1.2) / 2, cz), (.55, peak + 1.2 - top, .55), skip=('-y',))
        if main and spec['aerial']:
            ax = x - ww * .22
            M.cyl('metal', (ax, peak - .2, z), (ax, peak + 1.9, z), .022, seg=5)
            for k in range(4):
                M.cyl('metal', (ax, peak + 1.1 + k * .22, z - (.6 - .1 * k)), (ax, peak + 1.1 + k * .22, z + (.6 - .1 * k)), .012, seg=4)
        if main and spec['gutters']:
            for sz in (-1, 1):
                gz = z + sz * (dd / 2 + e + .02)
                M.cyl('metal', (x - ww / 2 - e, ye - spec['eaveDepth'] - .05, gz), (x + ww / 2 + e, ye - spec['eaveDepth'] - .05, gz), .065, seg=6, caps='metal')
                for sx in (-1, 1):
                    px = x + sx * (ww / 2 + e - .15)
                    yb = ye - spec['eaveDepth'] - .1
                    M.cyl('metal', (px, yb, gz), (px, yb - .25, z + sz * (dd / 2 + .1)), .045, seg=6)
                    M.cyl('metal', (px, yb - .25, z + sz * (dd / 2 + .1)), (px, .35, z + sz * (dd / 2 + .1)), .045, seg=6, cell=1.2)
                    M.cyl('metal', (px, .35, z + sz * (dd / 2 + .1)), (px, .12, z + sz * (dd / 2 + .38)), .045, seg=6)

    def door(s, o, U, N, u0, u1, v1, k, veranda, y0):
        M = s.M
        P = lambda u, v, d: add(add(o, mul(U, u)), add((0, v, 0), mul(N, d)))
        yaw = math.atan2(N[0], N[2]); cu = (u0 + u1) / 2; w = u1 - u0
        if s.log: s.M.box('trim', P(cu, v1 / 2, -.1), (w + .16, v1 + .1, .05), yaw)  # door frame boards on log walls
        M.box('door', P(cu, v1 / 2, -.1), (w - .06, v1 - .04, .05), yaw)
        for vv in (v1 * .28, v1 * .7):
            M.box('door', P(cu, vv, -.07), (w - .32, v1 * .3, .02), yaw)
        M.box('metal', P(u1 - .17, v1 * .48, -.05), (.12, .03, .05), yaw)
        M.box('frame', P(cu, v1 - .02, -.04), (w + .02, .05, .1), yaw)
        if veranda: return
        # Concrete porch: landing at floor level, steps down to the ground, a pipe railing, a canopy.
        steps = max(1, round(y0 / .17)); rise = y0 / (steps + 0)
        M.box('concrete', P(cu, -y0 / 2, .55), (1.7, y0, 1.1), yaw, skip=('-y',))
        for i in range(1, steps):
            M.box('concrete', add(P(cu, -y0 + rise * (steps - i) / 2, 1.1 + .3 * i - .15), (0, 0, 0)), (1.3, rise * (steps - i), .3), yaw, skip=('-y',))
        d1 = 1.1 + .3 * (steps - 1)
        s.baseRects.append({'kind': 'porch', 'o': o, 'U': U, 'N': N, 'u': cu, 'd': d1 / 2, 'w': 1.7, 'dd': d1})
        rx = u1 + .25
        top = (0, .95, 0)
        a, b = P(rx, -y0, 1.05), P(rx, -y0 + y0, d1 + .05)
        M.cyl('metal', P(rx, -y0, .1), add(P(rx, -y0, .1), (0, .95 + y0, 0)), .025, seg=5)
        M.cyl('metal', P(rx, -y0, 1.05), add(P(rx, -y0, 1.05), (0, .95 + y0 * .6, 0)), .025, seg=5)
        M.cyl('metal', add(P(rx, -y0, .1), (0, .95 + y0, 0)), add(P(rx, -y0, 1.05), (0, .95 + y0 * .6, 0)), .025, seg=5)
        # Canopy on two brackets.
        cy = v1 + .35
        p0, p1 = P(cu, cy, 0), P(cu, cy - .25, 1.0)
        M.quad('roofsheet', add(p0, mul(U, -1.0)), add(p0, mul(U, 1.0)), add(p1, mul(U, 1.0)), add(p1, mul(U, -1.0)), n=(0, 1, 0), cell=None)
        M.quad('roofsheet', add(p0, mul(U, -1.0)), add(p0, mul(U, 1.0)), add(p1, mul(U, 1.0)), add(p1, mul(U, -1.0)), n=(0, -1, 0), cell=None)
        for sgn in (-.85, .85):
            M.box('trim', add(P(cu + sgn, cy - .25, .4), (0, 0, 0)), (.06, .06, .8), yaw)
            M.cyl('trim', P(cu + sgn, cy - .55, .02), P(cu + sgn, cy - .26, .75), .03, seg=4)

    def roof(s, x, z, ww, dd, top, peak, e, hip, main):
        M, F, spec = s.M, s.F, s.spec
        key = 'roof'
        th = .1
        l, r, a, b = x - ww / 2 - e, x + ww / 2 + e, z - dd / 2 - e, z + dd / 2 + e
        # Eave line drops below the wall top by the slope over the overhang.
        slope = (peak - top) / (dd / 2)
        ye = top - e * slope
        sh = min(dd * .35, ww * .25) + e if hip else 0
        L, R, B, A = (l, ye, a), (r, ye, a), (r, ye, b), (l, ye, b)
        Pp, Q = (l + sh, peak, z), (r - sh, peak, z)
        up = (0, th, 0)
        for mesh, cell in ((M, .7), (F, None)):
            mesh.quad(key, L, R, Q, Pp, n=(0, 1, -1), cell=cell, uvp=((1, 0, 0), norm(sub((0, peak, z), (0, ye, a)))))
            mesh.quad(key, B, A, Pp, Q, n=(0, 1, 1), cell=cell, uvp=((-1, 0, 0), norm(sub((0, peak, z), (0, ye, b)))))
            if hip:
                mesh.tri(key, A, L, Pp, n=(-1, 1, 0)); mesh.tri(key, R, B, Q, n=(1, 1, 0))
        # Thickness: the visible edge of the roof sheet/battens, then the soffit under the overhang.
        for p, q in ((L, R), (B, A)) + (((A, L), (R, B)) if hip else ()):
            M.quad('fascia', add(p, (0, -spec['eaveDepth'], 0)), add(q, (0, -spec['eaveDepth'], 0)), add(q, up), add(p, up),
                   n=norm(cross((0, 1, 0), sub(q, p))), cell=.8)
        M.quad('soffit', add(L, (0, -spec['eaveDepth'], 0)), add(R, (0, -spec['eaveDepth'], 0)), add(B, (0, -spec['eaveDepth'], 0)), add(A, (0, -spec['eaveDepth'], 0)), n=(0, -1, 0), cell=.8)
        if not hip:
            # Gable triangles: boarded (vertical planks) with a vent window, or wall material.
            gm = 'boards' if (spec['boards'] or s.log) else 'wall'
            for sx, (p0, p1) in ((-1, ((x - ww / 2, top, z + dd / 2), (x - ww / 2, top, z - dd / 2))), (1, ((x + ww / 2, top, z - dd / 2), (x + ww / 2, top, z + dd / 2)))):
                apex = (x + sx * ww / 2, peak, z)
                off = (sx * (.04 if gm == 'boards' else 0), 0, 0)
                M.tri(gm, add(p0, off), add(p1, off), add(apex, off), n=(sx, 0, 0))
                F.tri(gm, p0, p1, apex, n=(sx, 0, 0))
                if main:
                    vh = min(.62, (peak - top) * .4); vy = top + (peak - top) * .36
                    gx = x + sx * (ww / 2 + .06)
                    M.box('dark', (gx, vy, z), (.04, vh, .5))
                    M.box('frame', (gx + sx * .02, vy, z), (.04, vh + .1, .06))
                    for dz in (-.28, .28): M.box('trim', (gx + sx * .02, vy, z + dz), (.05, vh + .16, .07))
                    M.box('trim', (gx + sx * .02, vy + vh / 2 + .06, z), (.05, .07, .66))
                    M.box('trim', (gx + sx * .02, vy - vh / 2 - .06, z), (.05, .07, .66))
                # Barge boards along the sloped edges.
                ex = x + sx * (ww / 2 + e)
                for (zz0, zz1) in ((a, z), (z, b)):
                    y0_ = ye if zz0 == a else peak; y1_ = peak if zz0 == a else ye
                    p, q = (ex, y0_ + th, zz0), (ex, y1_ + th, zz1)
                    M.quad('fascia', add(p, (0, -spec['eaveDepth'] - th, 0)), add(q, (0, -spec['eaveDepth'] - th, 0)), q, p, n=(sx, 0, 0), cell=.8)
                    M.quad('fascia', add(p, (-sx * .03, 0, 0)), p, q, add(q, (-sx * .03, 0, 0)), n=(0, 1, 0), cell=None)
                    M.quad('soffit', add(p, (0, -spec['eaveDepth'] - th, 0)), add(q, (0, -spec['eaveDepth'] - th, 0)),
                           add(q, (-sx * (e - .02), -spec['eaveDepth'] - th, 0)), add(p, (-sx * (e - .02), -spec['eaveDepth'] - th, 0)), n=(0, -1, 0), cell=.8)
        # Ridge cap.
        rc = 'ridge'
        p0, p1 = (Pp[0] - (0 if hip else 0), peak + .01, z), (Q[0], peak + .01, z)
        for sz in (-1, 1):
            M.quad(rc, add(p0, (0, .04, 0)), add(p1, (0, .04, 0)), add(p1, (0, -.06, sz * .17)), add(p0, (0, -.06, sz * .17)), n=(0, 1, sz * .6), cell=1.0)
        if hip:
            for c0, c1 in ((A, Pp), (L, Pp), (R, Q), (B, Q)):
                d = norm(sub(c1, c0)); side = norm(cross(d, (0, 1, 0)))
                for sg in (-1, 1):
                    M.quad(rc, add(c0, (0, .05, 0)), add(c1, (0, .05, 0)), add(c1, add(mul(side, sg * .14), (0, -.03, 0))), add(c0, add(mul(side, sg * .14), (0, -.03, 0))), n=(0, 1, 0), cell=1.0)
        return ye

    def veranda(s, x, z, ww, dd, hh, top):
        """Glazed veranda on the yard side: low wall, framed glazing, lean-to roof, door, steps."""
        M, F, spec = s.M, s.F, s.spec
        y0 = spec['plinth']
        vw, vd = min(ww * .48, 4.2), 2.1
        vh, vx, vz = hh * .86, x + ww * .18, z + dd / 2 + 1.05
        M.box('base', (vx, y0 / 2, vz), (vw + .1, y0, vd + .1), skip=('-y', '-z'))
        s.baseRects.append({'x': vx, 'z': vz, 'w': vw + .1, 'd': vd + .1})
        wl = 'wall' if not s.log else 'boards'
        M.box(wl, (vx, y0 + .45, vz), (vw, .9, vd), skip=('-y', '-z'))
        M.box('sill', (vx, y0 + .92, vz), (vw + .08, .04, vd + .08), skip=('-y', '-z'))
        gy0, gy1 = y0 + .94, y0 + vh - .12
        for face in ((0, 0, 1), (1, 0, 0), (-1, 0, 0)):
            if face[2]:
                o, U, L = (vx - vw / 2, 0, vz + vd / 2), (1, 0, 0), vw
            else:
                o, U, L = ((vx + face[0] * vw / 2), 0, z + dd / 2), (0, 0, 1), vd
            P = lambda u, v, d=0.: add(add(o, mul(U, u)), add((0, v, 0), mul(face, d)))
            M.quad('glass', P(0, gy0, -.03), P(L, gy0, -.03), P(L, gy1, -.03), P(0, gy1, -.03), n=face, cell=None)
            F.quad('glass', P(0, gy0), P(L, gy0), P(L, gy1), P(0, gy1), n=face, cell=None)
            n = max(2, round(L / .7))
            yaw = math.atan2(face[0], face[2])
            for i in range(n + 1):
                if face[2] and abs(o[0] + L * i / n - (vx - vw * .25)) < .55: continue
                M.box('frame', P(L * i / n, (gy0 + gy1) / 2, .0), (.07, gy1 - gy0, .08), yaw)
            for v in (gy0, gy1, gy0 + (gy1 - gy0) * .7):
                M.box('frame', P(L / 2, v, .0), (L, .06, .08), yaw)
        M.box('frame', (vx, y0 + vh - .05, vz), (vw + .04, .1, vd + .04))
        # Door at the front, steps and a lean-to roof.
        dx = vx - vw * .25
        M.box('door', (dx, y0 + .98, vz + vd / 2 + .02), (.86, 1.9, .05))
        M.box('frame', (dx, y0 + 1.95, vz + vd / 2 + .02), (.98, .06, .09))
        steps = max(1, round(y0 / .17)); rise = y0 / steps
        for i in range(steps):
            M.box('concrete', (dx, (y0 - rise * i) / 2, vz + vd / 2 + .2 + .3 * i), (1.2, y0 - rise * i, .4 + .0), skip=('-y',))
        s.baseRects.append({'x': dx, 'z': vz + vd / 2 + .2 + .15 * steps, 'w': 1.2, 'd': .3 * steps + .4})
        rt = min(top - .1, y0 + vh + .7)
        p0, p1 = (vx - vw / 2 - .25, y0 + vh + .02, vz + vd / 2 + .35), (vx + vw / 2 + .25, y0 + vh + .02, vz + vd / 2 + .35)
        q0, q1 = (p0[0], rt, z + dd / 2), (p1[0], rt, z + dd / 2)
        for mesh in (M, F):
            mesh.quad('roof', p0, p1, q1, q0, n=(0, 1, .4), cell=.7 if mesh is M else None)
        M.quad('soffit', add(p0, (0, -.08, 0)), add(p1, (0, -.08, 0)), add(q1, (0, -.08, 0)), add(q0, (0, -.08, 0)), n=(0, -1, 0), cell=.8)
        M.quad('fascia', add(p0, (0, -.12, 0)), add(p1, (0, -.12, 0)), p1, p0, n=(0, 0, 1), cell=.8)
        for (pa, qa, sx) in ((p0, q0, -1), (p1, q1, 1)):
            M.quad('wall' if not s.log else 'boards', (pa[0] - sx * .25, y0 + vh, pa[2] - .35), (pa[0] - sx * .25, y0 + vh, qa[2]), (qa[0] - sx * .25, qa[1] - .05, qa[2]), (pa[0] - sx * .25, pa[1] - .05, pa[2] - .35), n=(sx, 0, 0), cell=None)

    def build(s):
        spec = s.spec
        c = spec['compound']
        w, d, h = (24, 19, 6) if c else (11, 8, 5.3)
        mh, rh = h * spec['wallH'], h * spec['roofH']
        if spec['wing']:
            mw, md = w * (.62 if c else .72), d * (.50 if c else .77)
            mx, mz = -(w - mw) / 2 + .2, -(d - md) / 2 + .25
            s.body(mx, mz, mw, md, mh, rh, spec['hip'], spec['windows'], True)
            if spec['veranda'] and not c: s.veranda(mx, mz, mw, md, mh, spec['plinth'] + mh)
            gw, gd = w - mw - .15, d * spec['wingRatio']
            s.body(w / 2 - gw / 2 - .2, d / 2 - gd / 2 - .25, gw, gd, mh * .68, rh * .58, False, 1, False)
        else:
            s.body(0, 0, w - .6, d - .5, mh, rh, spec['hip'], spec['windows'], True)
            if spec['veranda']: s.veranda(0, 0, w - .6, d - .5, mh, spec['plinth'] + mh)
        return s


def to_blender(mesh, name):
    me = bpy.data.meshes.new(name)
    verts = [(p[0], -p[2], p[1]) for p in mesh.verts]
    me.from_pydata(verts, [], [f[0] for f in mesh.faces])
    uv = me.uv_layers.new(name='UVMap')
    li = 0
    for poly, f in zip(me.polygons, mesh.faces):
        poly.material_index = f[2]
        poly.use_smooth = f[3]
        for k in range(poly.loop_total):
            # Metres packed into [0,1] (uv/64+.5) so the exporter's quantiser can store them in 16 bits.
            uv.data[poly.loop_start + k].uv = (f[1][k][0] / UV_SPAN + .5, f[1][k][1] / UV_SPAN + .5)
    for key in mesh.mats:
        if key not in MATS: MATS[key] = make_material(key)
        me.materials.append(MATS[key])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def make_material(key):
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    return m


ROLES = ['log', 'wall', 'roof', 'base', 'sill', 'trim', 'frame', 'glass', 'dark', 'door', 'shutter', 'fascia', 'soffit', 'boards', 'ridge',
         'chimney', 'metal', 'roofsheet', 'logend']


def bake(ob, ground):
    for o in bpy.data.objects:  # only this mesh and the ground occlude
        if o.type == 'MESH': o.hide_render = o not in (ob, ground)
    ca = ob.data.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
    ob.data.color_attributes.active_color = ca
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')


# Vertex AO is coarse: small or recessed parts only have vertices in occluded corners.
AO_STRENGTH = {'log': .5, 'glass': .35, 'frame': .45, 'dark': .2, 'door': .55, 'metal': .5, 'sill': .5, 'trim': .6, 'shutter': .6, 'logend': .5}


def weather(ob, spec):
    """AO → vertex colour with weathering: damp splash band at the base, streaks under sills, darker roof eaves."""
    me = ob.data
    ca = me.color_attributes['Col']
    y0 = spec['plinth']
    strength = [AO_STRENGTH.get(m.name.split('.')[0], 1.) for m in me.materials]
    vs = [1.] * len(me.vertices)
    for poly in me.polygons:
        for k in poly.vertices: vs[k] = strength[poly.material_index]
    for i, v in enumerate(me.vertices):
        x, y, z = v.co.x, v.co.z, -v.co.y
        ao = ca.data[i].color[0]
        ao = 1 - vs[i] * (1 - (.3 + .7 * ao ** .8))
        damp = .86 + .14 * min(1, max(0, (y - y0 * .2) / .7))
        n = .93 + .07 * rnd(round(x * 1.3), round(y * 1.1), round(z * 1.3))
        c = max(.2, min(1, ao * damp * n))
        ca.data[i].color = (c, c, c, 1)


def bevel_edges(ob, width=.015, min_len=.35, min_angle=60.):
    """Weld the generated surfaces and put a small flat chamfer on real corners (wall corners, plinths,
    reveals, steps, roof edges), so edges catch the light. Curved surfaces (log and pipe segments, domes)
    and tiny parts (frame bars) are left alone."""
    import bmesh
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_length() > min_len and math.degrees(e.calc_face_angle(0)) > min_angle]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type='OFFSET', segments=1, profile=.5, affect='EDGES', clamp_overlap=True)
    bm.to_mesh(me); bm.free(); me.update()


def emit(name, M, F, rects, front, spec, ground):
    """Blender objects for one asset: bake, weather, centre on its bounds, record footprints and anchors."""
    import mathutils
    near, far = to_blender(M, name + '-near'), to_blender(F, name + '-far')
    bevel_edges(near)
    for ob in (near, far):
        bake(ob, ground)
        weather(ob, spec)
        ob.hide_render = True  # baked: no longer an occluder for the next asset
    xs = [p[0] for p in M.verts]; zs = [p[2] for p in M.verts]
    mx, mz = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2
    for ob in (near, far):
        ob.data.transform(mathutils.Matrix.Translation((-mx, mz, 0)))
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    near.parent = root; far.parent = root
    info = {'baseRects': [{'x': r['x'] - mx, 'z': r['z'] - mz, 'w': r['w'], 'd': r['d']} for r in rects], 'triangles': sum(len(q[0]) - 2 for q in M.faces)}
    if front: info['front'] = {'x0': front['x0'] - mx, 'x1': front['x1'] - mx, 'z': front['z'] - mz, 'eave': front['eave']}
    root['kit'] = json.dumps(info)
    print(name, 'near tris', info['triangles'], 'far', sum(len(q[0]) - 2 for q in F.faces), flush=True)


def main():
    data = json.load(open(SPECS))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 64
    world = bpy.data.worlds.new('W'); sc.world = world
    world.light_settings.distance = 1.6
    global MATS
    MATS = {k: make_material(k) for k in ROLES}
    bpy.ops.mesh.primitive_plane_add(size=240, location=(0, 0, -.002))
    ground = bpy.context.object
    extras = {}
    import os
    only = os.environ.get('KIT_ONLY')
    for spec in data['variants']:
        if only and '%d-%d-%d' % (spec['family'], spec['index'], int(spec['compound'])) not in only.split(','): continue
        fam = data['families'][spec['family']]
        h = House(spec, fam).build()
        name = 'kit-%d-%d-%d' % (spec['family'], spec['index'], int(spec['compound']))
        rects = []
        for r in h.baseRects:
            if r.get('kind') == 'porch':
                o, U, N = r['o'], r['U'], r['N']
                c = add(add(o, mul(U, r['u'])), mul(N, r['d']))
                horiz = abs(U[0]) > .5
                rects.append({'x': c[0], 'z': c[2], 'w': r['w'] if horiz else r['dd'], 'd': r['dd'] if horiz else r['w']})
            else:
                rects.append(r)
        emit(name, h.M, h.F, rects, h.front, spec, ground)
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'settlement-kit.py')).read(), globals())
    for a in data.get('settlement', []):
        if a['id'] not in SETTLEMENT_BUILDERS or (only and a['id'] not in only.split(',')): continue
        B = SETTLEMENT_BUILDERS[a['id']](a)
        B.finish()
        emit('sk-' + a['id'], B.M, B.F, B.rects, B.front, {'plinth': .5}, ground)
    bpy.data.objects.remove(ground)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_extras=True, export_yup=True, export_apply=False,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_materials='EXPORT', export_image_format='NONE',
                              export_normals=True, export_texcoords=True, export_cameras=False, export_lights=False)


if __name__ == "__main__":
    main()
