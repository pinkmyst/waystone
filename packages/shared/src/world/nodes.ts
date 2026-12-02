// Resource nodes (trees and rocks you can gather), placed from the seed like everything else.
// A node's position and kind are a pure function of (seed, tile); only harvesting changes are saved.
import { hash2, seedToInt } from "./noise.js";
import type { RegionId, World } from "./generator.js";
import { landmarksIn } from "./layout.js";

export type NodeKind = "tree" | "rock";
export interface ResourceNode { id: string; kind: NodeKind; x: number; y: number; region: RegionId; size: number }

/** Chance per tile that a tree grows here, before the groves-and-clearings multiplier. */
const TREE_P: Partial<Record<RegionId, number>> = {
  forest: 0.45, deep_forest: 0.6, birch_wood: 0.5, autumn_wood: 0.45, fungal_wood: 0.18, jungle: 0.55, swamp: 0.1,
  taiga: 0.45, tundra: 0.05, snow: 0.03, mountain: 0.06, meadow: 0.035, savanna: 0.018, flower_field: 0.015, heath: 0.01,
};
/** Chance per tile of a mineable rock. */
const ROCK_P: Partial<Record<RegionId, number>> = {
  mountain: 0.12, snow: 0.05, ash: 0.1, badlands: 0.1, desert: 0.015, tundra: 0.04, heath: 0.03, dry_wash: 0.03, savanna: 0.01,
};

/** The roll that decides a tile's node; shared with the client so drawing and gathering agree. */
export const nodeRoll = (seedInt: number, x: number, y: number) => hash2(seedInt ^ 0x5eed, x, y);

/** Node on one tile, ignoring landmark/town clearings. `region` and `cover` may be passed in when already known. */
export function nodeAtTile(world: World, x: number, y: number, region?: RegionId, cover?: number): ResourceNode | null {
  const s = seedToInt(world.seed);
  const r = region ?? world.sample(x, y).region;
  const tp = TREE_P[r], rp = ROCK_P[r];
  if (!tp && !rp) return null;
  const roll = nodeRoll(s, x, y);
  let p = 0;
  if (tp) {
    const d = cover ?? world.cover(x, y);
    const grove = 0.12 + 1.7 * d * d;
    p = tp * (r === "meadow" || r === "savanna" ? grove * grove : grove);
    if (roll < p) return { id: `${x},${y}`, kind: "tree", x, y, region: r, size: hash2(s ^ 0x512e, x, y) };
  }
  if (rp && roll >= p && roll < p + rp) return { id: `${x},${y}`, kind: "rock", x, y, region: r, size: hash2(s ^ 0x512e, x, y) };
  return null;
}

/** All nodes in a rectangle of tiles, with clearings around landmarks and the starting town. */
export function nodesInRect(world: World, x0: number, y0: number, x1: number, y1: number, start?: { x: number; y: number }): ResourceNode[] {
  const lms = landmarksIn(world, x0 - 4, y0 - 4, x1 + 4, y1 + 4, start);
  const out: ResourceNode[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (start && Math.abs(x - start.x) < 12 && Math.abs(y - start.y) < 12) continue;
    if (lms.some((l) => Math.abs(l.x - x) < 3.5 && Math.abs(l.y - y) < 3)) continue;
    const n = nodeAtTile(world, x, y);
    if (n) out.push(n);
  }
  return out;
}

/** The node on a given tile, or null (same clearing rules as nodesInRect). */
export const nodeAt = (world: World, x: number, y: number, start?: { x: number; y: number }) => nodesInRect(world, x, y, x, y, start)[0] ?? null;
