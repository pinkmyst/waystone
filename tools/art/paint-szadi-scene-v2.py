"""Waystone art test v2: the same real patch of land, beautified with Szadi's brighter Fantasy Lands set.
Ground: olive forest floor as the base, sunny meadow grass laid over it with ragged overlay edges (8-neighbour blob).
Details: round Fantasy Lands trees (mostly green, a few autumn/blossom), flowers, bushes, stumps, rocks,
props by the houses, edge shrubs, and a light warm colour grade."""
import json, sys, random
from PIL import Image, ImageEnhance, ImageFilter
import numpy as np

A = sys.argv[1]
S = json.load(open("/tmp/scene.json"))
W, H, T = S["W"], S["H"], 32
grid = S["grid"]
rnd = random.Random(11)

def sheet(p): return Image.open(f"{A}/{p}").convert("RGBA")
fl = sheet("FLSET1/_PNG/FLSET1_ground.png")
wet = sheet("RPGW_Wetland_v1.2/_PNG/MainLev.png")
def tile(sh, x, y): return sh.crop((x, y, x + T, y + T))

def overlay_set(bx, by):
    """Fantasy Lands overlay block at pixel origin (bx,by): 3x3 frame + inner corners around a hole at (4,1)."""
    t = lambda c, r: tile(fl, bx + c * T, by + r * T)
    full = [t(1, 1)]
    return {
        (0,0,0,1): [t(0,0)], (0,0,1,1): [t(1,0)], (0,0,1,0): [t(2,0)],
        (0,1,0,1): [t(0,1)], (1,0,1,0): [t(2,1)],
        (0,1,0,0): [t(0,2)], (1,1,0,0): [t(1,2)], (1,0,0,0): [t(2,2)],
        (1,1,1,0): [t(3,0)], (1,1,0,1): [t(5,0)], (1,0,1,1): [t(3,2)], (0,1,1,1): [t(5,2)],
        (1,1,1,1): full,
    }
def fills(bx, by, cols=7, tol=7):
    cand = []
    for r in range(7):
        for c in range(cols):
            tt = tile(fl, bx + c * T, by + r * T); a = np.array(tt)
            if a[:, :, 3].min() == 255: cand.append((a[:, :, :3].reshape(-1, 3).mean(0), a[:, :, :3].reshape(-1, 3).std(0).mean(), tt))
    med = np.median([m for m, _, _ in cand], axis=0); sd = np.median([d for _, d, _ in cand])
    return [tt for m, d, tt in cand if np.abs(m - med).max() < tol and d < sd * 1.25]

forest_floor = fills(0, 672)            # olive grass
meadow_fill = fills(256, 672)           # sunny grass
meadow_over = overlay_set(256, 448)     # sunny grass patch edges, transparent outside
dirt_over = overlay_set(512, 448)       # brown path edges
dirt_fill = fills(512, 672)

def wset(ox, oy):
    f = lambda c, r: tile(wet, (ox + c) * T, (oy + r) * T)
    m = {(0,0,0,1): [f(0,0)], (0,0,1,1): [f(1,0), f(2,0), f(3,0)], (0,0,1,0): [f(4,0)],
         (0,1,0,1): [f(0,1), f(0,2), f(0,3)], (1,0,1,0): [f(4,1), f(4,2), f(4,3)],
         (0,1,0,0): [f(0,4)], (1,1,0,0): [f(1,4), f(2,4), f(3,4)], (1,0,0,0): [f(4,4)]}
    return m
water_edge = wset(53, 25)
water_fill = [tile(wet, 55 * T, 41 * T), tile(wet, 56 * T, 37 * T)]

# Village plaza and roads (in meadow only)
V = [[False] * (W + 1) for _ in range(H + 1)]
for y in range(H + 1):
    for x in range(W + 1):
        if grid[y][x] != "L": continue
        if 37 <= x <= 58 and 15 <= y <= 19: V[y][x] = True
        if 17 <= y <= 18 and x >= 33: V[y][x] = True
        if 44 <= x <= 45 and y >= 19: V[y][x] = True

