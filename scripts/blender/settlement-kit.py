"""Settlement buildings for the Blender kit: outbuildings, a brick house, the shop, council, clinic,
school, house of culture and post-war panel blocks. Executed inside village-kit.py (shares Mesh,
House, the vector helpers and the bake/export path). Generic designs; no real building is reproduced.

Same conventions as the houses: game coordinates (Y up), the street/front on -Z, ground at y=0,
footprint and height from public/settlement-catalog.mjs.
"""


def extend(M, other, xf=lambda p: p, rename=None):
    base = len(M.verts)
    M.verts.extend(xf(p) for p in other.verts)
    for idx, uvs, mi, sm in other.faces:
        key = other.mats[mi]
        key = (rename or {}).get(key, key)
        M.faces.append(([i + base for i in idx], uvs, M.mat(key), sm))


DOOR_STYLES = ('door', 'double', 'glassdoor', 'gate')


class Block:
    """A building made of rectangular volumes with real openings, roofs, porches and details."""

    def __init__(s):
        s.M, s.F, s.rects, s.front, s.doors = Mesh(), Mesh(), [], None, []

    @staticmethod
    def sides(x, z, w, d, y0):
        return [((x - w / 2, y0, z - d / 2), (1, 0, 0), (0, 0, -1), w), ((x + w / 2, y0, z - d / 2), (0, 0, 1), (1, 0, 0), d),
                ((x + w / 2, y0, z + d / 2), (-1, 0, 0), (0, 0, 1), w), ((x - w / 2, y0, z + d / 2), (0, 0, -1), (-1, 0, 0), d)]

    def wall_face(s, key, o, U, N, L, H, holes, depth, cell, jamb):
        M = s.M
        us = sorted({0, L, *[h[0] for h in holes], *[h[1] for h in holes]})
        vs = sorted({0, H, *[h[2] for h in holes], *[h[3] for h in holes]})
        P = lambda u, v: add(add(o, mul(U, u)), (0, v, 0))
        for i in range(len(us) - 1):
            for j in range(len(vs) - 1):
                cu, cv = (us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2
                if any(h[0] < cu < h[1] and h[2] < cv < h[3] for h in holes): continue
                M.quad(key, P(us[i], vs[j]), P(us[i + 1], vs[j]), P(us[i + 1], vs[j + 1]), P(us[i], vs[j + 1]), n=N, cell=cell)
        inn = mul(N, -depth)
        for (u0, u1, v0, v1) in holes:
            a, b, c, d = P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)
            M.quad(jamb, a, add(a, inn), add(d, inn), d, n=U, cell=None)
            M.quad(jamb, b, c, add(c, inn), add(b, inn), n=mul(U, -1), cell=None)
            M.quad(jamb, d, add(d, inn), add(c, inn), c, n=(0, -1, 0), cell=None)
            if v0 > 0: M.quad(jamb, a, b, add(b, inn), add(a, inn), n=(0, 1, 0), cell=None)

    def opening(s, o, U, N, u0, u1, v0, v1, style, depth):
        M = s.M
        P = lambda u, v, d: add(add(o, mul(U, u)), add((0, v, 0), mul(N, d)))
        yaw = math.atan2(N[0], N[2])
        w, h, cu, cv = u1 - u0, v1 - v0, (u0 + u1) / 2, (v0 + v1) / 2
        fd = -depth + .07
        glass = lambda d=fd - .02: M.quad('glass', P(u0, v0, d), P(u1, v0, d), P(u1, v1, d), P(u0, v1, d), n=N, cell=None)
        ring = lambda key, t=.06, dd=fd: [M.box(key, P(*q, dd), sz, yaw) for q, sz in (((cu, v1 - t / 2), (w, t, .07)), ((cu, v0 + t / 2), (w, t, .07)),
                                                                                      ((u0 + t / 2, cv), (t, h, .07)), ((u1 - t / 2, cv), (t, h, .07)))]
        if style in ('win', 'tall', 'stair', 'house'):
            ring('frame')
            if style == 'win':
                M.box('frame', P(cu, cv, fd), (.06, h, .07), yaw)
                M.box('frame', P(cu - w / 4, v0 + h * .72, fd), (w / 2, .05, .07), yaw)
            elif style == 'tall':
                for k in (-1, 1): M.box('frame', P(cu + k * w / 6, cv, fd), (.06, h, .07), yaw)
                M.box('frame', P(cu, v0 + h * .74, fd), (w, .06, .07), yaw)
            elif style == 'house':
                M.box('frame', P(cu, cv, fd), (.06, h, .07), yaw)
                M.box('frame', P(cu, v0 + h * .66, fd), (w, .05, .07), yaw)
            glass()
            M.box('sill', P(cu, v0 - .02, .02), (w + .1, .04, depth + .1), yaw)
        elif style == 'shop':
            ring('metal', .07)
            n = max(1, round(w / 1.6))
            for k in range(1, n): M.box('metal', P(u0 + w * k / n, cv, fd), (.05, h, .07), yaw)
            glass()
            M.box('sill', P(cu, v0 - .02, .02), (w + .1, .04, depth + .1), yaw)
        elif style in ('door', 'gate', 'glassdoor', 'double'):
            ring('frame' if style != 'glassdoor' else 'metal', .07, -.05)
            if style == 'door':
                M.box('door', P(cu, cv, -.1), (w - .1, h - .06, .05), yaw)
                for vv in (v0 + h * .28, v0 + h * .7): M.box('door', P(cu, vv, -.07), (w - .34, h * .3, .02), yaw)
                M.box('metal', P(u1 - .17, v0 + h * .48, -.05), (.12, .03, .05), yaw)
            elif style == 'gate':
                for k in (-1, 1):
                    c = cu + k * w / 4
                    M.box('door', P(c, cv, -.06), (w / 2 - .03, h - .04, .05), yaw)
                    for vv in (v0 + .25, v1 - .25): M.box('door', P(c, vv, -.025), (w / 2 - .1, .1, .025), yaw)
                    M.cyl('door', P(c - (w / 4 - .12), v0 + .3, -.02), P(c + (w / 4 - .12), v1 - .3, -.02), .045, seg=4)  # Z brace
            else:
                leaves = 2 if style == 'double' or w > 1.4 else 1
                for k in range(leaves):
                    lu0 = u0 + w * k / leaves; lu1 = u0 + w * (k + 1) / leaves; lc = (lu0 + lu1) / 2
                    for q, sz in (((lc, v1 - .05), (lu1 - lu0, .1, .06)), ((lc, v0 + .45), (lu1 - lu0, .9, .06)), ((lu0 + .05, cv), (.1, h, .06)), ((lu1 - .05, cv), (.1, h, .06))):
                        M.box('metal' if style == 'glassdoor' else 'door', P(*q, -.1), sz, yaw)
                    M.quad('glass', P(lu0 + .1, v0 + .9, -.11), P(lu1 - .1, v0 + .9, -.11), P(lu1 - .1, v1 - .1, -.11), P(lu0 + .1, v1 - .1, -.11), n=N, cell=None)
        F = s.F
        F.quad('glass', P(u0, v0, .02), P(u1, v0, .02), P(u1, v1, .02), P(u0, v1, .02), n=N, cell=None)

    def body(s, x, z, w, d, y0, h, wall, holes, depth=.22, cell=1.1, front=False, base='base', jamb=None, plinth=True):
        """Plinth (0..y0) and walls (y0..y0+h) with openings; holes(k, L) → [(u0,u1,v0,v1,style)] in wall-local metres."""
        M, F = s.M, s.F
        if plinth and y0 > .02:
            M.box(base, (x, y0 / 2, z), (w + .12, y0, d + .12), cell=1.5, skip=('-y',))
            M.box('sill', (x, y0 + .015, z), (w + .18, .03, d + .18), skip=('-y',))
            F.box(base, (x, y0 / 2, z), (w + .12, y0, d + .12), skip=('-y',))
        if plinth: s.rects.append({'x': x, 'z': z, 'w': w + .12, 'd': d + .12})
        F.box(wall, (x, y0 + h / 2, z), (w, h, d), skip=('-y', '+y'))
        if front: s.front = {'x0': x - w / 2, 'x1': x + w / 2, 'z': z - d / 2, 'eave': y0 + h}
        for k, (o, U, N, L) in enumerate(s.sides(x, z, w, d, y0)):
            hs = holes(k, L) if holes else []
            # A door wins over any window it overlaps; doors at floor level above the ground get steps (finish()).
            doors = [q for q in hs if q[4] in DOOR_STYLES]
            hs = [q for q in hs if q[4] in DOOR_STYLES or not any(q[0] < dq[1] + .15 and q[1] > dq[0] - .15 and q[2] < dq[3] and q[3] > dq[2] for dq in doors)]
            for dq in doors:
                if dq[2] < .05 and y0 > .12 and dq[4] != 'gate': s.doors.append((o, U, N, (dq[0] + dq[1]) / 2, dq[1] - dq[0], y0))
            s.wall_face(wall, o, U, N, L, h, [q[:4] for q in hs], depth, cell, jamb or wall)
            for q in hs: s.opening(o, U, N, *q, depth=depth)

    def finish(s):
        """Steps and a landing under every raised door that no porch serves (back and side doors)."""
        M = s.M
        for (o, U, N, cu, w, y0) in s.doors:
            c = add(add(o, mul(U, cu)), mul(N, .5))
            if any(abs(c[0] - r['x']) < r['w'] / 2 + .05 and abs(c[2] - r['z']) < r['d'] / 2 + .05 for r in s.rects[1:]): continue
            P = lambda u, dn, y=0: add(add(o, mul(U, u)), add(mul(N, dn), (0, y - o[1], 0)))
            yaw = math.atan2(N[0], N[2])
            n = max(1, round(y0 / .16)); rise = y0 / n; lw = w + .7
            M.box('concrete', P(cu, .55, y0 / 2), (lw, y0, 1.1), yaw, skip=('-y',))
            for i in range(1, n):
                M.box('concrete', P(cu, 1.1 + .3 * i - .15, (y0 - rise * i) / 2), (w + .3, y0 - rise * i, .3), yaw, skip=('-y',))
            total = 1.1 + .3 * (n - 1)
            if y0 > .45:
                for sg in (-1, 1):
                    a, b = P(cu + sg * (lw / 2 - .06), .1, y0 + .9), P(cu + sg * (lw / 2 - .06), total - .1, rise + .9)
                    M.cyl('metal', a, b, .022, seg=5)
                    for q, hh in ((a, y0), (b, rise)): M.cyl('metal', q, (q[0], q[1] - .9 - hh + .02, q[2]), .022, seg=5)
            M.box('concrete', P(cu, .45, y0 + 2.45), (w + .6, .12, .9), yaw)
        s.doors = []  # (not added to rects: footprints, entrances and approach stairs stay as authored)

    def band(s, key, x, z, w, d, y, h, proj):
        s.M.box(key, (x, y, z), (w + 2 * proj, h, d + 2 * proj), skip=('-y',) if h > .3 else ())

    def roof(s, x, z, w, d, top, rise, over, hip=False, axis='x', eave=.18, gable='wall', key='roof'):
        tm, tf = Mesh(), Mesh()
        R = House.__new__(House)
        R.M, R.F, R.spec, R.log, R.brick = tm, tf, {'eaveDepth': eave, 'boards': gable == 'boards'}, False, False
        if axis == 'x':
            ye = R.roof(x, z, w, d, top, top + rise, over, hip, False); xf = lambda p: p
        else:
            ye = R.roof(0, 0, d, w, top, top + rise, over, hip, False); xf = lambda p: (x + p[2], p[1], z - p[0])
        ren = {'wall': gable, 'roof': key, 'ridge': key if key != 'roof' else 'ridge'}
        extend(s.M, tm, xf, ren); extend(s.F, tf, xf, ren)
        return ye

    def flat(s, x, z, w, d, top, parapet=.6, wall='wall'):
        M, F = s.M, s.F
        t = .25
        M.quad('bitumen', (x - w / 2 + t, top + .05, z - d / 2 + t), (x + w / 2 - t, top + .05, z - d / 2 + t), (x + w / 2 - t, top + .05, z + d / 2 - t), (x - w / 2 + t, top + .05, z + d / 2 - t), n=(0, 1, 0), cell=2.5)
        for sx in (-1, 1):
            M.box(wall, (x, top + parapet / 2, z + sx * (d / 2 - t / 2)), (w, parapet, t), cell=1.5, skip=('-y',))
            M.box(wall, (x + sx * (w / 2 - t / 2), top + parapet / 2, z), (t, parapet, d - 2 * t), cell=1.5, skip=('-y',))
            M.box('metal', (x, top + parapet + .02, z + sx * (d / 2 - t / 2)), (w + .06, .04, t + .08))
            M.box('metal', (x + sx * (w / 2 - t / 2), top + parapet + .02, z), (t + .08, .04, d - 2 * t))
        F.box('bitumen', (x, top + parapet / 2, z), (w, parapet, d), skip=('-y',))

    def porch(s, cx, zf, w, dep, h, steps_w=None, canopy=None, posts=0, columns=0, rail=True):
        """Landing in front of the wall face at z=zf (front, -z), top at h; steps down; optional canopy."""
        M = s.M
        if h > .05:
            M.box('concrete', (cx, h / 2, zf - dep / 2), (w, h, dep), cell=1.2, skip=('-y',))
            n = max(1, round(h / .16)); rise = h / n; sw = steps_w or w * .8
            for i in range(1, n):
                M.box('concrete', (cx, (h - rise * i) / 2, zf - dep - .3 * i + .15), (sw, h - rise * i, .3), skip=('-y',))
            total = dep + .3 * (n - 1)
            if rail and h > .45:
                for sg in (-1, 1):
                    px = cx + sg * (sw / 2 - .08)
                    a, b = (px, h + .9, zf - dep + .05), (px, .9 + rise, zf - total + .1)
                    M.cyl('metal', a, b, .025, seg=5)
                    for p in (a, b): M.cyl('metal', p, (p[0], p[1] - .9 - (h if p is a else rise), p[2]), .025, seg=5)
        else:
            M.box('concrete', (cx, .06, zf - dep / 2), (w, .12, dep), skip=('-y',)); total = dep
        s.rects.append({'x': cx, 'z': zf - total / 2, 'w': w, 'd': total})
        if canopy:
            cy, cd = canopy
            M.box('concrete', (cx, cy + .1, zf - cd / 2), (w + .3, .2, cd), cell=1.0)
            M.box('metal', (cx, cy + .22, zf - cd / 2), (w + .34, .04, cd + .04))
            xs = [cx - w / 2 + .2, cx + w / 2 - .2] if posts == 2 else ([cx - w / 2 + .2 + (w - .4) * k / (posts - 1) for k in range(posts)] if posts > 2 else [])
            for px in xs: M.box('metal', (px, (h + cy) / 2, zf - cd + .15), (.12, cy - h, .12))
            for k in range(columns):
                px = cx - w / 2 + .5 + (w - 1) * k / max(1, columns - 1)
                M.cyl('trim', (px, h, zf - cd + .45), (px, cy, zf - cd + .45), .2, seg=10, cell=1.2)
                M.box('trim', (px, h + .1, zf - cd + .45), (.5, .2, .5)); M.box('trim', (px, cy - .1, zf - cd + .45), (.5, .2, .5))

    def chimney(s, x, z, y0, y1, w=.5):
        s.M.box('chimney', (x, (y0 + y1) / 2, z), (w, y1 - y0, w), cell=.5, skip=('-y',))
        s.M.box('chimney', (x, y1 - .1, z), (w + .12, .1, w + .12))
        s.M.box('concrete', (x, y1 + .03, z), (w + .16, .06, w + .16))
        s.F.box('chimney', (x, (y0 + y1) / 2, z), (w, y1 - y0, w), skip=('-y',))


