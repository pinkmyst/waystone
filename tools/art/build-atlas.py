"""Waystone: cut the Szadi sprites the client uses into one atlas (PNG + JSON).
Usage: python tools/art/build-atlas.py <unpacked packs dir> <out dir>   (out dir normally art-packs/atlas, gitignored)
The packs dir holds the unpacked zips (FLSET1_v1.1/, FL_Houses_v1.0/, RPGW_Wetland_v1.2/, ...); folders are found by glob.
Licence: the output is still Szadi art. Never commit it; only private builds embed it."""
import json, sys, glob, os
from PIL import Image
import numpy as np
from scipy import ndimage

A, OUT = sys.argv[1], sys.argv[2]
T = 32
def find(pat):
    hits = sorted(glob.glob(os.path.join(A, "**", pat), recursive=True))
    if not hits: sys.exit(f"missing {pat} under {A}")
    return Image.open(hits[0]).convert("RGBA")

fl = find("FLSET1_ground.png"); wet = find("MainLev.png")
frames, groups = {}, {}
def add(group, im):
    name = f"{group}#{len(groups.setdefault(group, []))}"
    frames[name] = im; groups[group].append(name)
tile = lambda sh, x, y: sh.crop((x, y, x + T, y + T))

# Ground: Fantasy Lands overlay blocks (3x3 frame + inner corners around a hole at (4,1)).
KEYS = {(0,0,0,1): (0,0), (0,0,1,1): (1,0), (0,0,1,0): (2,0), (0,1,0,1): (0,1), (1,0,1,0): (2,1),
        (0,1,0,0): (0,2), (1,1,0,0): (1,2), (1,0,0,0): (2,2), (1,1,1,0): (3,0), (1,1,0,1): (5,0), (1,0,1,1): (3,2), (0,1,1,1): (5,2)}
def overlay(name, bx, by):
    for k, (c, r) in KEYS.items(): add(f"{name}:{''.join(map(str, k))}", tile(fl, bx + c * T, by + r * T))
def fills(name, bx, by, tol=7):
    cand = []
    for r in range(7):
        for c in range(7):
            tt = tile(fl, bx + c * T, by + r * T); a = np.array(tt)
            if a[:, :, 3].min() == 255: cand.append((a[:, :, :3].reshape(-1, 3).mean(0), a[:, :, :3].reshape(-1, 3).std(0).mean(), tt))
    med = np.median([m for m, _, _ in cand], axis=0); sd = np.median([d for _, d, _ in cand])
    for m, d, tt in cand:
        if np.abs(m - med).max() < tol and d < sd * 1.25: add(name, tt)
fills("forest_floor", 0, 672); fills("meadow_fill", 256, 672); fills("dirt_fill", 512, 672)
overlay("meadow_over", 256, 448); overlay("dirt_over", 512, 448)
# Water: Wetland shore frame (water inside, grass outside) and clean water.
W5 = {(0,0,0,1): [(0,0)], (0,0,1,1): [(1,0),(2,0),(3,0)], (0,0,1,0): [(4,0)], (0,1,0,1): [(0,1),(0,2),(0,3)],
      (1,0,1,0): [(4,1),(4,2),(4,3)], (0,1,0,0): [(0,4)], (1,1,0,0): [(1,4),(2,4),(3,4)], (1,0,0,0): [(4,4)]}
for k, cells in W5.items():
    for c, r in cells: add(f"water_edge:{''.join(map(str, k))}", tile(wet, (53 + c) * T, (25 + r) * T))
add("water_fill", tile(wet, 55 * T, 41 * T)); add("water_fill", tile(wet, 56 * T, 37 * T))

# Trees: first wind frame of each colour row.
ta = find("Tree_A_v1.png"); tb = find("Tree_B_v1.png")
for k, r in (("green", 0), ("orange", 3), ("pink", 6)): add(f"treeA_{k}", ta.crop((0, r * 128, 128, r * 128 + 128)))
for k, r in (("green", 0), ("orange", 2), ("pink", 4)): add(f"treeB_{k}", tb.crop((0, r * 176, 160, r * 176 + 176)))

# Props: connected sprites, sorted into kinds by where they sit on the sheet.
def parts(sh, min_area, dil=2):
    a = np.array(sh)[:, :, 3] > 0
    lab, _ = ndimage.label(ndimage.binary_dilation(a, iterations=dil) if dil else a)
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab)):
        m = a[sl] & (lab[sl] == i + 1)
        if m.sum() < min_area: continue
        im = np.array(sh.crop((sl[1].start, sl[0].start, sl[1].stop, sl[0].stop))); im[:, :, 3] *= m
        out.append(((sl[1].start, sl[0].start, sl[1].stop, sl[0].stop), Image.fromarray(im)))
    return out
props = find("FLSET1_ground_dec_props.png")
for (x0, y0, x1, y1), im in parts(props, 30, 1):
    w, h = x1 - x0, y1 - y0
    if y1 < 330 and w < 80: add("rock", im)                       # brown rock clumps (big formations skipped)
    elif 300 < y0 < 600 and x0 > 300: add("sprout", im)           # tiny forest-floor sprouts
    elif 690 < y0 < 780 and w < 30: add("flower", im)             # small flower tufts
    elif 760 < y0 < 840 and x0 >= 250: add("stump", im)           # tree stumps
    elif 760 < y0 < 840 and w <= 64 and h < 50: add("bush", im)              # round bushes (yellow, green)
    elif 820 < y0 < 880 and h < 50: add("flower_bush", im)                   # red flowering bushes
# Houses: finished buildings, in the sheet's reading order (index = house number used by the client).
hs = find("FL_Houses_Houses.png")
for _, im in sorted(parts(hs, 6000), key=lambda p: (p[0][1] // 200, p[0][0])): add("house", im)
dec = find("FL_Houses_decoratives.png")
for (x0, y0, x1, y1), im in parts(dec, 200):
    if x1 - x0 < 80 and y1 - y0 < 80: add("house_decor", im)

# Shelf-pack into one sheet (1 px gaps so scaled draws don't bleed).
names = sorted(frames, key=lambda n: -frames[n].height)
WID, x, y, rowh, rects = 2048, 0, 0, 0, {}
for n in names:
    im = frames[n]
    if x + im.width > WID: x, y, rowh = 0, y + rowh + 1, 0
    rects[n] = [x, y, im.width, im.height]; x += im.width + 1; rowh = max(rowh, im.height)
sheet = Image.new("RGBA", (WID, y + rowh))
for n, (x, y, w, h) in rects.items(): sheet.paste(frames[n], (x, y))
os.makedirs(OUT, exist_ok=True)
sheet.save(os.path.join(OUT, "atlas.png"), optimize=True)
json.dump({"tile": T, "frames": rects, "groups": groups}, open(os.path.join(OUT, "atlas.json"), "w"))
print(sheet.size, {g: len(v) for g, v in groups.items() if ":" not in g}, "overlay keys", sum(":" in g for g in groups))
