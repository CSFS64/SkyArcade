"""Gable murals for the panel blocks: four original designs in Ukrainian folk styles, painted as one atlas
(four columns, 512 x 2048 each) at public/assets/surfaces/murals.jpg. Weathering is added in the shader.

  1. Petrykivka-style viburnum (kalyna): a curving stem of brush-stroke flowers, leaves and berry clusters
  2. Sunflowers under a big sun, swallows, a field at the foot
  3. Embroidery bands: cross-stitch rosettes and borders, red and black on linen
  4. Tree of life: a symmetric tree with flowers and two birds on an ochre ground

  python3 scripts/murals.py
"""
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 2                      # supersampling
CW, CH = 512 * S, 2048 * S
OUT = Path(__file__).resolve().parent.parent / 'public' / 'assets' / 'surfaces' / 'murals.jpg'


def gradient(c0, c1, w=CW, h=CH):
    t = np.linspace(0, 1, h)[:, None, None]
    a = np.array(c0, np.float32)[None, None] * (1 - t) + np.array(c1, np.float32)[None, None] * t
    return Image.fromarray(np.repeat(a, w, 1).astype(np.uint8))


def teardrop(d, cx, cy, r, ang, length, fill):
    """Brush-stroke petal: a round head of radius r with a tip `length` away in direction ang."""
    tip = (cx + math.cos(ang) * length, cy + math.sin(ang) * length)
    pts = [tip]
    for i in range(25):
        a = ang + math.pi / 2 + math.pi * i / 24
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    d.polygon(pts, fill=fill)


def flower(d, cx, cy, R, cols, petals=9, rot=0.):
    for k, (scale, col) in enumerate(zip((1, .72, .45), cols)):
        for i in range(petals):
            a = rot + i * 2 * math.pi / petals + k * .3
            hx, hy = cx + math.cos(a) * R * scale * .95, cy + math.sin(a) * R * scale * .95
            teardrop(d, hx, hy, R * scale * .32, a + math.pi, R * scale * .9, col)
    d.ellipse((cx - R * .22, cy - R * .22, cx + R * .22, cy + R * .22), fill=cols[-1])
    for i in range(8):
        a = i * 2 * math.pi / 8
        d.ellipse((cx + math.cos(a) * R * .12 - R * .03, cy + math.sin(a) * R * .12 - R * .03, cx + math.cos(a) * R * .12 + R * .03, cy + math.sin(a) * R * .12 + R * .03), fill=(250, 235, 180))


def berries(d, cx, cy, R, rng):
    for i in range(14):
        a, r = rng.uniform(0, 6.28), R * math.sqrt(rng.random())
        x, y, s = cx + math.cos(a) * r, cy + math.sin(a) * r, R * rng.uniform(.18, .26)
        d.ellipse((x - s, y - s, x + s, y + s), fill=(190, 28, 32))
        d.ellipse((x - s * .35 - s * .2, y - s * .5, x - s * .2 + s * .25, y - s * .05), fill=(240, 120, 110))


def petrykivka():
    rng = random.Random(5)
    im = gradient((24, 46, 92), (14, 28, 58))
    d = ImageDraw.Draw(im)
    pts = [(CW * (.5 + .1 * math.sin(t * 5.2)), CH * (1.02 - t * 1.04)) for t in np.linspace(0, 1, 200)]
    d.line(pts, fill=(52, 120, 64), width=int(16 * S))
    for i, t in enumerate(np.linspace(.06, .96, 26)):
        x, y = pts[int(t * 199)]
        side = 1 if i % 2 else -1
        teardrop(d, x + side * 70 * S, y - 10 * S, 26 * S, math.pi if side > 0 else 0, 110 * S, (46, 128, 60) if i % 3 else (110, 160, 60))
    for k, t in enumerate((.12, .33, .55, .76, .93)):
        x, y = pts[int(t * 199)]
        R = (125 if k % 2 == 0 else 100) * S
        flower(d, x, y, R, [(205, 40, 38), (240, 140, 40), (250, 214, 90)], petals=8 + k % 3, rot=k * .4)
        bx = x + (1 if k % 2 else -1) * 110 * S
        berries(d, bx, y + 120 * S, 60 * S, rng)
    d.rectangle((14 * S, 14 * S, CW - 14 * S, CH - 14 * S), outline=(214, 170, 72), width=6 * S)
    return im