def grid(L, bay, w, v0, v1, style, skip=lambda i, c: False, margin=0.):
    """Openings centred in equal bays along a wall."""
    n = max(1, int((L - 2 * margin) / bay))
    step = (L - 2 * margin) / n
    out = []
    for i in range(n):
        c = margin + step * (i + .5)
        if not skip(i, c): out.append((c - w / 2, c + w / 2, v0, v1, style))
    return out


def floors(L, bay, w, fh, nf, sill, wh, style, skip=lambda i, c, f: False, margin=0.):
    out = []
    for f in range(nf):
        out += grid(L, bay, w, f * fh + sill, f * fh + sill + wh, style, lambda i, c: skip(i, c, f), margin)
    return out


def b_shed(a):
    B = Block(); W, D = a['width'], a['depth']
    def holes(k, L):
        if k == 0: return [(L * .25 - 1.2, L * .25 + 1.2, 0, 2.05, 'gate'), (L * .78 - .3, L * .78 + .3, 1.1, 1.6, 'stair')]
        return []
    B.body(0, 0, W, D, .2, 2.4, 'boards', holes, depth=.08, cell=.8, front=True)
    for k, (o, U, N, L) in enumerate(Block.sides(0, 0, W, D, .2)):  # battens and corner posts
        yaw = math.atan2(N[0], N[2])
        for i in range(1, int(L / .6)):
            u = i * .6
            if k == 0 and (L * .25 - 1.3 < u < L * .25 + 1.3 or L * .78 - .4 < u < L * .78 + .4): continue
            B.M.box('boards', add(add(o, mul(U, u)), add((0, 1.2, 0), mul(N, .015))), (.06, 2.4, .03), yaw)
        B.M.box('trim', add(o, (0, 1.2, 0)), (.12, 2.4, .12))  # corner post
    B.roof(0, 0, W, D, 2.6, 1.1, .35, key='roof', gable='boards', eave=.12)
    return B


