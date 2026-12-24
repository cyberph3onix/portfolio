"""Draws public/cat.png, the sprite sheet used by src/components/neko.tsx.

Run: uv run --with pillow --with numpy python scripts/make-cat-sprites.py
One row per animation, 68x48 px cells, cat facing right. The sleeping pose is
scripts/cat-reference.png itself, and every other pose reuses its head.
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).parent
W, H, GROUND = 68, 48, 45
TAU = math.tau
OUT, PINK = (10, 9, 9), (222, 106, 100)
FUR = [(35, 32, 33), (31, 29, 30), (38, 35, 35), (44, 39, 37), (33, 30, 32), (28, 26, 28)]
FAR = [(25, 23, 25), (22, 21, 23), (28, 26, 27)]
CREAM, TAN = (252, 234, 220), (205, 184, 165)
YY, XX = np.mgrid[0:H, 0:W]
NOISE = np.random.default_rng(7).integers(0, 60, (H, W // 2 + 1))


def load_reference():
    im = Image.open(HERE / "cat-reference.png").convert("RGB")
    a = np.asarray(im).astype(int)
    # Background is whatever near-white can be reached from outside the outline.
    pad = np.pad(a.min(2) > 135, 1, constant_values=True)
    grey = np.pad(a.max(2) - a.min(2) < 12, 1, constant_values=True)
    open_, seen, todo = pad & grey, np.zeros_like(pad), [(0, 0)]
    while todo:
        y, x = todo.pop()
        if 0 <= y < pad.shape[0] and 0 <= x < pad.shape[1] and open_[y, x] and not seen[y, x]:
            seen[y, x] = True
            todo += [(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)]
    return np.dstack([a, np.where(seen[1:-1, 1:-1], 0, 255)]).astype(np.uint8)


REF = load_reference()


def make_head(eyes):
    """Cut the head out of the reference; mirrored so it faces right."""
    m = Image.new("L", (51, 32))
    ImageDraw.Draw(m).polygon([(0, 3), (4, 3), (7, 7), (12, 6), (17, 1), (20, 0), (22, 2), (23, 10), (24, 13),
                               (24, 17), (23, 20), (19, 22), (17, 24), (9, 24), (5, 22), (1, 20), (0, 10)], fill=255)
    h = REF.copy()
    h[..., 3] = np.minimum(h[..., 3], np.asarray(m))
    h = h[:25, :25]
    if eyes == "back":
        solid = h[..., 3] > 0
        for y, x in zip(*np.where(solid)):
            if h[y, x, :3].max() > 60:
                h[y, x, :3] = FUR[NOISE[y, x // 2] % 6]
    else:
        # The reference's cheeks run into its paws, so close the jaw line.
        for x, y in [(4, 22), (5, 23), (6, 23), (7, 24), (8, 24)]:
            h[y, x] = (*OUT, 255)
    if eyes == "open":
        iris, dark = (196, 208, 92), (150, 164, 60)
        for ex, ey in ((7, 15), (17, 14)):
            for y, row in enumerate([".oooo.", "oiipio", "owippo", "oiippo", "odppdo", ".oooo."]):
                for x, k in enumerate(row):
                    c = dict(o=OUT, i=iris, p=OUT, w=(255, 255, 255), d=dark).get(k)
                    if c:
                        h[ey - 1 + y, ex - 1 + x] = (*c, 255)
    return h[:, ::-1]


HEADS = {k: make_head(k) for k in ("open", "shut", "back")}


class Cell:
    def __init__(self):
        self.a = np.zeros((H, W, 4), np.uint8)

    def fill(self, mask, colours, white=None, outline=True):
        """Paint a body part with a dark outline, like the reference."""
        if outline:
            ring = mask.copy()
            ring[1:] |= mask[:-1]; ring[:-1] |= mask[1:]
            ring[:, 1:] |= mask[:, :-1]; ring[:, :-1] |= mask[:, 1:]
            self.a[ring & ~mask] = (*OUT, 255)
        pal = np.array(colours)
        self.a[mask, :3] = pal[NOISE[YY, XX // 2] % len(pal)][mask]
        self.a[mask, 3] = 255
        if white is not None:
            w = mask & white
            below = np.zeros_like(w); below[:-1] = w[1:]
            self.a[w, :3] = CREAM
            self.a[w & ~below, :3] = TAN

    def limb(self, pts, r, r2, colours=FUR, sock=None, outline=True):
        """Tapered polyline; `sock` is the fraction from which it is white."""
        mask, white = np.zeros((H, W), bool), np.zeros((H, W), bool)
        n = len(pts) - 1
        for i, ((ax, ay), (bx, by)) in enumerate(zip(pts, pts[1:])):
            L = (bx - ax) ** 2 + (by - ay) ** 2 or 1e-6
            t = np.clip(((XX - ax) * (bx - ax) + (YY - ay) * (by - ay)) / L, 0, 1)
            d = np.hypot(XX - ax - t * (bx - ax), YY - ay - t * (by - ay))
            hit = d <= r + (r2 - r) * (i + t) / n
            mask |= hit
            if sock is not None:
                white |= hit & ((i + t) / n >= sock)
        mask[GROUND + 1:] = False
        self.fill(mask, colours, white if sock is not None else None, outline)
        return mask

    def patch(self, pts, r):
        """White marking on fur that is already painted."""
        mask = np.zeros((H, W), bool)
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            L = (bx - ax) ** 2 + (by - ay) ** 2 or 1e-6
            t = np.clip(((XX - ax) * (bx - ax) + (YY - ay) * (by - ay)) / L, 0, 1)
            mask |= np.hypot(XX - ax - t * (bx - ax), YY - ay - t * (by - ay)) <= r
        mask &= (self.a[..., 3] > 0) & (self.a[..., :3].min(2) > 20)
        self.fill(mask, FUR, mask, outline=False)

    def paste(self, im, x, y):
        x, y = round(x), round(y)
        for j, i in zip(*np.where(im[..., 3] > 0)):
            if 0 <= y + j < H and 0 <= x + i < W:
                self.a[y + j, x + i] = im[j, i]

    def head(self, x, y, kind="open"):
        self.paste(HEADS[kind], x, y)


def hind(c, hip, foot, far=False, lift=0):
    """Cats walk on their toes: knee points forward, hock points back."""
    fx, fy = foot
    hock = (fx - 2.6 - lift * .25, fy - 4.6 + lift * .1)
    knee = ((hip[0] + hock[0]) / 2 + 3, (hip[1] + hock[1]) / 2)
    c.limb([hip, knee, hock, foot, (fx + 1.6, fy)], 4 if not far else 3.2, 1.2, FAR if far else FUR, .52)


def fore(c, sh, foot, far=False, lift=0):
    """Elbow points back, and the wrist folds as the paw lifts."""
    fx, fy = foot
    wrist = (fx + lift * .3, fy - 3)
    elbow = ((sh[0] + wrist[0]) / 2 - 1.6, (sh[1] + wrist[1]) / 2)
    c.limb([sh, elbow, wrist, foot, (fx + 1.6, fy)], 2.9 if not far else 2.4, 1.3, FAR if far else FUR, .4)


def step(t, duty, reach, height):
    """Paw path: planted and sliding back for `duty`, then swung forward."""
    t %= 1
    if t < duty:
        return reach * (1 - 2 * t / duty), 0
    s = (t - duty) / (1 - duty)
    return -reach * math.cos(math.pi * s), height * math.sin(math.pi * s)


def walk(t):
    c = Cell()
    bob = .6 * math.sin(2 * TAU * t)
    foot = GROUND - 1
    hip, sh = (18, 33 + bob), (35, 33 - bob)
    # Lateral sequence, a quarter cycle apart: hind, fore, other hind, other fore.
    p = {k: step(t - o, .64, 5, 3.6) for k, o in dict(nh=0, nf=.25, fh=.5, ff=.75).items()}
    at = lambda base, q: (base + q[0], foot - q[1])
    hind(c, hip, at(18.5, p["fh"]), True, p["fh"][1])
    fore(c, sh, at(36.5, p["ff"]), True, p["ff"][1])
    s = math.sin(TAU * t)
    c.limb([(14, 30), (9, 28), (6, 23), (6 + s, 17), (8.5 + s * 1.6, 13)], 1.9, 1.5)
    c.limb([(18, 31.5 + bob), (27, 32), (36, 31 - bob)], 5.6, 5.4)
    c.patch([(24, 38), (34, 38), (41, 34)], 2.4)
    hind(c, hip, at(18.5, p["nh"]), False, p["nh"][1])
    fore(c, sh, at(36.5, p["nf"]), False, p["nf"][1])
    c.head(33, 9 + (math.sin(2 * TAU * t) > .3))
    return c


def gallop(t):
    c = Cell()
    # +1 gathered (back arched, legs crossed under), -1 fully stretched.
    g = math.cos(TAU * (t - .86))
    air = max(0, math.cos(2 * TAU * (t - .86)))
    foot = GROUND - 1
    y = 32.5 - air * 2.4
    hip, sh = (21 + 2.6 * g, y + .5 + .8 * g), (39 - 1.6 * g, y + .3 - .4 * g)
    p = {k: step(t - o, .27, 10, 6) for k, o in dict(nh=0, fh=.07, ff=.42, nf=.51).items()}
    at = lambda base, q: (base + q[0], foot - q[1] - (air * 2 if q[1] else 0))
    hind(c, hip, at(hip[0] + 1, p["fh"]), True, p["fh"][1])
    fore(c, sh, at(sh[0] + 1, p["ff"]), True, p["ff"][1])
    w = math.sin(TAU * (t - .2))
    hx, hy = hip[0] - 3, hip[1] - 3
    c.limb([(hx, hy), (hx - 5, hy - 1 + w), (hx - 9, hy - 2 + w * 2.2), (hx - 12, hy - 4 + w * 3)], 1.9, 1.5)
    c.limb([(hip[0], hip[1] - 1), ((hip[0] + sh[0]) / 2, y - 2.6 * g), (sh[0], sh[1] - 1)], 5.2, 5.2)
    c.patch([(hip[0] + 6, y + 6 - 1.5 * g), (sh[0], y + 5.4), (sh[0] + 6, y + 1)], 2.2)
    hind(c, hip, at(hip[0] + 1, p["nh"]), False, p["nh"][1])
    fore(c, sh, at(sh[0] + 1, p["nf"]), False, p["nf"][1])
    c.head(sh[0] - 1, sh[1] - 23)
    return c


def sitting(tail):
    c = Cell()
    f = GROUND - 1
    tip = [(9, f - .6), (7.5, f - 3), (8, f - 6)][tail]
    c.limb([(20, f - 1), (13, f - .6), tip], 1.9, 1.5)
    c.limb([(24, 37), (28, 31), (34, 25)], 7.4, 5.2)
    c.limb([(37.5, 29), (38.4, 37), (38.4, f), (40, f)], 2.6, 1.4, FAR, .45)
    return c, f


def haunch(c, f):
    c.limb([(24, 38.4), (25.5, 38.4)], 6, 6)
    c.limb([(26, f - .4), (32, f - .2)], 1.6, 1.5, FUR, 0)


def sit(tail=0, kind="open"):
    c, f = sitting(tail)
    c.patch([(38, 25), (36, 32)], 3)
    haunch(c, f)
    c.limb([(34, 29), (34.4, 37), (34.4, f), (36, f)], 2.8, 1.5, FUR, .4)
    c.head(25, 3, kind)
    return c


def groom(i):
    """Sitting, one forepaw raised to the mouth, head dipping to lick it."""
    c, f = sitting(0)
    dip = [0, 1, 2, 1][i]
    c.patch([(38, 25), (36, 32)], 3)
    haunch(c, f)
    c.head(25, 4 + dip, "shut")
    c.limb([(36, 33), (41, 34.5), (42.4, 28.6)], 2.4, 1.9, FUR, .45)
    if dip:
        c.a[26 + dip, 38:40] = (*PINK, 255)
    return c


def stretch():
    """Front down, rear up: what cats do on waking."""
    c = Cell()
    f = GROUND - 1
    hind(c, (17, 31), (16, f), True)
    c.limb([(36, 38), (44, f - 1), (56, f - .5)], 2.4, 1.4, FAR, .4)
    c.limb([(13, 27), (9, 22), (9, 15), (12, 11)], 1.9, 1.5)
    c.limb([(18, 29), (26, 33), (35, 38)], 5.6, 4.6)
    hind(c, (18, 31), (19, f), False)
    c.limb([(35, 40), (44, f), (59, f)], 2.6, 1.5, FUR, .35)
    c.head(31, 17, "shut")
    return c


def vertical(i, back):
    """Bounding straight towards (or away from) the viewer."""
    c = Cell()
    up = [0, 1.4, 2.6, 1.4][i % 4]
    side = 1 if i < 4 else -1
    f, m, w = GROUND - 1 - up, 33, math.sin(TAU * i / 8) * 3
    if back:
        c.head(m - 12, 9 - up, "back")
        for s in (-1, 1):
            c.limb([(m + s * 5, 36 - up), (m + s * 5, f - (3.4 if s == side else 0))], 3, 1.8, FUR, .62)
        c.limb([(m, 32 - up), (m, 37 - up)], 6.4, 7)
        c.limb([(m, 35 - up), (m + w * .5, 27 - up), (m + w, 19 - up), (m + w * 1.6, 13 - up)], 1.8, 1.5)
    else:
        c.limb([(m, 34 - up), (m + 9 + w * .5, 26 - up), (m + 13 + w, 16 - up), (m + 12 + w * 1.5, 10 - up)], 1.8, 1.4)
        for s in (-1, 1):
            c.limb([(m + s * 6, 38 - up), (m + s * 6.2, f)], 2.6, 1.7, FAR, .5)
        c.limb([(m, 31 - up), (m, 36 - up)], 6, 6.2)
        c.patch([(m, 33 - up), (m, 38 - up)], 3)
        for s in (-1, 1):
            c.limb([(m + s * 3, 36 - up), (m + s * 3, f - (4.4 if s == side else 0))], 2.2, 1.8, FUR, .4)
        c.head(m - 12, 11 - up)
    return c


def sleep(breath):
    c = Cell()
    im = REF[:, ::-1].copy()
    if breath:  # The back rises a pixel; the head and paws stay put.
        im = np.pad(im, ((1, 0), (0, 0), (0, 0)))
        im[:14, :27] = im[1:15, :27].copy()
    c.paste(im, 8, GROUND + 1 - 32 - breath)
    return c


ROWS = [
    [walk(i / 8) for i in range(8)],
    [gallop(i / 8) for i in range(8)],
    [vertical(i, False) for i in range(8)],
    [vertical(i, True) for i in range(8)],
    [sit(0), sit(1), sit(2), sit(0, "shut")] + [groom(i) for i in range(4)],
    [sleep(0), sleep(1), stretch()],
]

if __name__ == "__main__":
    sheet = Image.new("RGBA", (W * 8, H * len(ROWS)))
    for r, row in enumerate(ROWS):
        for i, cell in enumerate(row):
            sheet.paste(Image.fromarray(cell.a), (i * W, r * H))
    sheet.save(HERE.parent / "public" / "cat.png", optimize=True)
