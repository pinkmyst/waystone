"""Waystone: cut the Szadi sprites the client uses into an atlas (PNG pages + JSON).
Usage: python tools/art/build-atlas.py <unpacked packs dir> <out dir>   (out dir normally art-packs/atlas, gitignored)
The packs dir holds the unpacked zips (FLSET1_v1.1/, FL_Houses_v1.0/, RPGW_Wetland_v1.2/, RPGW_SnowyLands_v2.0/, ...);
folders are found by glob. Packs used: FLSET1_v1.1, FL_Houses_v1.0, RPGW_Wetland_v1.2, RPGW_SnowyLands_v2.0,
RPGW_Desert_v2.01, RPGW_Marshland_v2.0, RPGW_Mountains_v1.2, RPGW_StrangeLand_v1.0, RPGFW_Set3_v1.0.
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

frames, groups, feet = {}, {}, {}
def add(group, im):
    name = f"{group}#{len(groups.setdefault(group, []))}"
    frames[name] = im; groups[group].append(name)
tile = lambda sh, x, y: sh.crop((x, y, x + T, y + T))

# ---- Warming: RPG Worlds / Fantasy Worlds sheets are darker and cooler than Fantasy Lands. ----
def warm(im, bright=1.0, sat=1.0, mul=(1, 1, 1), lift=0):
    """Brightness, saturation, per-channel multiply and a small lift of the darks, alpha kept."""
    a = np.array(im).astype(np.float32); rgb = a[:, :, :3] / 255
    rgb = rgb * bright + lift * (1 - rgb)
    g = rgb.mean(2, keepdims=True); rgb = g + (rgb - g) * sat
    rgb = rgb * np.array(mul, np.float32)
    a[:, :, :3] = np.clip(rgb, 0, 1) * 255
    return Image.fromarray(a.astype(np.uint8))

# ---- Ground: every material = fill tiles + overlay edge tiles keyed by the 8-neighbour blob key (TL,TR,BL,BR). ----
C = 6  # corner probe size
def corner_key(t, ref, tol):
    """'1' where a corner is solid material (opaque and close to the material colour), '0' where transparent."""
    a = np.array(t).astype(np.float32); k = ""
    for ys, xs in ((slice(0, C), slice(0, C)), (slice(0, C), slice(T - C, T)), (slice(T - C, T), slice(0, C)), (slice(T - C, T), slice(T - C, T))):
        al = (a[ys, xs, 3] > 0).mean()
        if al < 0.25: k += "0"; continue
        px = a[ys, xs].reshape(-1, 4); px = px[px[:, 3] > 0, :3]
        if al < 0.7 or np.abs(px.mean(0) - ref).max() > tol: return None
        k += "1"
    return None if k in ("0000", "1001", "0110") else k

def fills(sh, rect, tol=7, norm=False):
    """Plain full tiles from a rect (tiles): opaque, near the median colour, not much busier than the median."""
    x0, y0, w, h = rect; cand = []
    for r in range(h):
        for c in range(w):
            tt = tile(sh, (x0 + c) * T, (y0 + r) * T); a = np.array(tt)
            if a[:, :, 3].min() == 255: cand.append((a[:, :, :3].reshape(-1, 3).mean(0), a[:, :, :3].reshape(-1, 3).std(0).mean(), tt))
    med = np.median([m for m, _, _ in cand], axis=0); sd = np.median([d for _, d, _ in cand])
    keep = [tt for m, d, tt in cand if np.abs(m - med).max() < tol and d < sd * 1.25]
    if norm:  # pull every tile to the same mean colour so the fill doesn't show a checkerboard
        cand = [(m, d, Image.fromarray(np.dstack([np.clip(np.array(tt)[:, :, :3].astype(np.float32) + (med - m), 0, 255).astype(np.uint8), np.array(tt)[:, :, 3]]))) for m, d, tt in cand]
        keep = [tt for m, d, tt in cand if d < sd * 1.25]
    return med, keep or [tt for _, _, tt in sorted(cand, key=lambda c: np.abs(c[0] - med).max())[:3]]

def material(name, sh, fill_rect, over_rect=None, tol=40, tint=None, base=None, norm=False):
    """Fill tiles + overlay edges. Full tiles inside the overlay blob match the edges best, so they are the fills
    when there are enough of them; otherwise plain tiles from fill_rect."""
    med, fl = fills(sh, fill_rect, norm=norm)
    inner, n = [], 0
    if over_rect:
        x0, y0, w, h = over_rect
        for r in range(h):
            for c in range(w):
                tt = tile(sh, (x0 + c) * T, (y0 + r) * T); k = corner_key(tt, med, tol)
                if k is None: continue
                if k == "1111":
                    if base or np.array(tt)[:, :, 3].min() == 255: inner.append(tt)
                    continue
                add(f"{name}_over:{k}", warm(tt, **tint) if tint else tt); n += 1
    for i, tt in enumerate(inner if len(inner) >= 3 else fl):
        tt = warm(tt, **tint) if tint else tt
        if base: under = frames[groups[base][i % len(groups[base])]].copy(); under.alpha_composite(tt); tt = under
        add(f"{name}_fill", tt)
    if not over_rect: return
    missing = [k for k in ("0001", "0011", "0010", "0101", "1010", "0100", "1100", "1000", "0111", "1011", "1101", "1110") if f"{name}_over:{k}" not in groups]
    print(f"  {name}: {len(fl)} fills, {n} edges", f"MISSING {missing}" if missing else "")

fl = find("FLSET1_ground.png")
# Fantasy Lands overlay blocks have a fixed layout (3x3 frame + inner corners around a hole at (4,1)); their ragged
# corners don't pass the corner probe, so they are cut by position.
KEYS = {"0001": (0,0), "0011": (1,0), "0010": (2,0), "0101": (0,1), "1010": (2,1), "0100": (0,2), "1100": (1,2), "1000": (2,2),
        "1110": (3,0), "1101": (5,0), "1011": (3,2), "0111": (5,2)}
def fl_overlay(name, bx, by):
    for k, (c, r) in KEYS.items(): add(f"{name}_over:{k}", tile(fl, bx + c * T, by + r * T))
for name, col in (("forest_floor", 0), ("meadow", 8), ("dirt", 16)):
    material(name, fl, (col, 21, 7, 7)); fl_overlay(name, col * T, 448)
WARM_RPGW = dict(bright=1.12, sat=1.05, mul=(1.05, 1.0, 0.92), lift=0.04)
snow = find("RPGW_SnowyLands_v2.0/MainLev2.0.png")
material("snow", snow, (6, 25, 3, 3), (0, 36, 10, 7), tint=dict(bright=1.04, sat=0.85, mul=(1.03, 1.02, 0.98)))
mtn = find("Mainlev_build.png")
material("tundra", mtn, (10, 52, 10, 7), (10, 45, 10, 7), tint=dict(bright=1.12, sat=0.5, mul=(0.97, 1.01, 1.05), lift=0.1))
material("heath", mtn, (0, 52, 10, 7), (0, 45, 10, 7), tint=dict(bright=1.12, sat=0.95, mul=(1.03, 1.0, 0.98), lift=0.04))
material("savanna", mtn, (0, 52, 10, 7), (0, 45, 10, 7), tint=dict(bright=1.15, sat=0.85, mul=(1.1, 1.03, 0.82), lift=0.05))
material("mountain", mtn, (20, 52, 10, 7), (20, 45, 10, 7), tint=dict(bright=1.08, sat=0.95, mul=(1.04, 1.0, 0.94), lift=0.03))
material("badlands", mtn, (32, 53, 6, 5), (30, 45, 10, 7), tint=dict(bright=1.18, sat=1.35, mul=(1.18, 0.95, 0.8), lift=0.04))
des = find("RPGW_Desert_v2.01/MainLev2.0.png")
material("sand", des, (1, 26, 3, 4), tint=dict(bright=1.06, sat=0.95, mul=(1.02, 1.0, 0.95)))
add("wash_fill", warm(tile(des, 7 * T, 41 * T), **WARM_RPGW)); add("wash_fill", warm(tile(des, 17 * T, 41 * T), **WARM_RPGW))
marsh = find("RPGW_Marshland_v2.0/MainLev2.0.png")
material("swamp", marsh, (6, 43, 3, 3), (0, 40, 10, 7), tint=dict(bright=1.15, sat=1.0, mul=(1.03, 1.03, 0.9), lift=0.05))
strange = find("RPGW_StrangeLand_v1.0/_PNG/MainLev.png")
material("fungal", strange, (6, 36, 3, 3), (0, 33, 10, 7), tint=dict(bright=1.3, sat=1.0, mul=(1.04, 0.94, 1.1), lift=0.07))
set3 = find("g_terrain1.png")
material("ash", set3, (12, 0, 4, 24), tint=dict(bright=1.05, sat=0.8, mul=(1.06, 1.0, 0.94)), norm=True)
material("lava_ground", set3, (16, 0, 4, 24), tint=dict(bright=1.0, sat=1.2, mul=(1.1, 0.98, 0.9)))
lava = find("lava_bright.png")
for y in range(0, lava.height, T):
    for x in range(0, lava.width, T): add("lava_fill", tile(lava, x, y))
# Materials without their own overlay edges get ragged edges cut from the mountain set's edge shapes (alpha only).
for name in ("sand", "wash", "ash", "lava"):
    fl_names = groups[f"{name}_fill"]
    for g in [g for g in list(groups) if g.startswith("mountain_over:")]:
        key = g.split(":")[1]
        for i, tmpl in enumerate(groups[g][:3]):
            im = frames[fl_names[(i * 5 + len(key)) % len(fl_names)]].copy(); im.putalpha(frames[tmpl].getchannel("A")); add(f"{name}_over:{key}", im)
# Water: Wetland shore set that is transparent on the land side, so the bank lies on whatever ground is next to it.
wet = find("RPGW_Wetland_v1.2/_PNG/MainLev.png")
material("water", wet, (55, 41, 1, 1), (40, 19, 7, 17), tol=30)
add("water_fill", tile(wet, 56 * T, 37 * T))
def leafy(name):
    a = np.array(frames[name]).astype(int); m = a[:, :, 3] > 0
    return ((a[:, :, 1] > a[:, :, 0] + 15) & (a[:, :, 1] > a[:, :, 2]) & m).mean() > 0.02
for g in [g for g in groups if g.startswith("water_over:")]:
    plain = [n for n in groups[g] if not leafy(n)]
    if plain: groups[g] = plain

# ---- Trees: wind frames. Every other frame of each sheet (the client plays them back and forth). ----
def tree_sheet(group, pat, fw, fh, frames_idx, tint=None, crop=None):
    sh = find(pat)
    if crop: sh = sh.crop(crop)
    cols = sh.width // fw
    for i in frames_idx:
        im = sh.crop(((i % cols) * fw, (i // cols) * fh, (i % cols) * fw + fw, (i // cols) * fh + fh))
        add(group, warm(im, **tint) if tint else im)
    a = np.array(frames[f"{group}#0"])[:, :, 3] > 0
    rows = np.where(a.any(1))[0]; feet[group] = int(fh - 1 - rows.max()) + 10
EVEN12, EVEN10 = list(range(0, 12, 2)), list(range(0, 10, 2))
for k, r in (("green", 0), ("orange", 3), ("pink", 6)): tree_sheet(f"treeA_{k}", "Tree_A_v1.png", 128, 128, EVEN12, crop=(0, r * 128, 512, r * 128 + 384))
for k, r in (("green", 0), ("orange", 2), ("pink", 4)): tree_sheet(f"treeB_{k}", "Tree_B_v1.png", 160, 176, EVEN12, crop=(0, r * 176, 960, r * 176 + 352))
feet["treeA_green"] = feet["treeB_green"] = 16  # hand-tuned in Stage 1
for k in ("orange", "pink"): feet[f"treeA_{k}"] = feet[f"treeB_{k}"] = 16
SNOWT = dict(bright=1.04, sat=0.9, mul=(1.02, 1.0, 0.97))
tree_sheet("pine_snow", "RPGW_SnowyLands_v2.0/anim/tree1.png", 96, 128, EVEN10, SNOWT)
tree_sheet("pine_small", "RPGW_SnowyLands_v2.0/anim/tree4.png", 64, 128, EVEN10, SNOWT)
tree_sheet("oak_mtn", "tree1A_.png", 128, 128, EVEN10, WARM_RPGW)
tree_sheet("olive_mtn", "tree2B_.png", 128, 160, EVEN10, WARM_RPGW)
tree_sheet("marsh_tree", "TreeMarsh01.png", 128, 128, EVEN10, dict(bright=1.15, sat=1.0, mul=(1.04, 1.0, 0.92), lift=0.05))
tree_sheet("palm", "RPGW_Desert_v2.01/animated/tree1a.png", 64, 96, EVEN10, WARM_RPGW)
MUSH = dict(bright=1.2, sat=1.1, mul=(1.05, 0.97, 1.05), lift=0.05)
tree_sheet("mushroom1", "Mushroom1A.png", 96, 160, EVEN10, MUSH)
tree_sheet("mushroom3", "Mushroom3A.png", 128, 160, EVEN10, MUSH)

# ---- Props: connected sprites. ----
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
# Small scatter props per biome (pebbles, tufts, shrubs): pieces 10..56 px from each pack's decorative sheet.
def scatter(group, pat, tint, lo=10, hi=56, keep=None):
    n = 0
    for (x0, y0, x1, y1), im in parts(find(pat), 60, 1):
        if lo <= x1 - x0 <= hi and lo <= y1 - y0 <= hi and y1 - y0 < 1.6 * (x1 - x0) and (keep is None or keep(x0, y0)): add(group, warm(im, **tint)); n += 1
    print(f"  {group}: {n}")
scatter("deco_snow", "RPGW_SnowyLands_v2.0/decorative.png", SNOWT)
scatter("deco_desert", "RPGW_Desert_v2.01/decorative1.png", WARM_RPGW)
scatter("deco_marsh", "RPGW_Marshland_v2.0/Decorative.png", dict(bright=1.15, sat=1.0, mul=(1.04, 1.0, 0.92), lift=0.05))
scatter("deco_mtn", "Decorative_props.png", WARM_RPGW, hi=40)
scatter("deco_fungal", "RPGW_StrangeLand_v1.0/_PNG/Decorative.png", MUSH)
scatter("deco_ash", "RPGFW_Set3_v1.0/_PNG/rocks.png", dict(bright=1.05, sat=0.9, mul=(1.05, 1.0, 0.95)))
# Houses: finished buildings, in the sheet's reading order (index = house number used by the client).
hs = find("FL_Houses_Houses.png")
for _, im in sorted(parts(hs, 6000), key=lambda p: (p[0][1] // 200, p[0][0])): add("house", im)
dec = find("FL_Houses_decoratives.png")
for (x0, y0, x1, y1), im in parts(dec, 200):
    if x1 - x0 < 80 and y1 - y0 < 80: add("house_decor", im)

# ---- Shelf-pack into 2048x2048 pages (1 px gaps so scaled draws don't bleed). Page 0 first gets the ground. ----
PW = PH = 2048
order = sorted(frames, key=lambda n: (0 if ("_fill" in n or "_over:" in n) else 1, -frames[n].height))
pages, rects = [[]], {}
x = y = rowh = 0
for n in order:
    im = frames[n]
    if x + im.width > PW: x, y, rowh = 0, y + rowh + 1, 0
    if y + im.height > PH: pages.append([]); x = y = rowh = 0
    rects[n] = [x, y, im.width, im.height, len(pages) - 1]; pages[-1].append(n)
    x += im.width + 1; rowh = max(rowh, im.height)
os.makedirs(OUT, exist_ok=True)
for f in glob.glob(os.path.join(OUT, "atlas*.png")): os.remove(f)
names = []
for p, ns in enumerate(pages):
    hgt = max(rects[n][1] + rects[n][3] for n in ns)
    sheet = Image.new("RGBA", (PW, hgt))
    for n in ns: sheet.paste(frames[n], tuple(rects[n][:2]))
    names.append(f"atlas{p}.png"); sheet.save(os.path.join(OUT, names[-1]), optimize=True)
    print("page", p, sheet.size)
json.dump({"tile": T, "pages": names, "frames": rects, "groups": groups, "feet": feet}, open(os.path.join(OUT, "atlas.json"), "w"))
print({g: len(v) for g, v in groups.items() if ":" not in g}, "edge groups", sum(":" in g for g in groups))