def b_kitchen(a):
    B = Block(); W, D = a['width'], a['depth']
    def holes(k, L):
        if k == 0: return [(L * .3 - .4, L * .3 + .4, .8, 1.7, 'house'), (L * .74 - .42, L * .74 + .42, 0, 1.95, 'door')]
        if k == 1: return [(L / 2 - .35, L / 2 + .35, .9, 1.6, 'house')]
        return []
    B.body(0, 0, W, D, .3, 2.2, 'wall', holes, depth=.16, cell=.6, front=True)
    B.porch(W * .24, -D / 2, 1.2, .7, .3, rail=False)
    B.roof(0, 0, W, D, 2.5, 1.1, .3, key='roof', gable='boards', eave=.12)
    B.chimney(1.6, .6, 2.6, 4.0, .45)
    return B


def b_villa(a):
    B = Block(); W, D = 12, 11; y0, fh = .6, 3.0
    def holes(k, L):
        if k == 0:
            return floors(L, L / 4, 1.3, fh, 2, .85, 1.5, 'win', lambda i, c, f: f == 0 and abs(c - L / 2) < 1.5) + [(L / 2 - .6, L / 2 + .6, 0, 2.3, 'door')]
        if k == 2: return floors(L, L / 3, 1.3, fh, 2, .85, 1.5, 'win') + [(L * .8 - .45, L * .8 + .45, 0, 2.1, 'door')]
        return floors(L, L / 2, 1.2, fh, 2, .85, 1.5, 'win')
    B.body(0, .5, W, D, y0, 2 * fh, 'wall', holes, depth=.25, cell=.8, front=True)
    B.band('wall', 0, .5, W, D, y0 + fh - .05, .12, .05)
    B.band('wall', 0, .5, W, D, y0 + 2 * fh - .25, .25, .07)
    B.porch(0, .5 - D / 2, 4.4, 1.6, y0, canopy=(y0 + 2.9, 1.6), columns=2)
    for sx in (-1, 1): B.M.cyl('metal', (sx * 2.15, y0 + 3.1, .5 - D / 2 - 1.55), (sx * 2.15, y0 + 4.05, .5 - D / 2 - 1.55), .025, seg=5)
    B.M.box('metal', (0, y0 + 4.05, .5 - D / 2 - 1.55), (4.4, .05, .05)); B.M.box('metal', (-2.15, y0 + 4.05, .5 - D / 2 - .8), (.05, .05, 1.5)); B.M.box('metal', (2.15, y0 + 4.05, .5 - D / 2 - .8), (.05, .05, 1.5))
    for k in range(9): B.M.box('metal', (-2 + k * .5, y0 + 3.55, .5 - D / 2 - 1.55), (.02, .95, .02))
    B.roof(0, .5, W, D, y0 + 2 * fh, 2.7, .55, hip=True)
    B.chimney(3.6, 2.5, y0 + 2 * fh, y0 + 2 * fh + 3.2, .62)
    return B


def b_shop(a):
    B = Block(); W, D = 16, 10; y0, h = .5, 3.7
    def holes(k, L):
        if k == 0: return [(x + L / 2 - 1.6, x + L / 2 + 1.6, .5, 2.6, 'shop') for x in (-5.2, 5.2)] + [(L / 2 - 1.0, L / 2 + 1.0, 0, 2.5, 'glassdoor')]
        if k == 2: return [(L * .3 - .5, L * .3 + .5, 0, 2.1, 'door'), (L * .7 - .6, L * .7 + .6, 1.4, 2.2, 'win')]
        return [(L / 2 - .6, L / 2 + .6, 1.4, 2.2, 'win')]
    B.body(0, 0, W, D, y0, h, 'wall', holes, depth=.25, cell=.9, front=True)
    B.flat(0, 0, W, D, y0 + h, .55)
    B.porch(0, -D / 2, 7, 1.4, y0, canopy=(y0 + 2.75, 1.6), posts=2)
    B.M.box('sign', (0, y0 + 3.3, -D / 2 - .12), (12.5, .75, .14))
    B.M.box('metal', (6.3, y0 + 2.9, -D / 2 - .22), (.8, .5, .3))  # air conditioner
    return B


def b_council(a):
    B = Block(); W, D = 20, 12; y0, fh = .6, 3.0
    def holes(k, L):
        if k == 0: return floors(L, L / 6, 1.3, fh, 2, .9, 1.6, 'tall', lambda i, c, f: f == 0 and abs(c - L / 2) < 1.6) + [(L / 2 - .8, L / 2 + .8, 0, 2.5, 'double')]
        if k == 2: return floors(L, L / 6, 1.3, fh, 2, .9, 1.6, 'tall')
        return floors(L, L / 3, 1.3, fh, 2, .9, 1.6, 'tall')
    B.body(0, 0, W, D, y0, 2 * fh, 'wall', holes, depth=.3, cell=1.0, front=True)
    for x in (-W / 2 + .3, -3.2, 3.2, W / 2 - .3): B.M.box('wall', (x, y0 + fh, -D / 2 - .05), (.6, 2 * fh, .1), skip=('-y',))  # pilasters
    B.band('wall', 0, 0, W, D, y0 + 2 * fh - .3, .3, .1)
    B.porch(0, -D / 2, 4.4, 1.9, y0, canopy=(y0 + 3.1, 2.0), columns=2)
    B.roof(0, 0, W, D, y0 + 2 * fh, 2.4, .6, hip=True)
    B.M.cyl('metal', (6, 0, -D / 2 - 2.5), (6, 9, -D / 2 - 2.5), .05, seg=6, cell=3)
    B.rects.append({'x': 6, 'z': -D / 2 - 2.5, 'w': .3, 'd': .3})
    return B


def b_clinic(a):
    B = Block(); W, D = 36, 13; y0, fh = .6, 3.6
    def holes(k, L):
        if k == 0: return floors(L, 3.0, 1.6, fh, 2, .9, 1.8, 'tall', lambda i, c, f: f == 0 and abs(c - (L / 2 + 5)) < 1.8) + [(L / 2 + 5 - 1.1, L / 2 + 5 + 1.1, 0, 2.4, 'glassdoor')]
        if k == 2: return floors(L, 3.0, 1.6, fh, 2, .9, 1.8, 'tall') + [(L * .85 - .6, L * .85 + .6, 0, 2.2, 'door')]
        return floors(L, 4.0, 1.6, fh, 2, .9, 1.8, 'tall', margin=2.5)
    B.body(0, 0, W, D, y0, 2 * fh, 'wall', holes, depth=.3, cell=1.2, front=True)
    B.band('trim', 0, 0, W, D, y0 + fh - .05, .1, .04)
    B.flat(0, 0, W, D, y0 + 2 * fh, .7)
    B.porch(5, -D / 2, 5.4, 2.4, y0, canopy=(y0 + 2.9, 2.6), posts=2)
    B.M.box('metal', (-14, y0 + 2 * fh + 1.1, -2), (1.6, 1.4, 2))
    return B


