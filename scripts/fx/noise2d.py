"""Tileable 2D noise for the crash explosion (public/crash-fx.mjs): smoke-trail breakup and flicker.

public/assets/surfaces/fx-noise.png: tileable value noise, four octaves in R, G, B, A (flow distortion, flicker).

  python3 scripts/fx/smoke-atlas.py
"""
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'public' / 'assets' / 'surfaces'
N, GRID = 256, 4
rng = np.random.default_rng(20261216)
yy, xx = np.mgrid[0:N, 0:N]
X, Y = (xx + .5) / N * 2 - 1, (yy + .5) / N * 2 - 1


def tile_noise(n, cells, rng):
    g = rng.random((cells, cells))
    t = np.arange(n) / n * cells
    i = np.floor(t).astype(int); f = t - i; f = f * f * (3 - 2 * f)
    a = g[np.ix_(i % cells, i % cells)]; b = g[np.ix_(i % cells, (i + 1) % cells)]
    c = g[np.ix_((i + 1) % cells, i % cells)]; d = g[np.ix_((i + 1) % cells, (i + 1) % cells)]
    fy, fx = f[:, None], f[None, :]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(n, rng, base=4, octaves=5):
    s, amp, tot = 0, 1, 0
    for o in range(octaves):
        s = s + tile_noise(n, base * 2 ** o, rng) * amp; tot += amp; amp *= .5
    return s / tot


def puff(rng):
    H = np.full((N, N), -1.0)
    def add(cx, cy, r, lift):
        d2 = (X - cx) ** 2 + (Y - cy) ** 2
        h = np.sqrt(np.clip(r * r - d2, 0, None)) + lift
        np.maximum(H, np.where(d2 < r * r, h, -1), out=H)
    lobes = []
    for _ in range(rng.integers(4, 8)):
        a, rr = rng.uniform(0, 2 * np.pi), rng.uniform(0, .32)
        r = rng.uniform(.22, .36)
        cx, cy = np.cos(a) * rr, np.sin(a) * rr * .9
        add(cx, cy, r, 0); lobes.append((cx, cy, r))
    for level, (cnt, rmin, rmax) in enumerate(((28, .08, .16), (70, .04, .08))):
        for _ in range(cnt):
            cx, cy, r = lobes[rng.integers(len(lobes))]
            a = rng.uniform(0, 2 * np.pi); k = rng.uniform(.55, 1.0)
            px, py = cx + np.cos(a) * r * k, cy + np.sin(a) * r * k
            if px * px + py * py > .8: continue
            base = np.sqrt(max(r * r - (r * k) ** 2, 0))
            rs = rng.uniform(rmin, rmax)
            add(px, py, rs, base * .85)
            lobes.append((px, py, rs))
    return H


def blur(a, k=2):
    out = a.copy()
    for _ in range(k):
        out = (out + np.roll(out, 1, 0) + np.roll(out, -1, 0) + np.roll(out, 1, 1) + np.roll(out, -1, 1)) / 5
    return out


noise = np.stack([fbm(256, rng, 4 * 2 ** k, 4) for k in range(4)], -1)
noise = (noise - noise.min((0, 1))) / (noise.max((0, 1)) - noise.min((0, 1)))
Image.fromarray((noise * 255 + .5).astype(np.uint8), 'RGBA').save(OUT / 'fx-noise.png')
print('wrote', OUT / 'fx-noise.png')
