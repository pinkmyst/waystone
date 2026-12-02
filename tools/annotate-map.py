"""Draws landmarks, danger rings, a scale bar and a legend onto a rendered map.
Usage: python3 tools/annotate-map.py out/map-waystone-36000   (reads .png + .json, writes -annotated.png)"""
import json, sys
from PIL import Image, ImageDraw, ImageFont

base = sys.argv[1]
info = json.load(open(base + ".json"))
regions = json.load(open("content/base/regions.json"))["regions"]
im = Image.open(base + ".png").convert("RGBA")
W = im.width
k = W / info["size"]  # pixels per tile
ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
d = ImageDraw.Draw(ov)

def font(sz):
    for f in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"]:
        try: return ImageFont.truetype(f, sz)
        except OSError: pass
    return ImageFont.load_default()

S = W / 2048
F, FS = font(int(30 * S)), font(int(20 * S))
sx, sy = info["start"]["x"] * k, info["start"]["y"] * k

# Danger rings every 10 minutes of walking (3,000 tiles).
ring = 2000
for i in range(1, 12):
    r = i * ring * k
    d.ellipse([sx - r, sy - r, sx + r, sy + r], outline=(255, 255, 255, 70), width=max(1, int(2 * S)))
    d.text((sx + r * 0.707 + 4, sy - r * 0.707), f"{i * 400 // 60 if False else round(i * 2000 / 300)} min", fill=(255, 255, 255, 150), font=FS)

# Waystones.
for w in info["waystones"]:
    x, y, r = w["x"] * k, w["y"] * k, 7 * S
    d.polygon([(x, y - r * 1.4), (x + r, y), (x, y + r * 1.4), (x - r, y)], fill=(120, 220, 255, 255), outline=(10, 30, 60, 255))

# Start town.
r = 14 * S
d.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(255, 210, 60, 255), outline=(60, 30, 0, 255), width=int(3 * S))
d.text((sx + r + 6, sy - r), "Starting town", fill=(255, 255, 255, 255), font=F, stroke_width=int(3 * S), stroke_fill=(0, 0, 0, 255))
v = info["volcano"]
d.text((v["x"] * k - 70 * S, v["y"] * k + v["r"] * k * 1.5), "Volcano Isle", fill=(255, 200, 170, 255), font=F, stroke_width=int(3 * S), stroke_fill=(0, 0, 0, 255))

# Scale bar: 10 minutes of walking = 3,000 tiles.
bx, by, bl = 40 * S, W - 60 * S, ring * k
d.rectangle([bx, by, bx + bl, by + 10 * S], fill=(255, 255, 255, 230))
d.text((bx, by - 34 * S), "About 7 minutes on foot (2,000 tiles)", fill=(255, 255, 255, 255), font=FS, stroke_width=int(2 * S), stroke_fill=(0, 0, 0, 255))

# Title.
d.text((40 * S, 30 * S), f"Waystone  ·  seed \"{info['seed']}\"  ·  {info['size']:,} tiles across", fill=(255, 255, 255, 255), font=F, stroke_width=int(3 * S), stroke_fill=(0, 0, 0, 255))

out = Image.alpha_composite(im, ov)
# Legend panel on the right.
used = [r for r in regions if r["id"] in info["regionShareOfLand"] or r["id"] in ("deep_sea", "sea", "lake", "peak", "lava")]
lw = int(360 * S)
canvas = Image.new("RGBA", (W + lw, W), (20, 28, 44, 255))
canvas.paste(out, (0, 0))
d = ImageDraw.Draw(canvas)
y = 40 * S
d.text((W + 24 * S, y), "Regions", fill="white", font=F); y += 50 * S
for r in used:
    d.rectangle([W + 24 * S, y, W + 54 * S, y + 26 * S], fill=r["map"], outline=(0, 0, 0))
    share = info["regionShareOfLand"].get(r["id"])
    label = r["name"] + (f"  {share}%" if share is not None else "")
    d.text((W + 66 * S, y), label, fill="white", font=FS); y += 33 * S
y += 20 * S
d.polygon([(W + 39 * S, y), (W + 49 * S, y + 14 * S), (W + 39 * S, y + 28 * S), (W + 29 * S, y + 14 * S)], fill=(120, 220, 255))
d.text((W + 66 * S, y), f"Waystone ({len(info['waystones'])})", fill="white", font=FS); y += 40 * S
d.ellipse([W + 28 * S, y, W + 52 * S, y + 24 * S], fill=(255, 210, 60))
d.text((W + 66 * S, y), "Starting town", fill="white", font=FS); y += 40 * S
d.text((W + 24 * S, y), "Rings: walking time\nfrom town (danger\nrises outward)", fill=(200, 210, 230), font=FS)
canvas.convert("RGB").save(base + "-annotated.png")
print(base + "-annotated.png")
