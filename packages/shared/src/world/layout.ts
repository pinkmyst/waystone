// Things placed on top of the generated land: starting town, waystones, small landmarks.
// All computed from the seed (pure functions), so nothing needs storing until someone moves one by hand.
import { hash2, seedToInt } from "./noise.js";
import type { RegionId, World } from "./generator.js";

const BLOCKED = new Set<RegionId>(["deep_sea", "sea", "lake", "peak", "lava"]);
export const isWalkable = (r: RegionId) => !BLOCKED.has(r);

const OPEN_LAND = new Set<RegionId>(["meadow", "flower_field", "heath", "forest", "birch_wood", "autumn_wood", "stream"]);

/** Starting town: open meadow nearest the centre, on gentle ground, with open land all around. */
export function findStartTown(world: World): { x: number; y: number } {
  const c = world.size / 2;
  const step = Math.max(8, Math.round(world.size / 2048));
  for (let r = 0; r < world.size / 2; r += step) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / step));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.round(c + Math.cos(a) * r), y = Math.round(c + Math.sin(a) * r);
      const t = world.sample(x, y);
      if (t.region !== "meadow" && t.region !== "flower_field") continue;
      const slope = Math.abs(world.height(x + 40, y) - world.height(x - 40, y)) + Math.abs(world.height(x, y + 40) - world.height(x, y - 40));
      if (slope >= 0.05) continue;
      // No water inside the town itself, open land about a minute's walk out in 8 directions.
      let dry = true;
      for (let dy = -12; dy <= 12 && dry; dy += 3) for (let dx = -12; dx <= 12; dx += 3) if (!isWalkable(world.sample(x + dx, y + dy).region) || world.sample(x + dx, y + dy).region === "stream") { dry = false; break; }
      if (!dry) continue;
      const ok = [0, 1, 2, 3, 4, 5, 6, 7].every((k) => OPEN_LAND.has(world.sample(x + Math.cos(k * Math.PI / 4) * 250, y + Math.sin(k * Math.PI / 4) * 250).region));
      if (ok) return { x, y };
    }
  }
  return { x: c, y: c };
}

/** Danger ring by distance from the starting town (region danger is added on top in the game). */
export const dangerRing = (dx: number, dy: number, ringWidth: number) => 1 + Math.floor(Math.hypot(dx, dy) / ringWidth);

/** Waystones: one per grid cell of `spacing` tiles, jittered, on dry walkable land, none too close. */
export function placeWaystones(world: World, start: { x: number; y: number }, spacing: number): { x: number; y: number }[] {
  const s = seedToInt(world.seed) ^ 0xa11ce;
  const out: { x: number; y: number }[] = [{ x: start.x + 24, y: start.y }]; // one beside the start town
  const cells = Math.ceil(world.size / spacing);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      for (let k = 0; k < 8; k++) {
        const x = Math.round((cx + 0.15 + 0.7 * hash2(s, cx * 7 + k, cy)) * spacing);
        const y = Math.round((cy + 0.15 + 0.7 * hash2(s + 1, cx, cy * 7 + k)) * spacing);
        const r = world.sample(x, y).region;
        if (!isWalkable(r) || r === "ash" || r === "stream" || r === "dry_wash") continue;
        if (out.some((w) => Math.hypot(w.x - x, w.y - y) < spacing * 0.6)) break;
        out.push({ x, y });
        break;
      }
    }
  }
  return out;
}

// ---------- Landmarks: small points of interest, roughly one per minute of walking ----------

