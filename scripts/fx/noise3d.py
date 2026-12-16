"""Tileable 3D detail noise for the volumetric crash smoke (public/crash-fx.mjs), 64^3 RGBA8 raw:
  R  Perlin-Worley (billowy body, like the cauliflower tops of real smoke)
  G  Worley at 2x frequency (rounded lobes)
  B  Worley at 4x frequency (fine curls)
  A  value fbm (temperature turbulence inside the fire)
Writes public/assets/surfaces/fx-noise3d.bin (x fastest, then y, then z).

  python3 scripts/fx/noise3d.py
"""
from pathlib import Path
import numpy as np

N = 64
OUT = Path(__file__).resolve().parents[2] / 'public' / 'assets' / 'surfaces' / 'fx-noise3d.bin'
rng = np.random.default_rng(1216)
g = (np.arange(N) + .5) / N
Z, Y, X = np.meshgrid(g, g, g, indexing='ij')


def worley(cells):
    pts = rng.random((cells, cells, cells, 3))
    best = np.full((N, N, N), 9.0)
    cx, cy, cz = (X * cells), (Y * cells), (Z * cells)
    ix, iy, iz = np.floor(cx).astype(int), np.floor(cy).astype(int), np.floor(cz).astype(int)
    for dz in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                jx, jy, jz = ix + dx, iy + dy, iz + dz
                p = pts[jz % cells, jy % cells, jx % cells]
                d = (jx + p[..., 0] - cx) ** 2 + (jy + p[..., 1] - cy) ** 2 + (jz + p[..., 2] - cz) ** 2
                np.minimum(best, d, out=best)
    return 1 - np.clip(np.sqrt(best) / .9, 0, 1)


def value(cells):
    v = rng.random((cells, cells, cells))
    c = np.stack([X, Y, Z], -1) * cells
    i = np.floor(c).astype(int); f = c - i; f = f * f * (3 - 2 * f)
    out = 0
    for dz in (0, 1):
        for dy in (0, 1):
            for dx in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * v[(i[..., 2] + dz) % cells, (i[..., 1] + dy) % cells, (i[..., 0] + dx) % cells]
    return out


def fbm(base, octaves):
    s, a, t = 0, 1, 0
    for o in range(octaves):
        s = s + value(base * 2 ** o) * a; t += a; a *= .5
    return s / t


def norm(a):
    return (a - a.min()) / (a.max() - a.min())


perlin = norm(fbm(4, 4))
w1, w2, w3 = worley(4), worley(8), worley(16)
pw = norm(perlin * .55 + (w1 * .625 + w2 * .25 + w3 * .125) * .65)
r = pw
gch = norm(w2 * .7 + w3 * .3)
b = norm(w3 * .7 + worley(32) * .3)
a = norm(fbm(6, 4))
vol = np.stack([r, gch, b, a], -1)
OUT.write_bytes((np.clip(vol, 0, 1) * 255 + .5).astype(np.uint8).tobytes())
print('wrote', OUT, OUT.stat().st_size)