def blob(fn, x, y):
    g = lambda dx, dy: fn(min(W - 1, max(0, x + dx)), min(H - 1, max(0, y + dy)))
    n, s_, w, e = g(0, -1), g(0, 1), g(-1, 0), g(1, 0)
    if not n and not w: return (0, 0, 0, 1)
    if not n and not e: return (0, 0, 1, 0)
    if not s_ and not w: return (0, 1, 0, 0)
    if not s_ and not e: return (1, 0, 0, 0)
    if not n: return (0, 0, 1, 1)
    if not s_: return (1, 1, 0, 0)
    if not w: return (0, 1, 0, 1)
    if not e: return (1, 0, 1, 0)
    if not g(-1, -1): return (0, 1, 1, 1)
    if not g(1, -1): return (1, 0, 1, 1)
    if not g(-1, 1): return (1, 1, 0, 1)
    if not g(1, 1): return (1, 1, 1, 0)
    return (1, 1, 1, 1)

isL = lambda cx, cy: grid[cy][cx] == "L"
isW = lambda cx, cy: grid[cy][cx] == "W"
isV = lambda cx, cy: V[cy][cx]
img = Image.new("RGBA", (W * T, H * T))
for y in range(H):
    for x in range(W):
        img.alpha_composite(rnd.choice(forest_floor), (x * T, y * T))
        if isL(x, y):
            m = blob(isL, x, y)
            img.alpha_composite(rnd.choice(meadow_fill) if m == (1, 1, 1, 1) else meadow_over[m][0], (x * T, y * T))
        if isW(x, y):
            m = blob(isW, x, y)
            img.alpha_composite(rnd.choice(water_fill) if m not in water_edge else rnd.choice(water_edge[m]), (x * T, y * T))
        if isV(x, y):
            m = blob(isV, x, y)
            img.alpha_composite(rnd.choice(dirt_fill) if m == (1, 1, 1, 1) else dirt_over[m][0], (x * T, y * T))

# ---------- objects ----------
def components(sh, min_area=60, box=None):
    a = np.array(sh)[:, :, 3] > 0
    from collections import deque
    seen = np.zeros_like(a); out = []
    h, w = a.shape
    for sy in range(0, h, 2):
        for sx in range(0, w, 2):
            if a[sy, sx] and not seen[sy, sx]:
                q = deque([(sy, sx)]); seen[sy, sx] = 1; ys = [sy]; xs = [sx]
                while q:
                    cy, cx = q.popleft()
                    for ny in range(max(0, cy - 2), min(h, cy + 3)):
                        for nx in (cx - 2, cx, cx + 2):
                            if 0 <= nx < w and a[ny, nx] and not seen[ny, nx]:
                                seen[ny, nx] = 1; q.append((ny, nx)); ys.append(ny); xs.append(nx)
                b = (min(xs), min(ys), max(xs) + 2, max(ys) + 1)
                if (b[2] - b[0]) * (b[3] - b[1]) >= min_area: out.append(b)
    return out

objs = []
def place(im, tx, ty, foot=10):
    objs.append((ty * T, im, int(tx * T - im.width / 2), int(ty * T - im.height + foot)))

tb = sheet("FLSET1/_PNG/Anim/Trees/Tree_B_v1.png"); ta = sheet("FLSET1/_PNG/Anim/Trees/Tree_A_v1.png")
treeB = {k: tb.crop((0, r * 176, 160, r * 176 + 176)) for k, r in (("green", 0), ("orange", 2), ("pink", 4))}
treeA = {k: ta.crop((0, r * 128, 128, r * 128 + 128)) for k, r in (("green", 0), ("orange", 3), ("pink", 6))}
props = sheet("FLSET1/_PNG/FLSET1_ground_dec_props.png")
pb = components(props, 40)
def pick(fn): return [props.crop(b) for b in pb if fn(b)]
rocks = pick(lambda b: b[1] < 300 and (b[2] - b[0]) > 30)
flowers = pick(lambda b: b[1] > 700 and (b[2] - b[0]) < 20 and (b[3] - b[1]) < 20)
bushes = pick(lambda b: 760 < b[1] < 840 and 20 <= (b[2] - b[0]) <= 48)
flower_bushes = pick(lambda b: 830 < b[1] < 900 and (b[2] - b[0]) >= 20)
stumps = pick(lambda b: 760 < b[1] < 840 and (b[2] - b[0]) > 30 and (b[3] - b[1]) < 40) or bushes
sprouts = pick(lambda b: 300 < b[1] < 600 and b[0] > 300 and (b[2] - b[0]) < 24)