def b_school(a):
    B = Block(); y0, fh = .6, 3.6
    def main(k, L):
        if k == 0: return floors(L, 3.4, 2.0, fh, 3, .9, 2.0, 'tall', lambda i, c, f: f == 0 and abs(c - L / 2) < 2.6) + [(L / 2 - 1.2, L / 2 + 1.2, 0, 2.8, 'glassdoor')]
        if k == 2: return floors(L, 3.4, 2.0, fh, 3, .9, 2.0, 'tall', lambda i, c, f: abs(c - L / 2) < 11)
        return floors(L, 3.5, 2.0, fh, 3, .9, 2.0, 'tall', margin=3)
    B.body(0, -8, 54, 14, y0, 3 * fh, 'wall', main, depth=.32, cell=1.4, front=True)
    B.band('trim', 0, -8, 54, 14, y0 + 3 * fh - .3, .3, .08)
    B.roof(0, -8, 54, 14, y0 + 3 * fh, 2.6, .6, hip=True)
    def gym(k, L):  # high band windows on the long sides
        if k in (1, 3): return grid(L, 3.2, 2.4, 3.8, 6.4, 'tall', margin=1)
        if k == 2: return [(L / 2 - 1.1, L / 2 + 1.1, 0, 2.6, 'double')]
        return []
    B.body(0, 7, 20, 16, y0, 7.2, 'wall', gym, depth=.3, cell=1.4)
    B.roof(0, 7, 20, 16, y0 + 7.2, 2.2, .4, axis='z')
    B.porch(0, -15, 9, 2.4, y0, canopy=(y0 + 3.45, 3.0), columns=4)
    B.M.cyl('metal', (-12, 0, -18.4), (-12, 10, -18.4), .05, seg=6, cell=3)
    B.rects.append({'x': -12, 'z': -18.4, 'w': .3, 'd': .3})
    return B


def b_club(a):
    B = Block(); y0 = .7
    def hall(k, L):
        if k == 0: return [(L / 2 + x - (.9 if x == 0 else .7), L / 2 + x + (.9 if x == 0 else .7), 0, 3.0, 'double') for x in (-3, 0, 3)] + grid(L, L / 3, 1.4, 3.6, 5.6, 'tall')
        if k == 2: return [(L / 2 - .9, L / 2 + .9, 0, 2.4, 'double')]
        return grid(L, 3.6, 1.5, 5.8, 8.2, 'tall', margin=4.5)
    B.body(0, 1, 20, 22, y0, 9, 'wall', hall, depth=.35, cell=1.4, front=True)
    B.band('trim', 0, 1, 20, 22, y0 + 9 - .35, .35, .1)
    B.roof(0, 1, 20, 22, y0 + 9, 3.4, .4, axis='z')
    for sx in (-1, 1):
        def wing(k, L, sx=sx):
            if (k == 1 and sx > 0) or (k == 3 and sx < 0) or k in (0, 2): return grid(L, 3.2, 1.5, 1.1, 4.6, 'tall', margin=.8)
            return []
        B.body(sx * 12.5, 3, 5, 14, 0, 5.6, 'wall', wing, depth=.3, cell=1.2)
        B.flat(sx * 12.5, 3, 5, 14, 5.6, .5)
    # Portico: stepped platform, six columns, entablature and pediment under its own gable roof.
    B.porch(0, -10, 15, 2.3, y0, steps_w=13, rail=False)
    for k in range(6):
        px = -6.25 + k * 2.5
        B.M.cyl('trim', (px, y0, -11.6), (px, y0 + 6.6, -11.6), .36, seg=12, cell=1.5)
        B.M.box('trim', (px, y0 + .12, -11.6), (.9, .24, .9)); B.M.box('trim', (px, y0 + 6.5, -11.6), (.85, .2, .85))
    B.M.box('trim', (0, y0 + 7.05, -11.1), (15, .9, 2.6), cell=1.2)
    B.roof(0, -11.1, 15, 2.6, y0 + 7.5, 2.4, .15, axis='z', gable='trim')
    return B


def b_panel(a, nf, pitched=False, tall=False):
    B = Block(); W, D = a['width'], a['depth']; y0, fh = .7, 2.8
    sections = max(1, round(W / (14 if tall else 15)))
    bays = round(W / 3.2); bay = W / bays
    mids = [-W / 2 + (k + .5) * W / sections for k in range(sections)]
    stair = lambda c: any(abs((c - W / 2) - m) < bay * .55 for m in mids)  # wall-local u → x for the front face (u runs +x)

    def holes(k, L):
        if k == 0:
            out = floors(L, bay, 1.5, fh, nf, .9, 1.5, 'win', lambda i, c, f: stair(c))
            for m in mids:
                c = m + W / 2
                out.append((c - .75, c + .75, 0, 2.2, 'glassdoor'))
                for f in range(1, nf): out.append((c - .55, c + .55, f * fh - .25, f * fh + .65, 'stair'))
            return out
        if k == 2:  # the back face runs from +x to -x: wall bay i is loggia bay bays-1-i
            loggia = lambda i: (bays - 1 - i) % 3 == 1
            return floors(L, bay, 1.5, fh, nf, .9, 1.5, 'win', lambda i, c, f: loggia(i) and f > 0) + \
                   [(c - .45, c + .45, f * fh + .05, f * fh + 2.25, 'door') for f in range(1, nf) for i in range(bays) for c in [bay * (i + .5)] if loggia(i)]
        return []
    B.body(0, 0, W, D, y0, nf * fh, 'wall', holes, depth=.25, cell=1.6, front=True)
    # Panel seams: floor lines all round, bay joints on the long faces.
    for f in range(1, nf): B.M.box('seam', (0, y0 + f * fh, 0), (W + .04, .05, D + .04))
    for i in range(1, bays):
        x = -W / 2 + i * bay
        for sz in (-1, 1): B.M.box('seam', (x, y0 + nf * fh / 2, sz * (D / 2 + .01)), (.05, nf * fh, .03))
    for sx in (-1, 1):
        for j in range(1, 4): B.M.box('seam', (sx * (W / 2 + .01), y0 + nf * fh / 2, -D / 2 + j * D / 4), (.03, nf * fh, .05))
    top = y0 + nf * fh
    if pitched:
        B.roof(0, 0, W, D, top, 1.7, .35, key='roof')
    else:
        B.flat(0, 0, W, D, top, .6)
        for k, m in enumerate(mids): B.M.box('wall', (m + (1.2 if k % 2 else -1.2), top + .9, 0), (2.2, 1.8, 2.6), cell=1.0, skip=('-y',))
    # Entrances: porch with canopy at each stair section.
    for m in mids:
        B.porch(m, -D / 2, 2.4, 1.8, y0, canopy=(y0 + 2.35, 1.6), rail=True)
    # Loggias on the back (and the front on tall blocks): slab, coloured parapet panel, side walls, some glazed.
    cols = ['balcA', 'balcB', 'balcC', 'balcA']
    for i in range(bays):
        if i % 3 != 1: continue
        x = -W / 2 + bay * (i + .5)
        for f in range(1, nf):
            y = y0 + f * fh; z = D / 2
            c = cols[int(rnd(i, f, 3) * 4)]
            B.M.box('concrete', (x, y - .07, z + .62), (2.7, .14, 1.24))
            B.M.box(c, (x, y + .5, z + 1.2), (2.7, 1.0, .08))
            for sg in (-1, 1): B.M.box(c, (x + sg * 1.32, y + .5, z + .62), (.08, 1.0, 1.2))
            if rnd(i, f, 9) < .42:
                B.M.box('frame', (x, y + 1.05, z + 1.2), (2.7, .06, .08)); B.M.box('frame', (x, y + 2.55, z + 1.2), (2.7, .06, .08))
                for k in range(4): B.M.box('frame', (x - 1.3 + k * .866, y + 1.8, z + 1.2), (.05, 1.5, .08))
                B.M.quad('glass', (x - 1.32, y + 1.05, z + 1.22), (x + 1.32, y + 1.05, z + 1.22), (x + 1.32, y + 2.55, z + 1.22), (x - 1.32, y + 2.55, z + 1.22), n=(0, 0, 1), cell=None)
            B.F.box('concrete', (x, y + .45, z + .62), (2.7, 1.0, 1.24))
    # Roof clutter on the high blocks: TV masts with crossbars and guy wires, vent stacks, a ladder hatch.
    if not pitched and nf >= 9:
        for k, m in enumerate(mids):
            for j in range(2 + (k % 2)):
                ax, az = m + (j - 1) * 3.1 + rnd(k, j, 21) * .8, -D / 2 + 2.5 + rnd(k, j, 22) * (D - 5)
                hgt = 3.2 + 2.2 * rnd(k, j, 23)
                B.M.cyl('metal', (ax, top, az), (ax, top + hgt, az), .03, seg=6)
                for q in range(3):
                    yq, ln = top + hgt - .35 - q * .45, .9 - q * .18
                    B.M.cyl('metal', (ax, yq, az - ln), (ax, yq, az + ln), .012, seg=4)
                for gx, gz in ((1.6, 1.4), (-1.6, 1.4), (0, -1.9)):
                    B.M.cyl('metal', (ax, top + hgt * .7, az), (ax + gx, top + .05, az + gz), .004, seg=3)
            for j in range(3):
                vx, vz = m - 4 + j * 4 + rnd(k, j, 24), D / 2 - 2.2
                B.M.box('concrete', (vx, top + .45, vz), (.8, .9, .8), skip=('-y',))
                B.M.box('metal', (vx, top + .95, vz), (1.0, .06, 1.0))
            B.M.box('metal', (m + 2.6, top + .25, -D / 2 + 3), (.9, .5, .9))
    return B


