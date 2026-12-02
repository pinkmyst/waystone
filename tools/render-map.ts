// Renders the whole continent to a PNG plus a JSON of landmarks and region stats.
// Usage: npx tsx tools/render-map.ts --seed waystone --size 36000 --px 2048 --out out/map
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PNG } from "pngjs";
import { createWorld, type WorldGenConfig } from "../packages/shared/src/world/generator.js";
import { findStartTown, placeWaystones, isWalkable } from "../packages/shared/src/world/layout.js";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const seed = arg("seed", "waystone");
const size = Number(arg("size", "36000"));
const px = Number(arg("px", "2048"));
const out = arg("out", `out/map-${seed}-${size}`);
const spacing = Number(arg("waystone-spacing", String(Math.round(size / 12))));

const cfg: WorldGenConfig = JSON.parse(readFileSync("content/base/worldgen.json", "utf8"));
const regions: { id: string; name: string; map: string }[] = JSON.parse(readFileSync("content/base/regions.json", "utf8")).regions;
const color = new Map(regions.map((r) => [r.id, [1, 3, 5].map((i) => parseInt(r.map.slice(i, i + 2), 16))]));

const t0 = Date.now();
const world = createWorld(seed, size, cfg);
const scale = size / px; // tiles per pixel
const heights = new Float32Array(px * px);
const regionIdx: string[] = new Array(px * px);
const counts: Record<string, number> = {};
for (let py = 0; py < px; py++) {
  for (let pxx = 0; pxx < px; pxx++) {
    const t = world.sample((pxx + 0.5) * scale, (py + 0.5) * scale);
    heights[py * px + pxx] = t.height;
    regionIdx[py * px + pxx] = t.region;
    counts[t.region] = (counts[t.region] ?? 0) + 1;
  }
}

const png = new PNG({ width: px, height: px });
for (let y = 0; y < px; y++) {
  for (let x = 0; x < px; x++) {
    const i = y * px + x;
    const r = regionIdx[i];
    let [cr, cg, cb] = color.get(r) ?? [255, 0, 255];
    // Hillshade on land (light from the north-west); depth shading at sea.
    const h = heights[i];
    if (h >= cfg.seaLevel) {
      const hx = heights[y * px + Math.min(px - 1, x + 1)] - heights[y * px + Math.max(0, x - 1)];
      const hy = heights[Math.min(px - 1, y + 1) * px + x] - heights[Math.max(0, y - 1) * px + x];
      const shade = Math.max(0.6, Math.min(1.35, 1 - (hx + hy) * 6));
      cr *= shade; cg *= shade; cb *= shade;
    } else {
      const k = Math.max(0.65, 1 + h * 1.2);
      cr *= k; cg *= k; cb *= k;
    }
    png.data[i * 4] = Math.min(255, cr);
    png.data[i * 4 + 1] = Math.min(255, cg);
    png.data[i * 4 + 2] = Math.min(255, cb);
    png.data[i * 4 + 3] = 255;
  }
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(`${out}.png`, PNG.sync.write(png));

const start = findStartTown(world);
const waystones = placeWaystones(world, start, spacing);
const land = Object.entries(counts).filter(([k]) => isWalkable(k as any)).reduce((a, [, v]) => a + v, 0);
const info = {
  seed, size, px, tilesPerPixel: scale, spacing,
  start, volcano: world.volcano, waystones,
  regionShareOfLand: Object.fromEntries(Object.entries(counts).filter(([k]) => isWalkable(k as any)).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / land * 100).toFixed(1)])),
  landShareOfMap: +(land / (px * px) * 100).toFixed(1),
  ms: Date.now() - t0,
};
writeFileSync(`${out}.json`, JSON.stringify(info, null, 2));
console.log(JSON.stringify({ ...info, waystones: info.waystones.length }, null, 1));
