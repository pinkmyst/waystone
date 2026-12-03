"""Paints a patch of real Waystone land (from /tmp/scene.json) with Szadi art, as a style test.
Corner-based ("dual grid") autotiling: each drawn tile looks at the terrain at its 4 corners."""
import json, sys, random
from PIL import Image
import numpy as np

A = sys.argv[1]  # folder with unpacked packs
S = json.load(open("/tmp/scene.json"))
W, H, T = S["W"], S["H"], 32
grid = S["grid"]  # (H+1) rows of (W+1) chars: L light grass, D forest floor, W water
rnd = random.Random(7)

def sheet(p): return Image.open(f"{A}/{p}").convert("RGBA")
grass = sheet("RPGW_GrassLand_v2.01/MainLev2.0.png")
wet = sheet("RPGW_Wetland_v1.2/_PNG/MainLev.png")
def tile(sh, tx, ty): return sh.crop((tx * T, ty * T, tx * T + T, ty * T + T))

# A blend set: inner-corner 2x2 at (ox,oy), frame 5x5 at (ox, oy+fy). mask = (tl,tr,bl,br) True where INNER terrain.
def blend_set(sh, ox, oy, fy=2, inner_corners=True):
    f = lambda c, r: tile(sh, ox + c, oy + fy + r)
    m = {
        (0,0,0,1): [f(0,0)], (0,0,1,1): [f(1,0), f(2,0), f(3,0)], (0,0,1,0): [f(4,0)],
        (0,1,0,1): [f(0,1), f(0,2), f(0,3)], (1,0,1,0): [f(4,1), f(4,2), f(4,3)],
        (0,1,0,0): [f(0,4)], (1,1,0,0): [f(1,4), f(2,4), f(3,4)], (1,0,0,0): [f(4,4)],
        (1,1,1,1): [f(2,2), f(1,2), f(2,1), f(3,2), f(2,3)],
    }
    if inner_corners:
        ic = lambda c, r: tile(sh, ox + c, oy + r)
        m[(1,1,1,0)] = [ic(0,0)]; m[(1,1,0,1)] = [ic(1,0)]; m[(1,0,1,1)] = [ic(0,1)]; m[(0,1,1,1)] = [ic(1,1)]
    else:  # no inner corners in this set: use the full fill (small notch is lost)
        for k in [(1,1,1,0),(1,1,0,1),(1,0,1,1),(0,1,1,1)]: m[k] = m[(1,1,1,1)]
    m[(1,0,0,1)] = m[(1,1,1,1)]; m[(0,1,1,0)] = m[(1,1,1,1)]
    return m

forest_on_grass = blend_set(grass, 0, 30)           # set 0: dark forest floor inside, light grass outside
base = np.array(tile(grass, 7, 34))[:, :, :3].reshape(-1, 3).mean(0)
light_fill = [tile(grass, 7, 34)] * 6
for ty in range(21, 32):
    for tx in range(42, 63):
        t = tile(grass, tx, ty); a = np.array(t)
        if (a[:, :, 3] < 255).any(): continue
        if np.abs(a[:, :, :3].reshape(-1, 3).mean(0) - base).max() < 6: light_fill.append(t)
water_in_grass = blend_set(wet, 53, 25, fy=0, inner_corners=False)  # darker-grass shore around water
water_fill = [tile(wet, 55, 41), tile(wet, 56, 37), tile(wet, 55, 36)]
dirt_overlay = blend_set(grass, 20, 37)             # set 4 overlay: path dirt with grassy fringe, transparent outside

# Village: a dirt plaza and a road in the meadow part.
V = [[False] * (W + 1) for _ in range(H + 1)]
vx0, vx1, vy0, vy1 = 37, 58, 15, 23
for y in range(H + 1):
    for x in range(W + 1):
        if vx0 <= x <= vx1 and vy0 <= y <= vy1 - 4 and grid[y][x] == "L": V[y][x] = True   # plaza
        if 17 <= y <= 18 and x >= 33 and grid[y][x] == "L": V[y][x] = True                # road west-east
        if 44 <= x <= 45 and y >= vy1 - 4 and grid[y][x] == "L": V[y][x] = True            # road south

img = Image.new("RGBA", (W * T, H * T), (0, 0, 0, 255))
def blob(fn, x, y):
    """Which piece an INNER tile needs, from its 8 neighbours (outside the map counts as inner)."""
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
isD = lambda cx, cy: grid[cy][cx] in "DW"
isW = lambda cx, cy: grid[cy][cx] == "W"
isV = lambda cx, cy: V[cy][cx]
for y in range(H):
    for x in range(W):
        t = rnd.choice(forest_on_grass[blob(isD, x, y)]) if isD(x, y) else rnd.choice(light_fill)
        img.alpha_composite(t, (x * T, y * T))
        if isW(x, y): img.alpha_composite(rnd.choice(water_in_grass[blob(isW, x, y)]) if blob(isW, x, y) != (1,1,1,1) else rnd.choice(water_fill), (x * T, y * T))
        if isV(x, y): img.alpha_composite(rnd.choice(dirt_overlay[blob(isV, x, y)]), (x * T, y * T))

