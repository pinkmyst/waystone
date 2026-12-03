// Licensed Szadi art, when this build has it. A private build embeds the atlas made by tools/art/build-atlas.py
// as window.WAYSTONE_ART; the public/CI build has none and the game falls back to the placeholder drawings.
import type { RegionId } from "../../shared/src/world/generator";
import { hash2 } from "../../shared/src/world/noise";

export interface Atlas { img: HTMLImageElement; frames: Record<string, [number, number, number, number]>; groups: Record<string, string[]> }
export let ART: Atlas | null = null;

export async function loadArt(): Promise<void> {
  const a = (window as any).WAYSTONE_ART as { png: string; frames: Atlas["frames"]; groups: Atlas["groups"] } | undefined;
  if (!a || new URLSearchParams(location.search).get("art") === "0") return;
  const img = new Image(); img.src = a.png;
  try { await img.decode(); ART = { img, frames: a.frames, groups: a.groups }; } catch (e) { console.warn("Art failed to load, using placeholders", e); }
}

/** One frame name out of a group, picked by a 0..1 roll. */
export const pickFrame = (group: string, roll: number): string | null => {
  const g = ART?.groups[group]; return g && g.length ? g[Math.min(g.length - 1, Math.floor(roll * g.length))] : null;
};

/** Draw a frame with its foot (bottom minus `foot` px) at (x, y), optionally scaled. */
export function blit(g: CanvasRenderingContext2D, name: string, x: number, y: number, scale = 1, foot = 0, alpha = 1) {
  const f = ART!.frames[name]; const [sx, sy, w, h] = f;
  const dw = Math.round(w * scale), dh = Math.round(h * scale);
  if (alpha !== 1) g.globalAlpha = alpha;
  g.drawImage(ART!.img, sx, sy, w, h, Math.round(x - dw / 2), Math.round(y - dh + foot * scale), dw, dh);
  if (alpha !== 1) g.globalAlpha = 1;
}
/** Draw a 32 px ground tile at its top-left corner. */
export function tileAt(g: CanvasRenderingContext2D, name: string, x: number, y: number) {
  const [sx, sy, w, h] = ART!.frames[name]; g.drawImage(ART!.img, sx, sy, w, h, x, y, w, h);
}

// Which regions the art covers so far (Stage 1). The rest keep their placeholder look until Stage 3.
export const WOODS = new Set<RegionId>(["forest", "deep_forest", "birch_wood", "autumn_wood", "jungle"]);
export const MEADOWS = new Set<RegionId>(["meadow", "flower_field"]);
export const ART_WATER = new Set<RegionId>(["stream", "lake"]);
export const ANY_WATER = new Set<RegionId>(["stream", "lake", "sea", "deep_sea"]);
export const artGround = (r: RegionId) => WOODS.has(r) || MEADOWS.has(r) || ART_WATER.has(r);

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

export function treeFrame(region: RegionId, v: number): string {
  const colour = region === "autumn_wood" ? (v * 13 % 1 < 0.75 ? "orange" : "green")
    : (v * 13) % 1 < (WOODS.has(region) ? 0.05 : 0.2) ? "orange" : (v * 17) % 1 < (WOODS.has(region) ? 0.03 : 0.2) ? "pink" : "green";
  return `tree${(v * 5) % 1 < 0.55 ? "B" : "A"}_${colour}#0`;
}
export const TREE_FOOT = 16;
export const tileRoll = (seedInt: number, salt: number, x: number, y: number) => hash2(seedInt ^ salt, x, y);
