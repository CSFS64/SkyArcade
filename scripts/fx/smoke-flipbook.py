"""Smoke and fire sprites for the crash explosion, rendered offline from 3D volumes (public/crash-fx.mjs).

fx-smoke6a.png, fx-smoke6b.png  (8 x 8 frames, 192 px): a cauliflower puff — a body covered in lobes covered in
  smaller lobes, eroded by noise — slowly turning over (the sequence loops). Six-way lighting, the way film
  and game explosion textures are lit: how much light reaches the visible smoke from each of six directions.
    a: R right (+x)  G left (-x)  B top (+y)  A bottom (-y)
    b: R front (from the viewer)  G back (through the puff, towards the viewer)  B opacity  A temperature
  The temperature is the visible part of a hot core broken up by turbulence: the shader turns it into
  fire for hot puffs (yellow-white tongues, orange, sooty pockets) and ignores it once they cool.
fx-flames.png (8 x 4 frames, 64 x 128 px, looping): a burning pool's flames rising and tearing off.
    R emission  G opacity  B mean temperature

  python3 scripts/fx/smoke-flipbook.py      (about two minutes)
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

OUT = Path(__file__).resolve().parents[2] / 'public' / 'assets' / 'surfaces'
rng = np.random.default_rng(20261216)
TAU = 2 * np.pi

# Tileable value-noise fbm volume, sampled with wrap-around.
def value_noise(n, cells):
    v = rng.random((cells, cells, cells))
    g = np.arange(n) / n * cells
    i = np.floor(g).astype(int); f = g - i; f = f * f * (3 - 2 * f)
    out = np.zeros((n, n, n))
    for dz in (0, 1):
        wz = (f if dz else 1 - f)[:, None, None]
        for dy in (0, 1):
            wy = (f if dy else 1 - f)[None, :, None]
            for dx in (0, 1):
                wx = (f if dx else 1 - f)[None, None, :]
                out += wz * wy * wx * v[np.ix_((i + dz) % cells, (i + dy) % cells, (i + dx) % cells)]
    return out

NOISE_N = 64
noise_vol = sum(value_noise(NOISE_N, 4 * 2 ** o) * .5 ** o for o in range(4))
noise_vol = (noise_vol - noise_vol.min()) / (noise_vol.max() - noise_vol.min())


def noise_at(z, y, x, scale, off):
    c = np.stack([(z * scale + off[0]) * NOISE_N, (y * scale + off[1]) * NOISE_N, (x * scale + off[2]) * NOISE_N])
    return ndimage.map_coordinates(noise_vol, c.reshape(3, -1), order=1, mode='grid-wrap').reshape(z.shape)


# ---------------------------------------------------------------- smoke puff
N = 112
ax = np.linspace(-1, 1, N)
Z, Y, X = np.meshgrid(ax, ax, ax, indexing='ij')   # z towards the viewer, y up, x right
dz = 2 / N


def lobes():
    out = [(np.array([0, -.05, 0]), .48, np.array([0, 1, 0]))]
    for level, (count, rmin, rmax) in enumerate(((11, .2, .3), (40, .1, .16), (170, .04, .075))):
        parents = out[:]
        for _ in range(count):
            pc, pr, _ = parents[rng.integers(len(parents))] if level else out[0]
            d = rng.normal(size=3); d[1] = abs(d[1]) * 1.2 - .15; d /= np.linalg.norm(d)
            r = rng.uniform(rmin, rmax)
            c = pc + d * pr * rng.uniform(.72, .95)
            if np.linalg.norm(c) + r > .93: continue
            out.append((c, r, d))
    return out


L = lobes()
phases = rng.uniform(0, TAU, (len(L), 2))


def puff_density(t):
    sdf = np.full((N, N, N), 9.0)
    for (c, r, n), (p1, p2) in zip(L, phases):
        # each lobe swells and rolls outwards and back over the loop
        cc = c + n * r * .18 * np.sin(TAU * t + p1)
        rr = r * (1 + .12 * np.sin(TAU * t + p2))
        lo = np.clip(((cc - rr - .05) + 1) / 2 * N, 0, N - 1).astype(int)
        hi = np.clip(((cc + rr + .05) + 1) / 2 * N + 1, 0, N).astype(int)
        sl = (slice(lo[2], hi[2]), slice(lo[1], hi[1]), slice(lo[0], hi[0]))
        d = np.sqrt((X[sl] - cc[0]) ** 2 + (Y[sl] - cc[1]) ** 2 + (Z[sl] - cc[2]) ** 2) - rr
        np.minimum(sdf[sl], d, out=sdf[sl])
    off = (np.cos(TAU * t) * .35, np.sin(TAU * t) * .35, .0)
    n1 = noise_at(Z, Y, X, .55, off)
    n2 = noise_at(Z, Y, X, 1.6, (off[1], off[0], .3))
    sdf = sdf + (n1 - .5) * .16 + (n2 - .5) * .08
    dens = np.clip(.5 - sdf / .03, 0, 1)
    # thin, torn wisps just outside the surface
    wisp = np.clip((n2 - .55) * 3, 0, 1) * np.clip(1 - sdf / .12, 0, 1) * (sdf > 0) * .35
    return np.maximum(dens, wisp), n1, n2


def transmit(dens, axis, reverse, k):
    a = np.flip(dens, axis) if reverse else dens
    c = np.cumsum(a, axis=axis) * dz * k
    c = c - a * dz * k * .5
    T = np.exp(-c)
    return np.flip(T, axis) if reverse else T


def render_puff(t):
    dens, n1, n2 = puff_density(t)
    k, kl = 8.0, 6.5
    # view from +z: march from the last z index (front) backwards
    Tv = transmit(dens, 0, True, k)
    w = Tv * (1 - np.exp(-k * dens * dz))
    alpha = w.sum(0)
    lights = [transmit(dens, 2, True, kl), transmit(dens, 2, False, kl),   # from +x, from -x
              transmit(dens, 1, True, kl), transmit(dens, 1, False, kl),   # from +y, from -y
              transmit(dens, 0, True, kl), transmit(dens, 0, False, kl)]   # from the viewer, from behind
    r = np.sqrt(X * X + Y * Y + Z * Z)
    temp = np.clip(1 - r / .78, 0, 1) ** 1.1 * (.45 + 1.1 * n1 * (.6 + .8 * n2))
    ch = [(w * Ld).sum(0) / np.maximum(alpha, 1e-4) for Ld in lights]
    temperature = (w * np.clip(temp, 0, 1)).sum(0) / np.maximum(alpha, 1e-4)
    out = np.stack(ch + [alpha, temperature], -1)[::-1]   # image rows top-down
    return out


FRAMES, GRID, PX = 64, 8, 192
A = np.zeros((GRID * PX, GRID * PX, 4)); B = np.zeros_like(A)
for f in range(FRAMES):
    img = render_puff(f / FRAMES)
    img = ndimage.zoom(img, (PX / N, PX / N, 1), order=1)
    img[..., :4] *= 1  # lighting channels
    i, j = f // GRID, f % GRID
    A[i * PX:(i + 1) * PX, j * PX:(j + 1) * PX] = img[..., 0:4]
    B[i * PX:(i + 1) * PX, j * PX:(j + 1) * PX, 0] = img[..., 4]
    B[i * PX:(i + 1) * PX, j * PX:(j + 1) * PX, 1] = img[..., 5]
    B[i * PX:(i + 1) * PX, j * PX:(j + 1) * PX, 2] = img[..., 6]
    B[i * PX:(i + 1) * PX, j * PX:(j + 1) * PX, 3] = img[..., 7]
    print('smoke frame', f, flush=True) if f % 8 == 0 else None
# light channels are meaningless where there is no smoke: fill them so filtering at the rim stays clean
mask = B[..., 2:3] > .01
A = np.where(mask, A, ndimage.uniform_filter(A, (9, 9, 1)))
save = lambda a, name: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA').save(OUT / name)
save(A, 'fx-smoke6a.png'); save(B, 'fx-smoke6b.png')

# ---------------------------------------------------------------- flames
FN, FH = 40, 80
fx, fy, fz = np.linspace(-1, 1, FN), np.linspace(0, 2, FH), np.linspace(-1, 1, FN)
FZ, FY, FX = np.meshgrid(fz, fy, fx, indexing='ij')
FF, FPX, FPY = 32, 64, 128
flames = np.zeros((4 * FPY, 8 * FPX, 4))
for f in range(FF):
    t = f / FF
    # noise rises through the flame; one full noise period per loop keeps it seamless
    n1 = noise_at(FZ, FY - t * 2, FX, .5, (0, 0, 0))
    n2 = noise_at(FZ, FY - t * 4, FX, 1.1, (.4, 0, .2))
    n3 = noise_at(FZ, FY - t * 2, FX, .3, (.7, .1, .5))
    sway = (n3 - .5) * .55 * FY
    rad = np.sqrt((FX - sway) ** 2 + (FZ - sway * .6) ** 2)
    width = .42 * np.clip(1 - FY / 2.0, 0, 1) ** 1.1 + .04
    tongue = (n1 - .5) * 1.5 + (n2 - .5) * .9
    sdf = rad - width - tongue * (.18 + .45 * FY / 2)
    dens = np.clip(.5 - sdf / .06, 0, 1) * (FY < 1.95)
    # tongues tear off into separate licks towards the top
    dens *= np.clip((n2 + n1 * .5 - .35 - FY * .32) * 4, 0, 1)
    temp = np.clip(1 - FY / 1.7 - rad * .6 + (n2 - .5) * .5, 0, 1)
    k = 5.0
    Tv = transmit(dens, 0, True, k)
    w = Tv * (1 - np.exp(-k * dens * (2 / FN)))
    alpha = w.sum(0)
    em = (w * temp ** 1.5).sum(0)
    tm = (w * temp).sum(0) / np.maximum(alpha, 1e-4)
    img = np.stack([em, alpha, tm, alpha], -1)[::-1]
    img = ndimage.zoom(img, (FPY / FH, FPX / FN, 1), order=1)
    i, j = f // 8, f % 8
    flames[i * FPY:(i + 1) * FPY, j * FPX:(j + 1) * FPX] = img
save(flames, 'fx-flames.png')
print('wrote', OUT / 'fx-smoke6a.png', OUT / 'fx-smoke6b.png', OUT / 'fx-flames.png')