SETTLEMENT_BUILDERS = {
    'sa-shed': b_shed, 'sa-kitchen': b_kitchen, 'sa-villa': b_villa, 'sa-shop': b_shop, 'sa-council': b_council,
    'sa-clinic': b_clinic, 'sa-school': b_school, 'sa-club': b_club,
    'sa-panel5': lambda a: b_panel(a, 5), 'sa-panel5s': lambda a: b_panel(a, 5, pitched=True), 'sa-panel9': lambda a: b_panel(a, 9, tall=True),
    'sa-panel12': lambda a: b_panel(a, 12, tall=True), 'sa-tower16': lambda a: b_panel(a, 16, tall=True),
}


def b_brick5(a):
    """Five-storey brick block of the early 1960s: three stair sections, low pitched roof, open balconies
    with steel railings on the street side, basement vents, drainpipes and a stepped brick cornice."""
    B = Block(); W, D = a['width'], a['depth']; y0, fh, nf = .7, 2.8, 5
    sections = 3; bays = 15; bay = W / bays
    mids = [-W / 2 + (k + .5) * W / sections for k in range(sections)]
    stair = lambda c: any(abs((c - W / 2) - m) < bay * .55 for m in mids)
    balcony = lambda i: i % 5 in (1, 3)

    def holes(k, L):
        if k == 0:
            out = []
            for f in range(nf):
                for i in range(bays):
                    c = bay * (i + .5)
                    if stair(c): continue
                    if f > 0 and balcony(i):
                        out.append((c - .45, c + .45, f * fh + .05, f * fh + 2.25, 'door'))
                        out.append((c + .55, c + 1.25, f * fh + .9, f * fh + 2.35, 'house'))
                    else:
                        out.append((c - .75, c + .75, f * fh + .9, f * fh + 2.35, 'house'))
            for m in mids:
                c = m + W / 2
                out.append((c - .7, c + .7, 0, 2.25, 'door'))
                for f in range(1, nf): out.append((c - .5, c + .5, f * fh - .3, f * fh + .75, 'stair'))
            return out
        if k == 2:
            return floors(L, bay, 1.5, fh, nf, .9, 1.45, 'house', lambda i, c, f: f == 0 and (bays - 1 - i) % 5 == 2)
        return floors(L, D / 2, 1.0, fh, nf, .9, 1.45, 'house') if k in (1, 3) else []
    B.body(0, 0, W, D, y0, nf * fh, 'wall', holes, depth=.32, cell=1.2, front=True, base='base')
    # Basement vents in the plinth, a brick string course above the ground floor, stepped cornice.
    for i in range(bays):
        x = -W / 2 + bay * (i + .5)
        for sz in (-1, 1):
            if sz < 0 and stair(x + W / 2): continue
            B.M.box('dark', (x, .32, sz * (D / 2 + .065)), (.42, .22, .02))
            B.M.box('concrete', (x, .2, sz * (D / 2 + .08)), (.5, .04, .06))
    B.band('wall', 0, 0, W, D, y0 + fh - .08, .16, .04)
    top = y0 + nf * fh
    for st, (pr, hh) in enumerate(((.06, .18), (.13, .12), (.2, .08))):
        B.band('wall', 0, 0, W, D, top - .42 + st * .15, hh, pr)
    B.roof(0, 0, W, D, top + .05, 1.5, .45, key='roof', gable='wall')
    for m in mids: B.chimney(m + 3.2, 1.8, top + .5, top + 2.1, .8)
    # Balconies: slab with a drip edge, steel railing posts and rails, a corrugated screen, some glazed.
    for i in range(bays):
        if not balcony(i): continue
        x = -W / 2 + bay * (i + .5) + .35
        for f in range(1, nf):
            y = y0 + f * fh; z = -D / 2
            B.M.box('concrete', (x, y - .08, z - .48), (2.4, .14, .96))
            B.M.box('concrete', (x, y - .15, z - .95), (2.44, .04, .04))
            for px in (-1.15, -.58, 0, .58, 1.15):
                B.M.box('metal', (x + px, y + .5, z - .93), (.035, 1.0, .035))
            for sg in (-1, 1): B.M.box('metal', (x + sg * 1.17, y + .5, z - .48), (.035, 1.0, .9))
            B.M.box('metal', (x, y + 1.0, z - .93), (2.4, .05, .05))
            B.M.box('balcA' if rnd(i, f, 4) < .5 else 'balcB', (x, y + .48, z - .955), (2.36, .82, .02))
            if rnd(i, f, 7) < .3:
                B.M.box('frame', (x, y + 2.45, z - .93), (2.4, .06, .06))
                for k in range(4): B.M.box('frame', (x - 1.17 + k * .78, y + 1.72, z - .93), (.05, 1.45, .05))
                B.M.quad('glass', (x - 1.17, y + 1.03, z - .95), (x + 1.17, y + 1.03, z - .95), (x + 1.17, y + 2.42, z - .95), (x - 1.17, y + 2.42, z - .95), n=(0, 0, -1), cell=None)
                B.M.box('roof', (x, y + 2.5, z - .5), (2.5, .04, 1.05))
            B.F.box('concrete', (x, y + .45, z - .48), (2.4, 1.0, .96))
    # Drainpipes at both ends of each long face.
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = sx * (W / 2 - .25), sz * (D / 2 + .12)
            B.M.cyl('metal', (px, .2, pz), (px, top - .1, pz), .06, seg=8, cell=3)
            B.M.cyl('metal', (px, .2, pz), (px, .05, pz + sz * .3), .06, seg=8)
            B.M.box('metal', (px, top - .05, pz + sz * .08), (.22, .22, .22))
    for m in mids:
        B.porch(m, -D / 2, 2.6, 1.8, y0, canopy=(y0 + 2.45, 1.7), rail=True)
    return B