kept = []
for n in sorted(S["nodes"], key=lambda n: (n["y"], n["x"])):
    if n["kind"] != "tree": continue
    x = n["x"] + 0.5 + (n["size"] - 0.5) * 1.2; y = n["y"] + 0.5 + ((n["size"] * 7.3) % 1 - 0.5) * 1.2
    if not (-2 <= x <= W + 2 and 0 <= y <= H + 4): continue
    gx, gy = int(min(W, max(0, x))), int(min(H, max(0, y)))
    if V[gy][gx] or grid[gy][gx] == "W": continue
    forest = grid[gy][gx] == "D"
    gap = (2.6 + n["cover"] * 1.2) if forest else 7
    if any((x - kx) ** 2 + (y - ky) ** 2 < gap * gap for kx, ky in kept): continue
    kept.append((x, y))
    v = n["size"]
    colour = "orange" if (v * 13) % 1 < (0.06 if forest else 0.25) else "pink" if (v * 17) % 1 < (0.03 if forest else 0.2) else "green"
    im = treeB[colour] if (v * 5) % 1 < 0.55 else treeA[colour]
    place(im, x, y, foot=16)

# Forest floor life: stumps, rocks, bushes; meadow: flowers and flowering bushes.
for i in range(900):
    x, y = rnd.uniform(0, W), rnd.uniform(0, H)
    c = grid[int(y)][int(x)]
    if V[int(y)][int(x)] or c == "W": continue
    r = rnd.random()
    if c == "D":
        if r < 0.05 and stumps: place(rnd.choice(stumps), x, y, 4)
        elif r < 0.065 and rocks: place(rnd.choice(rocks[len(rocks) // 2:] or rocks), x, y, 6)
        elif r < 0.30 and bushes: place(rnd.choice(bushes), x, y, 4)
        elif r < 0.45 and sprouts: place(rnd.choice(sprouts), x, y, 2)
    else:
        if r < 0.40 and flowers: place(rnd.choice(flowers), x, y, 2)
        elif r < 0.43 and flower_bushes: place(rnd.choice(flower_bushes), x, y, 4)
        elif r < 0.50 and bushes: place(rnd.choice(bushes), x, y, 4)
# Shrubs along the forest edge soften the tile steps.
for y in range(H):
    for x in range(W):
        if grid[y][x] != "L" or V[y][x]: continue
        if any(0 <= x + dx < W and 0 <= y + dy < H and grid[y + dy][x + dx] == "D" for dx, dy in ((1,0),(-1,0),(0,1),(0,-1))):
            for _ in range(2):
                if bushes and rnd.random() < 0.85: place(rnd.choice(bushes), x + rnd.uniform(0, 1), y + rnd.uniform(0.3, 1), 4)

# Houses (Fantasy Lands), village props, warrior.
hs = sheet("FL_Houses/_PNG/FL_Houses_Houses.png")
hb = sorted(components(hs, 6000), key=lambda b: (b[1] // 200, b[0]))
houses = [hs.crop(b) for b in hb]
def row(ks, x, y):
    for k in ks:
        if k >= len(houses): continue
        w = houses[k].width / T; place(houses[k], x + w / 2, y, foot=6); x += w + 1.4
row([1, 9, 3], 38.5, 15.6)
row([12, 7], 40.5, 24.6)
dec = sheet("FL_Houses/_PNG/FL_Houses_decoratives.png")
db = [b for b in components(dec, 200) if (b[2] - b[0]) < 80 and (b[3] - b[1]) < 80]
for i, (px, py) in enumerate([(46.3, 16.9), (47.2, 17.0), (52.4, 16.8), (53.1, 17.0), (40.0, 19.3), (48.8, 19.4), (56.5, 19.3)]):
    if db: place(dec.crop(db[(i * 7) % len(db)]), px, py, 4)
war = sheet("FL_Warrior/_PNG/Warrior_idle.png").crop((0, 160, 80, 240))
place(war, 36.5, 18.6, foot=14)

MODERN = len(sys.argv) < 4 or sys.argv[3] != "flat"
WW, HH = W * T, H * T
from PIL import ImageChops
def blur(arr, r): return np.asarray(Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255
def smooth_noise(scale, seed):
    g = np.random.default_rng(seed).random((HH // scale + 3, WW // scale + 3)).astype(np.float32)
    im = Image.fromarray((g * 255).astype(np.uint8)).resize(((WW // scale + 3) * scale, (HH // scale + 3) * scale), Image.BICUBIC)
    return np.asarray(im.filter(ImageFilter.GaussianBlur(scale / 2))).astype(np.float32)[:HH, :WW] / 255

if MODERN:
    # 1) Soft cast shadows: every object's silhouette, sheared away from a low sun in the upper left.
    sh = Image.new("L", (WW, HH), 0)
    for _, im, lx, ty in objs:
        a = im.split()[3]
        hgt = im.height
        squash = a.resize((im.width, max(1, int(hgt * 0.45))))
        shear = squash.transform((im.width + hgt // 2, squash.height), Image.AFFINE, (1, -0.9, 0, 0, 1, 0), Image.BILINEAR)
        sh.paste(255, (lx + 6, ty + hgt - squash.height + 4), shear)
    shadow = blur(np.asarray(sh).astype(np.float32) / 255, 5) * 0.32
    g = np.asarray(img).astype(np.float32)
    g[:, :, :3] *= (1 - shadow[:, :, None]) * np.array([1, 1, 1.0]) + shadow[:, :, None] * np.array([0.08, 0.12, 0.28])
    img = Image.fromarray(np.clip(g, 0, 255).astype(np.uint8))

for _, im, lx, ty in sorted(objs, key=lambda o: o[0]):
    img.paste(im, (lx, ty), im)

rgb = np.asarray(img.convert("RGB")).astype(np.float32) / 255
if MODERN:
    forest = np.zeros((HH, WW), np.float32)
    for y in range(H):
        for x in range(W):
            if grid[y][x] == "D": forest[y * T:(y + 1) * T, x * T:(x + 1) * T] = 1
    canopy = blur(forest, 40)
    # 2) Under-canopy shade, cooler; 3) dappled sunlight breaking through.
    dapple = np.clip((smooth_noise(26, 3) - 0.58) * 6, 0, 1) * canopy
    rgb *= 1 - 0.18 * canopy[:, :, None] * np.array([1.0, 0.9, 0.7])
    rgb += dapple[:, :, None] * np.array([0.16, 0.13, 0.05])
    # 4) Drifting cloud shadows across everything.
    cloud = np.clip((smooth_noise(180, 9) - 0.55) * 3, 0, 1)
    rgb *= 1 - 0.14 * cloud[:, :, None] * np.array([1.0, 0.95, 0.85])
    # 5) Water: lighter near shore, sparkles.
    water = np.zeros((HH, WW), np.float32)
    for y in range(H):
        for x in range(W):
            if grid[y][x] == "W": water[y * T:(y + 1) * T, x * T:(x + 1) * T] = 1
    rng = np.random.default_rng(5)
    sp = np.zeros((HH, WW), np.float32); ys, xs = np.nonzero(water)
    for k in rng.choice(len(ys), size=min(len(ys), 260), replace=False) if len(ys) else []:
        sp[ys[k], max(0, xs[k] - 2):xs[k] + 3] = 1
    rgb += blur(sp, 0.8)[:, :, None] * np.array([0.7, 0.8, 0.85])
    # 6) Split tone: warm sun in highlights, teal in shadows; a little more colour.
    lum = rgb.mean(2, keepdims=True)
    rgb += (lum - 0.45) * np.array([0.10, 0.04, -0.08])
    grey = rgb.mean(2, keepdims=True); rgb = grey + (rgb - grey) * 1.0
    gmask = np.clip((rgb[:, :, 1] - np.maximum(rgb[:, :, 0], rgb[:, :, 2]) - 0.12) * 4, 0, 1)[:, :, None]
    rgb = rgb * (1 - 0.25 * gmask) + (rgb[:, :, [1, 1, 2]] * np.array([0.82, 0.93, 0.7])) * 0.25 * gmask
    # 7) Soft bloom on bright parts.
    bright = np.clip((rgb.max(2) - 0.72) * 3, 0, 1)
    bloom = np.stack([blur(bright * rgb[:, :, c], 10) for c in range(3)], 2)
    rgb = 1 - (1 - rgb) * (1 - bloom * 0.35)
    # 8) Sun shafts from the upper left, very faint; 9) gentle vignette.
    yy, xx = np.mgrid[0:HH, 0:WW].astype(np.float32)
    shafts = (np.sin((xx * 0.7 + yy) / 55) * 0.5 + 0.5) ** 6 * np.clip(1 - (xx + yy) / (WW + HH) * 1.4, 0, 1)
    rgb += shafts[:, :, None] * np.array([0.06, 0.05, 0.02])
    d = np.sqrt(((xx - WW / 2) / (WW / 2)) ** 2 + ((yy - HH / 2) / (HH / 2)) ** 2)
    rgb *= (1 - 0.22 * np.clip(d - 0.6, 0, 1) ** 1.5)[:, :, None]
Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(sys.argv[2])
print("trees", len(kept), "rocks", len(rocks), "flowers", len(flowers), "bushes", len(bushes), "flower bushes", len(flower_bushes), "stumps", len(stumps), "sprouts", len(sprouts), "house decor", len(db))