# ---- objects (drawn bottom-anchored, sorted by y) ----
def components(sh, min_area=200):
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
                    for ny in range(max(0, cy - 3), min(h, cy + 4)):
                        for nx in (cx - 3, cx, cx + 3):
                            if 0 <= nx < w and a[ny, nx] and not seen[ny, nx]:
                                seen[ny, nx] = 1; q.append((ny, nx)); ys.append(ny); xs.append(nx)
                x0, x1, y0, y1 = min(xs), max(xs) + 3, min(ys), max(ys) + 1
                if (x1 - x0) * (y1 - y0) >= min_area: out.append((x0, y0, x1, y1))
    return out

objs = []  # (base_y, image, left_x, top_y)
trees = [sheet("RPGW_AncientForest_v1.0/_PNG/anim/tree1.png").crop((0, 0, 160, 256)),
         sheet("RPGW_AncientForest_v1.0/_PNG/anim/tree2.png").crop((0, 0, 160, 288)),
         sheet("RPGW_AncientForest_v1.0/_PNG/anim/tree3.png").crop((0, 0, 160, 224))]
old_tree = sheet("RPGW_AncientForest_v1.0/_PNG/anim/old_tree1.png").crop((0, 0, 160, 256))
small_trees = [sheet(f"RPGW_GrassLand_v2.01/anim/tree{k}_ss.png").crop((0, 0, 160, 160)) for k in ("1A", "2A", "3A")]
def place(im, tx, ty, foot=18):
    objs.append((ty * T, im, int(tx * T - im.width / 2), int(ty * T - im.height + foot)))

kept = []
for n in sorted(S["nodes"], key=lambda n: (n["y"], n["x"])):
    if n["kind"] != "tree": continue
    x, y = n["x"] + 0.5 + (n["size"] - 0.5) * 0.9, n["y"] + 0.5 + ((n["size"] * 7.3) % 1 - 0.5) * 0.9
    if not (-2 <= x <= W + 2 and 0 <= y <= H + 5): continue
    gx, gy = int(min(W, max(0, x))), int(min(H, max(0, y)))
    if V[gy][gx] or grid[gy][gx] == "W": continue
    gap = 3.6 if grid[gy][gx] == "D" else 6
    if any((x - kx) ** 2 + (y - ky) ** 2 < gap * gap for kx, ky in kept): continue
    kept.append((x, y))
    if grid[gy][gx] == "D": im = old_tree if n["size"] > 0.93 else trees[int(n["size"] * 997) % len(trees)]
    else: im = trees[2]
    place(im, x, y, foot=20)

# Houses from Fantasy Lands, along the plaza.
hs = sheet("FL_Houses/_PNG/FL_Houses_Houses.png")
boxes = sorted(components(hs, 6000), key=lambda b: (b[1] // 200, b[0]))
houses = [hs.crop(b) for b in boxes]
def row(ks, x, y):
    for k in ks:
        if k >= len(houses): continue
        w = houses[k].width / T
        place(houses[k], x + w / 2, y, foot=6); x += w + 1.2
row([1, 9, 3], 38.5, 15.6)
row([12, 7], 40.5, 24.4)

# A few props near the houses (barrels, crates, a well) and the warrior on the road.
props = sheet("RPGW_DecorativeProps_v1.0/propsA.png")
pboxes = components(props, 300)
for i, (px, py) in enumerate([(45.2, 16.8), (46.0, 17.1), (52.0, 16.9), (39.5, 18.9), (47.5, 20.1)]):
    if i < len(pboxes): place(props.crop(pboxes[i * 3 % len(pboxes)]), px, py, foot=4)
war = sheet("FL_Warrior/_PNG/Warrior_idle.png").crop((0, 160, 80, 240))
place(war, 36.5, 18.6, foot=14)

# Wildflowers and small bushes on the meadow.
deco = sheet("RPGW_GrassLand_v2.01/decorative.png")
small = [deco.crop(b) for b in components(deco, 60) if (b[2] - b[0]) < 48 and (b[3] - b[1]) < 48]
small = [im for im in small if (lambda a: a[:, :, 1].mean() > a[:, :, 0].mean() + 8)(np.array(im)[np.array(im)[:, :, 3] > 0][None])] or small
for i in range(70):
    x, y = rnd.uniform(28, W), rnd.uniform(0, H)
    if grid[int(y)][int(x)] != "L" or V[int(y)][int(x)] or not small: continue
    place(rnd.choice(small), x, y, foot=2)

# Shrubs along the forest edge hide the tile-by-tile steps.
greens = [im for im in small if im.width >= 18] or small
for y in range(H):
    for x in range(W):
        if grid[y][x] != "L" or V[y][x]: continue
        near = any(0 <= x + dx < W and 0 <= y + dy < H and grid[y + dy][x + dx] == "D" for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)))
        if near:
            for k in range(2):
                if rnd.random() < 0.8: place(rnd.choice(greens), x + rnd.uniform(0.1, 0.9), y + rnd.uniform(0.2, 1.0), foot=4)

for _, im, lx, ty in sorted(objs, key=lambda o: o[0]):
    img.alpha_composite(im, (lx, ty)) if lx >= 0 and ty >= 0 else img.paste(im, (lx, ty), im)
img.convert("RGB").save(sys.argv[2])
print("houses found:", len(houses), "props:", len(pboxes), "small plants:", len(small), "trees drawn:", len(kept))