def sunflowers():
    rng = random.Random(9)
    im = gradient((92, 150, 205), (222, 232, 226))
    d = ImageDraw.Draw(im)
    cx, cy = CW * .62, CH * .16
    for i in range(24):
        a = i * 2 * math.pi / 24
        d.polygon([(cx + math.cos(a - .07) * 120 * S, cy + math.sin(a - .07) * 120 * S), (cx + math.cos(a) * 230 * S, cy + math.sin(a) * 230 * S), (cx + math.cos(a + .07) * 120 * S, cy + math.sin(a + .07) * 120 * S)], fill=(246, 196, 60))
    d.ellipse((cx - 115 * S, cy - 115 * S, cx + 115 * S, cy + 115 * S), fill=(248, 206, 70))
    for i in range(9):
        x, y = rng.uniform(.1, .9) * CW, rng.uniform(.25, .5) * CH
        s = rng.uniform(16, 30) * S
        d.line([(x - s, y - s * .35), (x - s * .2, y), (x, y - s * .1), (x + s * .2, y), (x + s, y - s * .35)], fill=(28, 30, 40), width=int(5 * S))
    # The big sunflower.
    hx, hy, R = CW * .45, CH * .58, 190 * S
    d.line([(hx, hy), (hx + 30 * S, CH * .82)], fill=(60, 110, 50), width=int(26 * S))
    for side in (-1, 1):
        teardrop(d, hx + side * 120 * S + 20 * S, CH * .7, 60 * S, math.pi if side > 0 else 0, 190 * S, (58, 120, 52))
    for i in range(26):
        a = i * 2 * math.pi / 26
        teardrop(d, hx + math.cos(a) * R * 1.15, hy + math.sin(a) * R * 1.15, R * .22, a + math.pi, R * .75, (240, 180, 40) if i % 2 else (250, 200, 60))
    d.ellipse((hx - R * .8, hy - R * .8, hx + R * .8, hy + R * .8), fill=(92, 58, 28))
    for i in range(420):
        a, r = i * 2.39996, R * .78 * math.sqrt(i / 420)
        s = 6 * S
        d.ellipse((hx + math.cos(a) * r - s, hy + math.sin(a) * r - s, hx + math.cos(a) * r + s, hy + math.sin(a) * r + s), fill=(60, 36, 18) if i % 2 else (120, 80, 36))
    # The field.
    d.rectangle((0, CH * .82, CW, CH), fill=(48, 92, 42))
    for row in range(6):
        y = CH * (.83 + row * .02)
        for i in range(10 + row * 2):
            x = (i + .5 * (row % 2)) * CW / (10 + row * 2)
            r = (10 + row * 3) * S
            d.ellipse((x - r, y - r, x + r, y + r), fill=(238, 182, 40))
            d.ellipse((x - r * .45, y - r * .45, x + r * .45, y + r * .45), fill=(90, 56, 26))
    return im


def embroidery():
    im = Image.new('RGB', (CW, CH), (226, 216, 194))
    d = ImageDraw.Draw(im)
    cell = 10 * S
    nx, ny = CW // cell, CH // cell
    RED, BLK = (172, 30, 36), (28, 26, 26)

    def stitch(i, j, col):
        x, y = i * cell, j * cell
        d.line([(x + 2, y + 2), (x + cell - 2, y + cell - 2)], fill=col, width=3 * S)
        d.line([(x + cell - 2, y + 2), (x + 2, y + cell - 2)], fill=col, width=3 * S)

    cx = nx // 2
    # Side borders: running diamonds.
    for j in range(ny):
        for i0 in (3, nx - 4):
            k = j % 8
            off = k if k < 4 else 8 - k
            stitch(i0 - off + 2, j, BLK)
            stitch(i0 + off - 2, j, RED)
    # Central column of eight-pointed rosettes with diamonds between.
    period = 34
    for j0 in range(6, ny - 6, period):
        cy = j0 + period // 2
        for i in range(-12, 13):
            for j in range(-12, 13):
                ai, aj = abs(i), abs(j)
                star = (ai + aj <= 12 and (ai <= 3 or aj <= 3 or abs(ai - aj) <= 2)) and ai + aj >= 2
                core = ai + aj <= 3
                if core: stitch(cx + i, cy + j, BLK)
                elif star: stitch(cx + i, cy + j, RED if (ai + aj) % 4 < 3 else BLK)
        for j in range(-3, 4):
            for i in range(-(3 - abs(j)), 4 - abs(j)):
                stitch(cx + i, j0 + j, BLK)
    return im


def tree_of_life():
    rng = random.Random(3)
    im = gradient((226, 176, 70), (204, 140, 48))
    d = ImageDraw.Draw(im)
    cx = CW / 2
    d.polygon([(cx - 130 * S, CH * .88), (cx + 130 * S, CH * .88), (cx + 90 * S, CH * .97), (cx - 90 * S, CH * .97)], fill=(36, 70, 132))
    d.ellipse((cx - 150 * S, CH * .86, cx + 150 * S, CH * .9), fill=(46, 88, 150))
    for i in range(9): d.ellipse((cx - 100 * S + i * 25 * S - 7 * S, CH * .92 - 7 * S, cx - 100 * S + i * 25 * S + 7 * S, CH * .92 + 7 * S), fill=(236, 220, 180))
    d.line([(cx, CH * .87), (cx, CH * .12)], fill=(94, 54, 30), width=int(30 * S))
    for k, t in enumerate(np.linspace(.8, .2, 7)):
        y = CH * t
        for side in (-1, 1):
            pts = [(cx + side * 210 * S * math.sin(a) ** .8, y - 160 * S * (1 - math.cos(a)) * .6) for a in np.linspace(0, 1.6, 30)]
            d.line(pts, fill=(94, 54, 30), width=int(12 * S))
            ex, ey = pts[-1]
            if k % 2: flower(d, ex, ey - 20 * S, 70 * S, [(190, 34, 36), (236, 108, 44), (250, 220, 120)], petals=7, rot=k)
            else: berries(d, ex, ey, 46 * S, rng)
            for q in (8, 16, 24):
                px, py = pts[q]
                teardrop(d, px, py - 26 * S, 18 * S, -math.pi / 2 + side * .7, 70 * S, (44, 110, 58))
    flower(d, cx, CH * .1, 120 * S, [(190, 34, 36), (236, 108, 44), (250, 220, 120)], petals=10)
    d.rectangle((14 * S, 14 * S, CW - 14 * S, CH - 14 * S), outline=(120, 40, 30), width=6 * S)
    return im


cols = [petrykivka(), sunflowers(), embroidery(), tree_of_life()]
atlas = Image.new('RGB', (CW * 4, CH))
for i, c in enumerate(cols): atlas.paste(c, (i * CW, 0))
atlas = atlas.resize((2048, 2048), Image.LANCZOS).filter(ImageFilter.GaussianBlur(.6))
atlas.save(OUT, quality=88)
print('wrote', OUT)
