"""Sprites for the crash explosion (public/crash-fx.mjs).

public/assets/surfaces/fx-smoke.png: 4 x 4 billowing puffs, 256 px each, built like the cauliflower tops of
the reference smoke clouds: big lobes covered by smaller lobes covered by smaller ones again.
  R, G  surface normal x, y (0.5 = facing the viewer), for lighting the puff by the sun and the fire
  B     thickness (height of the lobe surface): where fire shows first and where the puff shades itself
  A     density, with ragged, wispy edges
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


def billow(rng, base, octaves=5):
    # Puffy noise: sums of |2n-1| inverted, so each octave adds rounded bulges, like cauliflower smoke.
    s, amp, tot = 0, 1, 0
    for o in range(octaves):
        n = tile_noise(N, base * 2 ** o, rng)
        s = s + (1 - np.abs(2 * n - 1)) ** 1.1 * amp; tot += amp; amp *= .42
    return s / tot


atlas = np.zeros((N * GRID, N * GRID, 4), np.float32)
for v in range(GRID * GRID):
    # Lobed outline: radius modulated by a few low harmonics plus domain-warped noise.
    ang = np.arctan2(Y, X); r = np.sqrt(X * X + Y * Y)
    lobes = sum(rng.uniform(.015, .05) / (k - 1) ** .5 * np.cos(k * ang + rng.uniform(0, 6.3)) for k in range(2, 7))
    warp = (fbm(N, rng, 3, 3) - .5) * .3
    R = rng.uniform(.62, .74) + lobes
    core = np.clip(1 - ((r + warp) / R) ** 2, 0, 1)
    b = billow(rng, 3, 4)
    th = core ** .7 * (.45 + .75 * b)
    dens = np.clip((th - .16) * 1.9, 0, 1)
    dens = dens * dens * (3 - 2 * dens)
    dens *= np.clip((1 - r) / .15, 0, 1)
    Hs = blur(th * (core > 0), 10) * .75 + blur(th * (core > 0), 2) * .25
    dome = blur(np.sqrt(core), 6)
    gy, gx = np.gradient(dome * 110 + Hs * 30)
    nz = np.ones_like(gx)
    L = np.sqrt(gx * gx + gy * gy + nz * nz)
    nx, ny = -gx / L, gy / L  # image y runs down; uv v runs up
    i, j = v // GRID, v % GRID
    tile = atlas[i * N:(i + 1) * N, j * N:(j + 1) * N]
    tile[..., 0] = .5 + .5 * nx; tile[..., 1] = .5 + .5 * ny
    tile[..., 2] = np.clip(Hs / max(Hs.max(), 1e-6), 0, 1); tile[..., 3] = dens

Image.fromarray((np.clip(atlas, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA').save(OUT / 'fx-smoke.png')
noise = np.stack([fbm(256, rng, 4 * 2 ** k, 4) for k in range(4)], -1)
noise = (noise - noise.min((0, 1))) / (noise.max((0, 1)) - noise.min((0, 1)))
Image.fromarray((noise * 255 + .5).astype(np.uint8), 'RGBA').save(OUT / 'fx-noise.png')
print('wrote', OUT / 'fx-smoke.png', OUT / 'fx-noise.png')
