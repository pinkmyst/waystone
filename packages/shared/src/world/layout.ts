// Hand-placed layer, first pass: computed from the seed once, then saved as data so it can be
// moved by hand later without touching code.
import { hash2, seedToInt } from "./noise.js";
import type { RegionId, World } from "./generator.js";

export interface Landmark { kind: "start_town" | "waystone" | "volcano"; x: number; y: number; region: RegionId; ring: number }

const WALKABLE = new Set<RegionId>(["beach", "meadow", "forest", "deep_forest", "swamp", "savanna", "desert", "tundra", "taiga", "snow", "mountain", "ash"]);
export const isWalkable = (r: RegionId) => WALKABLE.has(r);

/** Starting town: the meadow nearest the centre, on gentle ground, away from the coast. */
export function findStartTown(world: World): { x: number; y: number } {
  const c = world.size / 2;
  const step = Math.max(8, Math.round(world.size / 2048));
  for (let r = 0; r < world.size / 2; r += step) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / step));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.round(c + Math.cos(a) * r), y = Math.round(c + Math.sin(a) * r);
      const t = world.sample(x, y);
      if (t.region !== "meadow") continue;
      const slope = Math.abs(world.height(x + 40, y) - world.height(x - 40, y)) + Math.abs(world.height(x, y + 40) - world.height(x, y - 40));
      // Open lowland all around (meadow or forest within ~1 min walk in 8 directions).
      const ok = [0, 1, 2, 3, 4, 5, 6, 7].every((k) => {
        const r = world.sample(x + Math.cos(k * Math.PI / 4) * 250, y + Math.sin(k * Math.PI / 4) * 250).region;
        return r === "meadow" || r === "forest";
      });
      if (slope < 0.05 && ok) return { x, y };
    }
  }
  return { x: c, y: c };
}

/**
 * Danger rings: 1 near the start town, rising outward. `ringWidth` in tiles.
 * Region danger (regions.json) is added on top in the game; this is the distance part.
 */
export const dangerRing = (dx: number, dy: number, ringWidth: number) => 1 + Math.floor(Math.hypot(dx, dy) / ringWidth);

/** Waystones: one per grid cell of `spacing` tiles, jittered, on walkable land, none too close. */
export function placeWaystones(world: World, start: { x: number; y: number }, spacing: number): { x: number; y: number }[] {
  const s = seedToInt(world.seed) ^ 0xa11ce;
  const out: { x: number; y: number }[] = [{ x: start.x + 24, y: start.y }]; // one beside the start town
  const cells = Math.ceil(world.size / spacing);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      // Try a few jittered spots in this cell; keep the first one on good land.
      for (let k = 0; k < 6; k++) {
        const x = Math.round((cx + 0.15 + 0.7 * hash2(s, cx * 7 + k, cy)) * spacing);
        const y = Math.round((cy + 0.15 + 0.7 * hash2(s + 1, cx, cy * 7 + k)) * spacing);
        const t = world.sample(x, y);
        if (!isWalkable(t.region) || t.region === "ash") continue;
        if (out.some((w) => Math.hypot(w.x - x, w.y - y) < spacing * 0.6)) break;
        out.push({ x, y });
        break;
      }
    }
  }
  return out;
}
