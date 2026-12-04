// Licensed Szadi art, when this build has it. A private build embeds the atlas made by tools/art/build-atlas.py
// as window.WAYSTONE_ART; the public/CI build has none and the game falls back to the placeholder drawings.
import type { RegionId } from "../../shared/src/world/generator";
import { hash2 } from "../../shared/src/world/noise";

/** Frames are [x, y, w, h, page]; the atlas comes in 2048-px pages so the rounded (doubled) copies stay GPU-friendly. */
export interface Atlas { imgs: HTMLImageElement[]; frames: Record<string, [number, number, number, number, number]>; groups: Record<string, string[]>; feet: Record<string, number> }
export let ART: Atlas | null = null;

export async function loadArt(): Promise<void> {
  const a = (window as any).WAYSTONE_ART as { pngs: string[]; frames: Atlas["frames"]; groups: Atlas["groups"]; feet?: Atlas["feet"] } | undefined;
  if (!a || new URLSearchParams(location.search).get("art") === "0") return;
  try {
    const imgs = await Promise.all(a.pngs.map(async (src) => { const img = new Image(); img.src = src; await img.decode(); return img; }));
    ART = { imgs, frames: a.frames, groups: a.groups, feet: a.feet ?? {} };
  } catch (e) { console.warn("Art failed to load, using placeholders", e); }
}
/** Texture key of the atlas page holding a frame (Phaser side). */
export const pageKey = (frame: string) => `art${ART!.frames[frame][4] ?? 0}`;

/** One frame name out of a group, picked by a 0..1 roll. */
export const pickFrame = (group: string, roll: number): string | null => {
  const g = ART?.groups[group]; return g && g.length ? g[Math.min(g.length - 1, Math.floor(roll * g.length))] : null;
};

/** Draw a frame with its foot (bottom minus `foot` px) at (x, y), optionally scaled. */
export function blit(g: CanvasRenderingContext2D, name: string, x: number, y: number, scale = 1, foot = 0, alpha = 1) {
  const [sx, sy, w, h, p] = ART!.frames[name];
  const dw = Math.round(w * scale), dh = Math.round(h * scale);
  if (alpha !== 1) g.globalAlpha = alpha;
  g.drawImage(ART!.imgs[p ?? 0], sx, sy, w, h, Math.round(x - dw / 2), Math.round(y - dh + foot * scale), dw, dh);
  if (alpha !== 1) g.globalAlpha = 1;
}
/** Draw a 32 px ground tile at its top-left corner. */
export function tileAt(g: CanvasRenderingContext2D, name: string, x: number, y: number) {
  const [sx, sy, w, h, p] = ART!.frames[name]; g.drawImage(ART!.imgs[p ?? 0], sx, sy, w, h, x, y, w, h);
}

// ---- Ground: every region is painted with one ground material. Materials are stacked by priority: at a border the
// higher one draws its ragged overlay edge on its own tiles, over the fill of the lower neighbour. ----
export const WOODS = new Set<RegionId>(["forest", "deep_forest", "birch_wood", "autumn_wood", "jungle"]);
export const MEADOWS = new Set<RegionId>(["meadow", "flower_field"]);
export const ANY_WATER = new Set<RegionId>(["stream", "lake", "sea", "deep_sea"]);
/** Lowest first. Sand, ash and lava have no overlay edges, so they sit at the bottom and the others blend over them. */
export const LAYERS = ["lava", "ash", "sand", "wash", "badlands", "mountain", "savanna", "heath", "swamp", "fungal", "forest_floor", "meadow", "tundra", "snow", "water"] as const;
export type Layer = typeof LAYERS[number];
const GROUND: Record<RegionId, Layer> = {
  deep_sea: "water", sea: "water", lake: "water", stream: "water", beach: "sand", meadow: "meadow", flower_field: "meadow", heath: "heath",
  forest: "forest_floor", birch_wood: "forest_floor", autumn_wood: "forest_floor", deep_forest: "forest_floor", jungle: "forest_floor",
  fungal_wood: "fungal", swamp: "swamp", savanna: "savanna", desert: "sand", badlands: "badlands", dry_wash: "wash",
  tundra: "tundra", taiga: "snow", snow: "snow", mountain: "mountain", peak: "snow", ash: "ash", lava: "lava",
};
export const layerOf = (r: RegionId) => LAYERS.indexOf(GROUND[r]);
export const layerName = (i: number) => LAYERS[i];
/** Small cosmetic props per region: [group, chance per free tile, scale]. */
export const SCATTER: Partial<Record<RegionId, [string, number, number]>> = {
  snow: ["deco_snow", 0.04, 1], taiga: ["deco_snow", 0.06, 1], peak: ["deco_snow", 0.03, 1], tundra: ["deco_snow", 0.04, 0.9],
  desert: ["deco_desert", 0.03, 1], dry_wash: ["deco_desert", 0.08, 0.9], beach: ["deco_desert", 0.01, 0.8], badlands: ["deco_desert", 0.05, 1.1],
  savanna: ["deco_mtn", 0.08, 0.9], heath: ["flower", 0.16, 1], mountain: ["deco_mtn", 0.06, 1],
  swamp: ["deco_marsh", 0.18, 1], fungal_wood: ["deco_fungal", 0.14, 1], ash: ["deco_ash", 0.05, 0.9], lava: ["deco_ash", 0.02, 0.8],
};