export interface LandmarkKind { id: string; name: string; regions: RegionId[] }
export const LANDMARK_KINDS: LandmarkKind[] = [
  { id: "standing_stones", name: "Standing Stones", regions: ["meadow", "flower_field", "heath", "tundra"] },
  { id: "ruined_tower", name: "Ruined Watchtower", regions: ["meadow", "forest", "birch_wood", "autumn_wood", "heath", "mountain", "savanna"] },
  { id: "ancient_tree", name: "Ancient Tree", regions: ["forest", "deep_forest", "birch_wood", "autumn_wood", "jungle", "meadow", "flower_field"] },
  { id: "camp", name: "Abandoned Camp", regions: ["meadow", "forest", "taiga", "tundra", "savanna", "desert", "beach", "mountain", "heath", "birch_wood"] },
  { id: "fairy_ring", name: "Fairy Ring", regions: ["forest", "deep_forest", "birch_wood", "autumn_wood", "flower_field", "fungal_wood"] },
  { id: "giant_mushroom", name: "Giant Mushroom", regions: ["fungal_wood", "swamp"] },
  { id: "shrine", name: "Old Shrine", regions: ["jungle", "swamp", "fungal_wood", "mountain", "snow", "meadow", "deep_forest"] },
  { id: "cave", name: "Cave Mouth", regions: ["mountain", "badlands", "snow", "taiga"] },
  { id: "cairn", name: "Cairn", regions: ["mountain", "tundra", "snow", "heath"] },
  { id: "shipwreck", name: "Shipwreck", regions: ["beach"] },
  { id: "oasis", name: "Oasis", regions: ["desert", "savanna"] },
  { id: "bones", name: "Great Bones", regions: ["desert", "badlands", "savanna", "tundra"] },
  { id: "arch", name: "Stone Arch", regions: ["badlands", "desert", "beach"] },
  { id: "frozen_statue", name: "Frozen Statue", regions: ["snow", "tundra", "taiga"] },
  { id: "hut", name: "Hermit's Hut", regions: ["swamp", "taiga", "deep_forest", "heath", "jungle"] },
  { id: "old_well", name: "Old Well", regions: ["meadow", "flower_field", "savanna"] },
  { id: "buried_pillar", name: "Buried Pillar", regions: ["desert", "jungle", "badlands"] },
];
const KINDS_BY_REGION = new Map<RegionId, LandmarkKind[]>();
for (const k of LANDMARK_KINDS) for (const r of k.regions) KINDS_BY_REGION.set(r, [...(KINDS_BY_REGION.get(r) ?? []), k]);

export interface Landmark { id: string; kind: string; name: string; x: number; y: number; region: RegionId }
export const LANDMARK_CELL = 260;   // tiles; about 50 seconds of walking
export const LANDMARK_CHANCE = 0.62;

/** The landmark in one grid cell, or null. Pure function of (seed, cell). */
export function landmarkInCell(world: World, cx: number, cy: number, start?: { x: number; y: number }): Landmark | null {
  const s = seedToInt(world.seed) ^ 0x1a2d;
  if (hash2(s, cx, cy) > LANDMARK_CHANCE) return null;
  const x = Math.floor((cx + 0.12 + 0.76 * hash2(s + 2, cx, cy)) * LANDMARK_CELL);
  const y = Math.floor((cy + 0.12 + 0.76 * hash2(s + 3, cx, cy)) * LANDMARK_CELL);
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return null;
  if (start && Math.hypot(start.x - x, start.y - y) < 60) return null;
  const region = world.sample(x, y).region;
  const kinds = KINDS_BY_REGION.get(region);
  if (!kinds) return null;
  const k = kinds[Math.floor(hash2(s + 4, cx, cy) * kinds.length)];
  return { id: `${cx},${cy}`, kind: k.id, name: k.name, x, y, region };
}

/** All landmarks whose position falls inside the rectangle (tiles). */
export function landmarksIn(world: World, x0: number, y0: number, x1: number, y1: number, start?: { x: number; y: number }): Landmark[] {
  const out: Landmark[] = [];
  for (let cy = Math.floor(y0 / LANDMARK_CELL); cy <= Math.floor(y1 / LANDMARK_CELL); cy++)
    for (let cx = Math.floor(x0 / LANDMARK_CELL); cx <= Math.floor(x1 / LANDMARK_CELL); cx++) {
      const l = landmarkInCell(world, cx, cy, start);
      if (l && l.x >= x0 && l.x <= x1 && l.y >= y0 && l.y <= y1) out.push(l);
    }
  return out;
}