def b_house2(a):
    """Two-storey post-war apartment house: rendered brick with rusticated corners, window surrounds,
    a cornice and hipped roof; two entrances with canopies on brackets, a yard door at the back."""
    B = Block(); W, D = a['width'], a['depth']; y0, fh = .7, 3.1
    mids = (-W / 4, W / 4)
    door = lambda c: any(abs((c - W / 2) - m) < 1.4 for m in mids)

    def holes(k, L):
        if k == 0:
            out = floors(L, L / 9, 1.25, fh, 2, .95, 1.6, 'house', lambda i, c, f: door(c))
            for m in mids:
                c = m + W / 2
                out.append((c - .7, c + .7, 0, 2.45, 'double'))
                out.append((c - .5, c + .5, fh + .55, fh + 2.05, 'stair'))
            return out
        if k == 2: return floors(L, L / 9, 1.25, fh, 2, .95, 1.6, 'house', lambda i, c, f: f == 0 and i == 4) + [(L / 2 - .5, L / 2 + .5, 0, 2.2, 'door')]
        return floors(L, L / 3, 1.2, fh, 2, .95, 1.6, 'house')
    B.body(0, 0, W, D, y0, 2 * fh, 'wall', holes, depth=.38, cell=.9, front=True)
    # Window surrounds on the long faces.
    for sz, nn in ((-1, 9), (1, 9)):
        for i in range(nn):
            c = -W / 2 + W / 9 * (i + .5)
            if sz < 0 and door(c + W / 2): continue
            for f in range(2):
                yb = y0 + f * fh + .95
                z = sz * (D / 2 + .03)
                for sg in (-1, 1): B.M.box('trim', (c + sg * .72, yb + .8, z), (.16, 1.78, .06))
                B.M.box('trim', (c, yb + 1.72, z + sz * .02), (1.66, .2, .1))
                B.M.box('trim', (c, yb - .1, z + sz * .02), (1.5, .12, .1))
    # Rusticated corners and pilasters between the entrances.
    for sx in (-1, 1):
        for sz in (-1, 1):
            for j in range(int(2 * fh / .45)):
                y = y0 + .2 + j * .45
                ww = .62 if j % 2 else .44
                B.M.box('trim', (sx * (W / 2 - ww / 2 + .03), y, sz * (D / 2 + .03)), (ww, .38, .08))
                B.M.box('trim', (sx * (W / 2 + .03), y, sz * (D / 2 - ww / 2 + .03)), (.08, .38, ww))
    B.band('trim', 0, 0, W, D, y0 + fh - .1, .18, .06)
    top = y0 + 2 * fh
    for st, (pr, hh) in enumerate(((.08, .2), (.2, .14), (.32, .1))):
        B.band('trim', 0, 0, W, D, top - .45 + st * .17, hh, pr)
    B.roof(0, 0, W, D, top + .05, 3.0, .55, hip=True, key='roof')
    for x in (-W / 3, 0, W / 3): B.chimney(x, 1.2, top + 1, top + 3.6, .62)
    for m in mids:
        B.porch(m, -D / 2, 2.4, 1.6, y0, canopy=(y0 + 2.75, 1.5), rail=True)
        for sg in (-1, 1):  # brackets under the canopy
            B.M.cyl('metal', (m + sg * 1.05, y0 + 2.0, -D / 2 - .02), (m + sg * 1.05, y0 + 2.75, -D / 2 - 1.35), .03, seg=5)
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = sx * (W / 2 - .35), sz * (D / 2 + .14)
            B.M.cyl('metal', (px, .25, pz), (px, top - .2, pz), .055, seg=8, cell=3)
            B.M.cyl('metal', (px, .25, pz), (px, .08, pz + sz * .3), .055, seg=8)
    return B


SETTLEMENT_BUILDERS.update({'sa-brick5': b_brick5, 'sa-house2': b_house2})


# ---------------------------------------------------------------- church, farm and industry buildings

def lathe(M, key, profile, cx, y0, cz, seg=24, a0=0., a1=2 * math.pi, caps=None):
    """Surface of revolution about a vertical axis: profile [(radius, height)] bottom to top."""
    rows = []
    for r, h in profile:
        rows.append([M.vert((cx + r * math.cos(a0 + (a1 - a0) * k / seg), y0 + h, cz + r * math.sin(a0 + (a1 - a0) * k / seg))) for k in range(seg + 1)])
    m = M.mat(key)
    acc = 0.
    for j in range(len(profile) - 1):
        dl = math.hypot(profile[j + 1][0] - profile[j][0], profile[j + 1][1] - profile[j][1])
        for k in range(seg):
            q = [rows[j][k], rows[j][k + 1], rows[j + 1][k + 1], rows[j + 1][k]]
            p0, p1 = M.verts[q[0]], M.verts[q[1]]
            fn = cross(sub(p1, p0), sub(M.verts[q[3]], p0))
            out = (M.verts[q[0]][0] - cx, 0, M.verts[q[0]][2] - cz)
            if dot(fn, out) < 0 and profile[j][0] > 1e-4: q = q[::-1]
            arc = (a1 - a0) * max(profile[j][0], .05)
            uv = {rows[j][k]: (arc * k / seg, acc), rows[j][k + 1]: (arc * (k + 1) / seg, acc), rows[j + 1][k + 1]: (arc * (k + 1) / seg, acc + dl), rows[j + 1][k]: (arc * k / seg, acc + dl)}
            M.faces.append((q, [uv[i] for i in q], m, True))
        acc += dl