/** 8-neighbour blob key (TL,TR,BL,BR flags as "0101"), or "1111" for a full tile. Same rules as the v2 painter. */
export function blob(inside: (dx: number, dy: number) => boolean): string {
  const n = inside(0, -1), s = inside(0, 1), w = inside(-1, 0), e = inside(1, 0);
  if (!n && !w) return "0001"; if (!n && !e) return "0010"; if (!s && !w) return "0100"; if (!s && !e) return "1000";
  if (!n) return "0011"; if (!s) return "1100"; if (!w) return "0101"; if (!e) return "1010";
  if (!inside(-1, -1)) return "0111"; if (!inside(1, -1)) return "1011"; if (!inside(-1, 1)) return "1101"; if (!inside(1, 1)) return "1110";
  return "1111";
}

// ---- Starting town (Fantasy Lands houses around a dirt square). Offsets in tiles from the town centre. ----
/** Dirt: main street east to the waystone, a cross street, the square, and a back lane for the south houses. */
export function townRoad(dx: number, dy: number): boolean {
  if (Math.abs(dy) <= 1 && dx >= -11 && dx <= 25) return true;
  if (Math.abs(dx) <= 1 && dy >= -11 && dy <= 11) return true;
  if (Math.abs(dx) <= 4 && Math.abs(dy) <= 3) return true;
  if (dy >= 10 && dy <= 11 && Math.abs(dx) <= 11) return true;
  return false;
}
/** [house index in the atlas, centre x, foot y]. */
export const TOWN_HOUSES: [number, number, number][] = [
  [10, -7.5, -1.6], [9, 6.6, -1.6], [17, -7.5, 9.6], [12, 4.6, 9.6], [1, 9.5, 9.6],
];

/** Tree sprite for a region: [group, scale]. Frame #0 is still; the others are its wind frames. */
export function treeGroup(region: RegionId, v: number): [string, number] {
  const r = (v * 5) % 1;
  switch (region) {
    case "snow": case "peak": return [r < 0.6 ? "pine_snow" : "pine_small", 1];
    case "taiga": return [r < 0.45 ? "pine_snow" : "pine_small", 1];
    case "tundra": return ["pine_small", 0.85];
    case "mountain": return [r < 0.5 ? "oak_mtn" : "olive_mtn", 0.85];
    case "savanna": case "heath": return [r < 0.7 ? "olive_mtn" : "oak_mtn", 0.85];
    case "swamp": return ["marsh_tree", 0.78];
    case "fungal_wood": return [r < 0.5 ? "mushroom1" : "mushroom3", 0.9];
    case "desert": case "beach": case "dry_wash": case "badlands": return ["palm", 1];
  }
  const colour = region === "autumn_wood" ? (v * 13 % 1 < 0.75 ? "orange" : "green")
    : (v * 13) % 1 < (WOODS.has(region) ? 0.05 : 0.2) ? "orange" : (v * 17) % 1 < (WOODS.has(region) ? 0.03 : 0.2) ? "pink" : "green";
  return [`tree${r < 0.55 ? "B" : "A"}_${colour}`, 1];
}
export const footOf = (group: string) => ART?.feet[group] ?? 16;
export const tileRoll = (seedInt: number, salt: number, x: number, y: number) => hash2(seedInt ^ salt, x, y);
