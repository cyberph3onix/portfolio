"""Draws public/cat.png, the sprite sheet used by src/components/neko.tsx.

Run: uv run --with pillow --with numpy python scripts/make-cat-sprites.py
One row per animation, 57x36 px cells, cat facing right. The sleeping pose is
scripts/cat-reference.png scaled down, and the front-facing poses reuse its head.
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).parent
COLS = 12
K = .75  # poses are laid out on a 76x48 grid, then drawn at this scale
W, H, GROUND = 57, 36, 45
SHRINK = .62  # reference art to sprite size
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


def shrink(a, k=SHRINK):
    """Area-average down, then harden the edge so it is still pixel art."""
    im = Image.fromarray(a).convert("RGBa")
    im = im.resize((round(im.width * k), round(im.height * k)), Image.Resampling.HAMMING).convert("RGBA")
    a = np.asarray(im).copy()
    a[..., 3] = np.where(a[..., 3] > 120, 255, 0)
    solid = np.pad(a[..., 3] > 0, 1)
    inner = solid[:-2, 1:-1] & solid[2:, 1:-1] & solid[1:-1, :-2] & solid[1:-1, 2:]
    a[(a[..., 3] > 0) & ~inner] = (*OUT, 255)
    return a


HEADS = {k: shrink(make_head(k)) for k in ("open", "shut", "back")}

# Side-on head for walking and running: cats look where they are going.
PROFILE = """
..oo...oo....
.offo.offo...
.ofpfoofpfo..
.offfffffffo.
offffffffoeo.
offffffffoewo
offffffffwwwn
offfffwwwwwwo
.offfwwwwwwo.
..offtwwwoo..
...oooooo....
""".split()


def make_profile():
    key = dict(o=OUT, p=PINK, w=CREAM, t=TAN, n=PINK, e=(196, 208, 92))
    a = np.zeros((len(PROFILE), len(PROFILE[0]), 4), np.uint8)
    for y, row in enumerate(PROFILE):
        for x, k in enumerate(row):
            if k != ".":
                a[y, x] = (*key.get(k, FUR[NOISE[y, x // 2] % 6]), 255)
    return a


HEADS["side"] = make_profile()
# Eyes turn to mush when averaged down, so redraw them.
for ex, ey in ((2, 8), (8, 9)):
    for y, row in enumerate(("oooo", "epoe", "epoe")):
        for x, k in enumerate(row):
            HEADS["open"][ey + y, ex + x] = (*dict(o=OUT, p=OUT, e=(196, 208, 92))[k], 255)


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

    def limb(self, pts, r, r2=None, colours=FUR, sock=None, outline=True):
        """Tapered polyline; `sock` is the fraction from which it is white."""
        mask, white = np.zeros((H, W), bool), np.zeros((H, W), bool)
        pts = [(x * K, y * K) for x, y in pts]
        n = len(pts) - 1
        radii = r if isinstance(r, list) else [r + (r2 - r) * i / n for i in range(n + 1)]
        radii = [max(.75, q * K) for q in radii]
        for i, ((ax, ay), (bx, by)) in enumerate(zip(pts, pts[1:])):
            L = (bx - ax) ** 2 + (by - ay) ** 2 or 1e-6
            t = np.clip(((XX - ax) * (bx - ax) + (YY - ay) * (by - ay)) / L, 0, 1)
            d = np.hypot(XX - ax - t * (bx - ax), YY - ay - t * (by - ay))
            hit = d <= radii[i] + (radii[i + 1] - radii[i]) * t
            mask |= hit
            if sock is not None:
                white |= hit & ((i + t) / n >= sock)
        mask[round((GROUND - 1) * K) + 1:] = False
        self.fill(mask, colours, white if sock is not None else None, outline)
        return mask

    def patch(self, pts, r):
        """White marking on fur that is already painted."""
        mask = np.zeros((H, W), bool)
        pts, r = [(x * K, y * K) for x, y in pts], r * K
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

    def head(self, cx, chin, kind="open"):
        im = HEADS[kind]
        self.paste(im, cx * K - im.shape[1] / 2, chin * K - im.shape[0])


def hind(c, hip, foot, far=False, lift=0):
    """Cats walk on their toes: knee points forward, hock points back."""
    fx, fy = foot
    hock = (fx - 2.8 - lift * .3, fy - 5 + lift * .1)
    knee = ((hip[0] + hock[0]) / 2 + 3.2, (hip[1] + hock[1]) / 2 + .4)
    c.limb([hip, knee, hock, foot, (fx + 1.4, fy)], [3, 2.2, 1.2, 1, 1] if far else [3.8, 2.6, 1.3, 1.1, 1.1],
           colours=FAR if far else FUR, sock=.62)


def fore(c, sh, foot, far=False, lift=0):
    """Elbow points back, and the wrist folds as the paw lifts."""
    fx, fy = foot
    wrist = (fx + lift * .4, fy - 3)
    elbow = ((sh[0] + wrist[0]) / 2 - 1.8, (sh[1] + wrist[1]) / 2)
    c.limb([sh, elbow, wrist, foot, (fx + 1.4, fy)], [2.4, 1.6, 1.1, 1, 1] if far else [3, 2, 1.2, 1.1, 1.1],
           colours=FAR if far else FUR, sock=.5)


def step(t, duty, reach, height):
    """Paw path: planted and sliding back for `duty`, then swung forward."""
    t %= 1
    if t < duty:
        return reach * (1 - 2 * t / duty), 0
    s = (t - duty) / (1 - duty)
    return -reach * math.cos(math.pi * s), height * math.sin(math.pi * s)


def tail(c, base, angles, length=3.6):
    """Chain of short segments; angles in degrees, 0 is straight back."""
    pts = [base]
    for a in angles:
        x, y = pts[-1]
        pts.append((x - length * math.cos(math.radians(a)), y - length * math.sin(math.radians(a))))
    c.limb(pts, 1.7, 1.2)


def walk(t):
    c = Cell()
    bob = .5 * math.sin(2 * TAU * t)
    foot = GROUND - 1
    hip, sh = (23, 29.5 + bob), (43, 29.5 - bob)
    # Lateral sequence, a quarter cycle apart: hind, fore, other hind, other fore.
    p = {k: step(t - o, .64, 5.5, 3.4) for k, o in dict(nh=0, nf=.25, fh=.5, ff=.75).items()}
    at = lambda base, q: (base + q[0], foot - q[1])
    hind(c, hip, at(23.5, p["fh"]), True, p["fh"][1])
    fore(c, sh, at(44, p["ff"]), True, p["ff"][1])
    s = math.sin(TAU * t)
    tail(c, (20, 27.5 + bob), [10, 25, 55, 80 + 6 * s, 100 + 12 * s, 120 + 16 * s])
    # Shoulder blades rise and fall as each foreleg takes the weight.
    c.limb([hip, (33, 30), sh, (49, 24.5)], [4.6, 4.3, 4.9, 3.4])
    c.patch([(29, 35), (40, 35), (48, 31)], 1.7)
    hind(c, hip, at(23.5, p["nh"]), False, p["nh"][1])
    fore(c, sh, at(44, p["nf"]), False, p["nf"][1])
    c.head(52.5, 27.5 + .7 * math.sin(2 * TAU * t - .6), "side")
    return c


def keyed(values, t):
    """Smooth looping interpolation (Catmull-Rom) through evenly spaced keys."""
    n = len(values)
    i, f = int(t % 1 * n), t % 1 * n % 1
    a, b, c, d = (values[(i + k) % n] for k in (-1, 0, 1, 2))
    return b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))


# One gallop stride in eight keys. Joint angles are degrees from straight down,
# positive forwards. 0 hind feet land, 2 push off, 3 full stretch in the air,
# 4 forefeet land, 6 push off, 7 gathered in the air with the legs crossed.
HIND = [[70, 50, -5, -35, -15, 30, 75, 85],          # thigh
        [5, -45, -50, -65, -80, -75, -45, -10],      # shin
        [35, 5, -35, -75, -100, -60, -10, 35]]       # hock to paw
FORE = [[-40, -15, 20, 40, 20, -20, -45, -50],       # upper arm
        [30, 70, 85, 75, 45, 5, -30, -30],           # forearm
        [-60, -20, 40, 60, 40, 0, -35, -100]]        # wrist to paw
HIP_HEIGHT = [16, 17, 18, 19, 19.5, 20, 19.5, 18]
SHOULDER_HEIGHT = [19, 20, 20, 18.5, 15.5, 17.5, 16, 18]
LENGTH = [17, 21, 25, 27, 26, 22, 18, 16]            # hip to shoulder
ARCH = [4, 1.5, -.5, -1.5, -1, 1.5, 4.5, 5.5]        # how far the back humps


def gallop(t):
    c = Cell()
    foot = GROUND - 1
    length = keyed(LENGTH, t)
    hip = (35 - length / 2, foot - keyed(HIP_HEIGHT, t))
    sh = (35 + length / 2, foot - keyed(SHOULDER_HEIGHT, t))

    def leg(root, table, bones, u, far, radii, sock):
        pts = [root]
        for angles, bone in zip(table, bones):
            a = math.radians(keyed(angles, u))
            pts.append((pts[-1][0] + bone * math.sin(a), min(foot, pts[-1][1] + bone * math.cos(a))))
        toe = math.radians(min(90, keyed(table[2], u) + 60))
        pts.append((pts[-1][0] + 1.5 * math.sin(toe), min(foot, pts[-1][1] + 1.5 * math.cos(toe))))
        c.limb(pts, [q * (.8 if far else 1) for q in radii], colours=FAR if far else FUR, sock=sock)

    back, front = (8, 8, 6), (6, 8, 4)
    thick, thin = [4, 2.7, 1.4, 1.2, 1.2], [3.1, 2.1, 1.3, 1.2, 1.2]
    leg(hip, HIND, back, t - .07, True, thick, .62)
    leg(sh, FORE, front, t + .09, True, thin, .55)
    # The tail streams behind and whips opposite to the spine.
    lash = math.cos(TAU * (t - .8))
    tail(c, (hip[0] - 2.5, hip[1] - 2.5), [8 + 14 * lash, 6 + 8 * lash, 4 - 4 * lash, 8 - 14 * lash, 14 - 20 * lash])
    arch = keyed(ARCH, t)
    mid = lambda k: (hip[0] + (sh[0] - hip[0]) * k, hip[1] + (sh[1] - hip[1]) * k)
    a, b = mid(.33), mid(.68)
    # Head stays nearly level while the body rises and falls beneath it.
    face = (sh[0] + 9.5, foot - 21.5 - .35 * (keyed(SHOULDER_HEIGHT, t) - 18))
    c.limb([hip, (a[0], a[1] - arch), (b[0], b[1] - arch * .8), sh, (sh[0] + 5, face[1] + 1)],
           [4.5, 3.9, 4.3, 4.7, 3.4])
    c.patch([(b[0] - 2, b[1] + 5 - arch * .8), (sh[0], sh[1] + 4.6), (sh[0] + 5, sh[1] - .5)], 1.6)
    leg(hip, HIND, back, t, False, thick, .62)
    leg(sh, FORE, front, t, False, thin, .55)
    c.head(face[0], face[1] + 5.5, "side")
    return c


def sitting(flick):
    c = Cell()
    f = GROUND - 1
    tip = [(9, f - .6), (7.5, f - 3), (8, f - 6)][flick]
    c.limb([(20, f - 1), (13, f - .6), tip], 1.9, 1.5)
    c.limb([(24, 37), (28, 31), (34, 25)], 7.4, 5.2)
    c.limb([(37.5, 29), (38.4, 37), (38.4, f), (40, f)], 2.6, 1.4, FAR, .45)
    return c, f


def haunch(c, f):
    c.limb([(24, 38.4), (25.5, 38.4)], 6, 6)
    c.limb([(26, f - .4), (32, f - .2)], 1.6, 1.5, FUR, 0)


def sit(flick=0, kind="open"):
    c, f = sitting(flick)
    c.patch([(38, 25), (36, 32)], 3)
    haunch(c, f)
    c.limb([(34, 29), (34.4, 37), (34.4, f), (36, f)], 2.8, 1.5, FUR, .4)
    c.head(37, 25, kind)
    return c


def groom(i):
    """Sitting, one forepaw raised to the mouth, head dipping to lick it."""
    c, f = sitting(0)
    dip = [0, 1, 2, 1][i]
    c.patch([(38, 25), (36, 32)], 3)
    haunch(c, f)
    c.head(37, 25 + dip, "shut")
    c.limb([(36, 33), (41.5, 33), (41.4, 25.6)], 2.3, 1.7, FUR, .45)
    if dip:
        c.a[round((23 + dip) * K), 28:30] = (*PINK, 255)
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
    c.head(44, 40, "shut")
    return c


def vertical(i, back):
    """Bounding straight towards (or away from) the viewer."""
    c = Cell()
    up = [0, 1.4, 2.6, 1.4][i % 4]
    side = 1 if i < 4 else -1
    f, m, w = GROUND - 1 - up, 33, math.sin(TAU * i / 8) * 3
    if back:
        c.head(m, 31 - up, "back")
        for s in (-1, 1):
            c.limb([(m + s * 5, 36 - up), (m + s * 5, f - (3.4 if s == side else 0))], 3, 1.8, FUR, .62)
        c.limb([(m, 32 - up), (m, 37 - up)], 6.4, 7)
        c.limb([(m, 35 - up), (m + w * .5, 27 - up), (m + w, 19 - up), (m + w * 1.6, 13 - up)], 1.8, 1.5)
    else:
        c.limb([(m, 34 - up), (m + 7 + w * .5, 26 - up), (m + 9 + w, 17 - up), (m + 8 + w * 1.5, 11 - up)], 1.8, 1.4)
        for s in (-1, 1):
            c.limb([(m + s * 6, 38 - up), (m + s * 6.2, f)], 2.6, 1.7, FAR, .5)
        c.limb([(m, 31 - up), (m, 36 - up)], 6, 6.2)
        c.patch([(m, 33 - up), (m, 38 - up)], 3)
        for s in (-1, 1):
            c.limb([(m + s * 3, 36 - up), (m + s * 3, f - (4.4 if s == side else 0))], 2.2, 1.8, FUR, .4)
        c.head(m, 33 - up)
    return c


def sleep(breath):
    c = Cell()
    im = shrink(REF[:, ::-1])
    if breath:  # The back rises a pixel; the head and paws stay put.
        im = np.pad(im, ((1, 0), (0, 0), (0, 0)))
        im[:8, :17] = im[1:9, :17].copy()
    c.paste(im, 12, round((GROUND - 1) * K) + 2 - im.shape[0])
    return c


ROWS = [
    [walk(i / COLS) for i in range(COLS)],
    [gallop(i / COLS) for i in range(COLS)],
    [vertical(i, False) for i in range(8)],
    [vertical(i, True) for i in range(8)],
    [sit(0), sit(1), sit(2), sit(0, "shut")] + [groom(i) for i in range(4)],
    [sleep(0), sleep(1), stretch()],
]

if __name__ == "__main__":
    sheet = Image.new("RGBA", (W * COLS, H * len(ROWS)))
    for r, row in enumerate(ROWS):
        for i, cell in enumerate(row):
            sheet.paste(Image.fromarray(cell.a), (i * W, r * H))
    sheet.save(HERE.parent / "public" / "cat.png", optimize=True)