def arch_opening(B, o, U, N, u0, u1, v0, vtop, depth, wall, glass=True, seg=8):
    """Round-headed opening: the wall hole is rectangular (u0..u1, v0..vtop); the top corners are filled
    flush with the wall, the arched reveal and the semicircular glass are added here."""
    M = B.M
    P = lambda u, v, d: add(add(o, mul(U, u)), add((0, v, 0), mul(N, d)))
    w = u1 - u0; r = w / 2; cu = (u0 + u1) / 2; vs = vtop - r
    arc = [(cu - r * math.cos(math.pi * k / seg), vs + r * math.sin(math.pi * k / seg)) for k in range(seg + 1)]
    for side, corner in ((0, (u0, vtop)), (1, (u1, vtop))):
        pts = arc[:seg // 2 + 1] if side == 0 else arc[seg // 2:]
        for a, b in zip(pts, pts[1:]):
            M.tri(wall, P(*corner, 0), P(*a, 0), P(*b, 0), n=N)
    for a, b in zip(arc, arc[1:]):  # arched reveal, facing the middle of the opening
        toward = add(mul(U, cu - (a[0] + b[0]) / 2), (0, vs - (a[1] + b[1]) / 2, 0))
        M.quad(wall, P(*a, 0), P(*b, 0), P(*b, -depth), P(*a, -depth), n=norm(toward), cell=None)
    fd = -depth + .07
    if glass:
        for a, b in zip(arc, arc[1:]): M.tri('glass', P(cu, vs, fd - .02), P(*a, fd - .02), P(*b, fd - .02), n=N)
        M.quad('glass', P(u0, v0, fd - .02), P(u1, v0, fd - .02), P(u1, vs, fd - .02), P(u0, vs, fd - .02), n=N, cell=None)
        yaw = math.atan2(N[0], N[2])
        for q, sz in (((cu, v0 + .03), (w, .06, .07)), ((u0 + .03, (v0 + vs) / 2), (.06, vs - v0, .07)), ((u1 - .03, (v0 + vs) / 2), (.06, vs - v0, .07)), ((cu, (v0 + vtop) / 2), (.05, vtop - v0, .06)), ((cu, vs), (w, .05, .06))):
            M.box('frame', P(q[0], q[1], fd), sz, yaw)
        for a, b in zip(arc, arc[1:]): M.cyl('frame', P(*a, fd), P(*b, fd), .03, seg=4)
        M.box('sill', P(cu, v0 - .02, .02), (w + .1, .04, depth + .1), yaw)
    else:
        M.quad('dark', P(u0, v0, -depth - .4), P(u1, v0, -depth - .4), P(u1, vtop, -depth - .4), P(u0, vtop, -depth - .4), n=N, cell=None)
    # Moulded surround: a thin band along the arch.
    for a, b in zip(arc, arc[1:]):
        aa = (cu + (a[0] - cu) * 1.18, vs + (a[1] - vs) * 1.18); bb = (cu + (b[0] - cu) * 1.18, vs + (b[1] - vs) * 1.18)
        M.quad('trim', P(*a, .035), P(*b, .035), P(*bb, .035), P(*aa, .035), n=N, cell=None)
    B.F.quad('glass' if glass else 'dark', P(u0, v0, .02), P(u1, v0, .02), P(u1, vtop, .02), P(u0, vtop, .02), n=N, cell=None)


def arched_body(B, x, z, w, d, y0, h, wall, arches, depth=.35, cell=1.0, front=False, plinth=True):
    """Like Block.body but every opening is round-headed: arches(k, L) → [(u0,u1,v0,vtop,glass|'door')].
    plinth=False: the walls start at y0 on top of something else (an upper stage)."""
    M, F = B.M, B.F
    if plinth and y0 > .02:
        M.box('base', (x, y0 / 2, z), (w + .16, y0, d + .16), cell=1.5, skip=('-y',)); F.box('base', (x, y0 / 2, z), (w + .16, y0, d + .16), skip=('-y',))
        M.box('sill', (x, y0 + .02, z), (w + .22, .04, d + .22), skip=('-y',))
    if plinth: B.rects.append({'x': x, 'z': z, 'w': w + .16, 'd': d + .16})
    F.box(wall, (x, y0 + h / 2, z), (w, h, d), skip=('-y', '+y'))
    if front: B.front = {'x0': x - w / 2, 'x1': x + w / 2, 'z': z - d / 2, 'eave': y0 + h}
    for k, (o, U, N, L) in enumerate(Block.sides(x, z, w, d, y0)):
        hs = arches(k, L)
        B.wall_face(wall, o, U, N, L, h, [q[:4] for q in hs], depth, cell, wall)
        for q in hs:
            if q[4] == 'door':
                B.opening(o, U, N, q[0], q[1], q[2], q[3] - (q[1] - q[0]) / 2, 'double', depth)
                arch_opening(B, o, U, N, q[0], q[1], q[3] - (q[1] - q[0]) / 2 - .001, q[3], depth, wall, glass=False)
            else:
                arch_opening(B, o, U, N, q[0], q[1], q[2], q[3], depth, wall, glass=q[4])


def onion(M, cx, y, cz, R, H, seg=28, key='gold'):
    prof = [(.72, 0), (.92, .12), (1., .30), (.96, .45), (.82, .60), (.55, .76), (.28, .89), (.11, .97), (.05, 1.04), (0., 1.06)]
    lathe(M, key, [(r * R, h * H) for r, h in prof], cx, y, cz, seg)


def cross3(M, cx, y, cz, h=2.4):
    M.box('gold', (cx, y + h / 2, cz), (.09, h, .09))
    M.box('gold', (cx, y + h * .72, cz), (.9, .08, .08))
    M.box('gold', (cx, y + h * .9, cz), (.5, .07, .07))
    M.box('gold', (cx, y + h * .32, cz), (.62, .07, .07), yaw=0)


def b_church(a):
    B = Block(); y0 = .6
    def nave(k, L):
        if k in (1, 3): return [(c - .55, c + .55, 1.6, 4.9, True) for c in (L * .25, L * .5, L * .75)]
        return []
    arched_body(B, 0, 0, 9, 15, y0, 7.4, 'wall', nave, depth=.5, front=False)
    B.band('trim', 0, 0, 9, 15, y0 + 7.4 - .35, .35, .12)
    B.band('trim', 0, 0, 9, 15, y0 + 3.9, .12, .05)
    B.roof(0, 0, 9, 15, y0 + 7.4, 3.0, .35, axis='z', key='roof', gable='wall')
    # Drum and main onion dome over the crossing.
    lathe(B.M, 'wall', [(2.5, 0), (2.5, 3.3)], 0, y0 + 9.6, 0, 24)
    for k in range(8):
        ang = math.pi * 2 * k / 8 + math.pi / 8
        B.M.box('dark', (2.52 * math.cos(ang), y0 + 11.1, 2.52 * math.sin(ang)), (.05, 1.4, .45), yaw=-ang + math.pi / 2)
    lathe(B.M, 'trim', [(2.65, 0), (2.65, .25), (2.5, .3)], 0, y0 + 12.8, 0, 24)
    onion(B.M, 0, y0 + 13.1, 0, 2.85, 4.8)
    cross3(B.M, 0, y0 + 18.1, 0, 2.6)
    lathe(B.F, 'wall', [(2.5, 0), (2.5, 3.3)], 0, y0 + 9.6, 0, 10); lathe(B.F, 'gold', [(2.0, 0), (2.85, 1.4), (1.2, 3.8), (0, 4.9)], 0, y0 + 13.1, 0, 10)
    # Bell tower: a solid lower stage with the portal, an open belfry, a small dome.
    def tower(k, L):
        if k == 0: return [(L / 2 - .9, L / 2 + .9, 0, 3.6, 'door'), (L / 2 - .5, L / 2 + .5, 5.6, 7.6, True)]
        if k in (1, 3): return [(L / 2 - .45, L / 2 + .45, 4.0, 6.4, True)]
        return []
    TZ = -10.2  # the tower stands against the west front of the nave
    arched_body(B, 0, TZ, 5.4, 5.4, y0, 8.6, 'wall', tower, depth=.6, front=True)
    B.band('trim', 0, TZ, 5.4, 5.4, y0 + 8.4, .35, .15)
    def belfry(k, L): return [(L / 2 - .8, L / 2 + .8, .4, 3.4, False)]
    arched_body(B, 0, TZ, 4.6, 4.6, y0 + 8.75, 4.2, 'wall', belfry, depth=.5, plinth=False)
    B.M.box('concrete', (0, y0 + 8.7, TZ), (4.6, .1, 4.6))  # belfry floor
    B.band('trim', 0, TZ, 4.6, 4.6, y0 + 12.8, .3, .15)
    B.M.box('roof', (0, y0 + 13.15, TZ), (5.0, .2, 5.0))
    lathe(B.M, 'wall', [(1.4, 0), (1.4, 1.6)], 0, y0 + 13.25, TZ, 18)
    onion(B.M, 0, y0 + 14.85, TZ, 1.75, 3.0)
    cross3(B.M, 0, y0 + 17.95, TZ, 2.0)
    lathe(B.F, 'wall', [(2.3, 0), (2.3, 4.2)], 0, y0 + 8.75, TZ, 4, math.pi / 4, math.pi * 2.25)
    lathe(B.F, 'gold', [(1.2, 0), (1.75, .9), (.7, 2.4), (0, 3.1)], 0, y0 + 14.85, TZ, 8)
    # Bell in the belfry.
    lathe(B.M, 'metal', [(.55, 0), (.5, .15), (.36, .6), (.3, .85), (0, .9)], 0, y0 + 10.6, TZ, 14)
    # Apse: half cylinder with three windows and a half-cone roof.
    apse_r, apse_h = 3.5, 7.0
    lathe(B.M, 'wall', [(apse_r, 0), (apse_r, apse_h)], 0, y0, 7.5, 16, 0, math.pi)
    lathe(B.M, 'base', [(apse_r + .08, -y0), (apse_r + .08, 0)], 0, y0, 7.5, 16, 0, math.pi)
    lathe(B.M, 'roof', [(apse_r + .3, 0), (0, 1.8)], 0, y0 + apse_h, 7.5, 16, 0, math.pi)
    lathe(B.F, 'wall', [(apse_r, 0), (apse_r, apse_h)], 0, y0, 7.5, 6, 0, math.pi)
    for ang in (math.pi * .25, math.pi * .5, math.pi * .75):
        cxw, czw = 7.5 + (apse_r + .02) * math.sin(ang), (apse_r + .02) * math.cos(ang)
        B.M.box('glass', (czw, y0 + 3.4, cxw), (.9, 2.6, .05), yaw=math.pi / 2 - ang)
        B.M.box('trim', (czw * 1.01, y0 + 4.85, cxw + .01), (1.2, .12, .08), yaw=math.pi / 2 - ang)
    B.rects.append({'x': 0, 'z': 9.2, 'w': 7.2, 'd': 3.6})
    # Steps to the portal.
    B.porch(0, TZ - 2.7, 3.2, 1.2, y0, rail=False)
    return B


def b_barn(a):
    B = Block(); W, D = 72, 12
    def holes(k, L):
        if k in (0, 2): return grid(L, 4.0, 1.2, 1.9, 2.7, 'stair', margin=2.0)
        return [(L / 2 - 1.7, L / 2 + 1.7, 0, 2.9, 'gate')]
    B.body(0, 0, W, D, .4, 3.2, 'wall', holes, depth=.3, cell=2.0, front=True)
    B.roof(0, 0, W, D, 3.6, 2.4, .45, key='roof', gable='wall')
    for k in range(-3, 4):
        x = k * 9.5
        B.M.box('boards', (x, 6.2, 0), (1.3, .8, 1.3)); B.M.box('roof', (x, 6.7, 0), (1.7, .12, 1.7))
    for sx in (-1, 1): B.M.box('concrete', (sx * (W / 2 + 1.3), .06, 0), (2.6, .12, 4.2))  # aprons at the gates
    return B


def b_hangar(a):
    B = Block(); L, R = 30, 9
    seg = 24
    rows = []
    for k in range(seg + 1):
        ang = math.pi * k / seg
        rows.append((R * math.cos(ang), R * math.sin(ang)))
    for k in range(seg):
        (z0, y0), (z1, y1) = rows[k], rows[k + 1]
        for mesh, cell in ((B.M, 2.0), (B.F, None)):
            mesh.quad('roof', (-L / 2, y0, z0), (L / 2, y0, z0), (L / 2, y1, z1), (-L / 2, y1, z1), n=(0, (y0 + y1) / 2, (z0 + z1) / 2), cell=cell)
    for xr in range(-3, 4):  # ribs
        for k in range(seg):
            (z0, y0), (z1, y1) = rows[k], rows[k + 1]
            B.M.cyl('metal', (xr * 4.9, y0 * 1.01, z0 * 1.01), (xr * 4.9, y1 * 1.01, z1 * 1.01), .07, seg=4, cell=9)
    for sx in (-1, 1):
        x = sx * L / 2
        pts = [(x, y, z) for z, y in rows]
        for a_, b_ in zip(pts, pts[1:]):
            B.M.tri('wall', (x, 0, 0), a_, b_, n=(sx, 0, 0)); B.F.tri('wall', (x, 0, 0), a_, b_, n=(sx, 0, 0))
        B.M.box('door', (x + sx * .05, 2.8, 0), (.1, 5.6, 7.2)); B.M.box('metal', (x + sx * .1, 5.7, 0), (.12, .15, 7.6))
    B.M.box('concrete', (0, .12, 0), (L + .6, .24, 2 * R + .2), skip=('-y',))
    B.rects.append({'x': 0, 'z': 0, 'w': L + .6, 'd': 2 * R + .2})
    B.front = {'x0': -L / 2, 'x1': L / 2, 'z': -R, 'eave': 3}
    return B


def b_store(a):
    B = Block(); W, D = 48, 20
    def holes(k, L):
        if k == 0: return [(L / 2 + x - 2.2, L / 2 + x + 2.2, 0, 4.4, 'gate') for x in (-12, 12)] + grid(L, 6, 1.6, 3.6, 4.6, 'stair', lambda i, c: abs(c - L / 2 + 12) < 3 or abs(c - L / 2 - 12) < 3, margin=2)
        if k == 2: return grid(L, 6, 1.6, 3.6, 4.6, 'stair', margin=2)
        return [(L / 2 - 2, L / 2 + 2, 0, 4.0, 'gate')]
    B.body(0, 0, W, D, .4, 5.5, 'wall', holes, depth=.3, cell=2.0, front=True)
    B.roof(0, 0, W, D, 5.9, 3.4, .5, key='roof', gable='wall')
    B.M.box('concrete', (0, .45, -D / 2 - 1.5), (40, .9, 3.0), cell=2.0, skip=('-y',))  # loading ramp
    B.rects.append({'x': 0, 'z': -D / 2 - 1.5, 'w': 40, 'd': 3})
    return B


def b_elevator(a):
    B = Block(); y0 = .5
    def head(k, L):
        out = []
        for f in range(1, 10):
            for c in (L * .3, L * .7):
                if k in (0, 2): out.append((c - .5, c + .5, f * 3.6 + .5, f * 3.6 + 1.5, 'stair'))
        if k == 0: out.append((L / 2 - 1.6, L / 2 + 1.6, 0, 3.6, 'gate'))
        return out
    B.body(-11, 0, 8, 10, y0, 37.5, 'wall', head, depth=.3, cell=3.0, front=True)
    B.flat(-11, 0, 8, 10, y0 + 37.5, .6)
    for x in (-4.3, 1.1, 6.5, 11.9):
        for zz in (-2.7, 2.7):
            lathe(B.M, 'wall', [(2.7, 0), (2.7, 26)], x, 0, zz, 20)
            lathe(B.M, 'concrete', [(2.75, 0), (2.75, .5)], x, 0, zz, 20)
            lathe(B.M, 'concrete', [(2.75, 0), (0, .25)], x, 26, zz, 20)
            lathe(B.F, 'wall', [(2.7, 0), (2.7, 26)], x, 0, zz, 8)
            B.rects.append({'x': x, 'z': zz, 'w': 5.4, 'd': 5.4})
    B.body(3.8, 0, 19.6, 4.2, 26, 3.2, 'wall', lambda k, L: grid(L, 3, .9, 1.2, 2.2, 'stair', margin=.6) if k in (0, 2) else [], depth=.2, cell=2.0, plinth=False)
    B.flat(3.8, 0, 19.6, 4.2, 29.2, .5)
    B.M.box('metal', (-4, 30, 0), (6, 1.6, 1.6))
    B.M.cyl('metal', (-7, 2, -5.5), (-2, 24, -5.5), .5, seg=8, cell=6)  # conveyor casing
    return B


def b_tower(a):
    B = Block()
    lathe(B.M, 'concrete', [(1.6, 0), (1.6, .6), (1.2, .7)], 0, 0, 0, 16)
    lathe(B.M, 'steel', [(.78, 0), (.78, 16.4)], 0, .6, 0, 14)
    lathe(B.M, 'steel', [(.78, 0), (1.95, 1.6)], 0, 15.4, 0, 18)
    lathe(B.M, 'steel', [(1.95, 0), (1.95, 5.0)], 0, 17.0, 0, 20)
    for y in (17.0, 19.5, 22.0): lathe(B.M, 'metal', [(1.98, 0), (1.98, .08)], 0, y, 0, 20)
    lathe(B.M, 'steel', [(2.05, 0), (.25, 1.4), (0, 1.5)], 0, 22.0, 0, 20)
    lathe(B.F, 'steel', [(.78, 0), (.78, 16.4)], 0, .6, 0, 6); lathe(B.F, 'steel', [(1.95, 0), (1.95, 5.0), (0, 6.4)], 0, 17.0, 0, 8)
    for k in range(int(16 / .3)):  # ladder
        B.M.box('metal', (.86, .9 + k * .3, 0), (.04, .03, .45))
    for sz in (-.22, .22): B.M.cyl('metal', (.86, .6, sz), (.86, 17.0, sz), .02, seg=4, cell=6)
    B.M.cyl('metal', (2.0, 22, 0), (2.0, 23.5, 0), .03, seg=4)
    B.rects.append({'x': 0, 'z': 0, 'w': 3.2, 'd': 3.2})
    B.front = {'x0': -1, 'x1': 1, 'z': -1.6, 'eave': 2}
    return B


SETTLEMENT_BUILDERS.update({'sa-church': b_church, 'sa-barn': b_barn, 'sa-hangar': b_hangar, 'sa-store': b_store, 'sa-elevator': b_elevator, 'sa-tower': b_tower})
