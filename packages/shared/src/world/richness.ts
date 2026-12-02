// Hidden rich spots. Invisible in the game: a secret per-world map (from the seed) of small places
// where ordinary-looking trees or rocks give rare materials more often. Fixed for the life of a world.
import { fbm, hash2, makeSimplex, seedToInt } from "./noise.js";

export type ResourceClass = "wood" | "ore";
export interface Richness { amount: number; favored: string | null } // amount 0 (normal) .. 1 (richest)

const SPOT_WAVELENGTH = 110;   // tiles; spots are a few dozen tiles across
const SPOT_THRESHOLD = 0.775;  // higher = rarer spots (about 5% of land)
const FAVOR_CELL = 160;        // all of one spot favours the same material

export function makeRichness(seed: string) {
  const s = seedToInt(seed);
  const noise = { wood: makeSimplex(s ^ 0x7a11), ore: makeSimplex(s ^ 0x0e0e) };
  return function richnessAt(cls: ResourceClass, x: number, y: number, rareIds: string[]): Richness {
    const v = fbm(noise[cls], x / SPOT_WAVELENGTH, y / SPOT_WAVELENGTH, 2) * 0.5 + 0.5;
    if (v < SPOT_THRESHOLD || rareIds.length === 0) return { amount: 0, favored: null };
    const amount = Math.min(1, (v - SPOT_THRESHOLD) / 0.08);
    // The spot's favoured material: rarer ones are less likely to be the favourite.
    const cx = Math.floor(x / FAVOR_CELL), cy = Math.floor(y / FAVOR_CELL);
    const h = hash2(s ^ (cls === "wood" ? 0xf00d : 0xb0b0), cx, cy);
    const weights = rareIds.map((_, i) => 1 / (i + 1));
    let t = h * weights.reduce((a, b) => a + b, 0);
    let favored = rareIds[rareIds.length - 1];
    for (let i = 0; i < rareIds.length; i++) { t -= weights[i]; if (t <= 0) { favored = rareIds[i]; break; } }
    return { amount, favored };
  };
}
