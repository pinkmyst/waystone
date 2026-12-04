// Placeholder art drawn with canvas shapes: ground, plants, rocks and landmarks.
// Will be replaced by a licensed pixel-art pack later; the land data underneath stays the same.
import type { RegionId, World } from "../../shared/src/world/generator";
import { isWalkable, landmarksIn, type Landmark } from "../../shared/src/world/layout";
import { nodeAtTile, type ResourceNode } from "../../shared/src/world/nodes";
import type { NodeStage } from "../../shared/src/rules/gather";
import { hash2, makeSimplex } from "../../shared/src/world/noise";
import { ART, blit, tileAt, pickFrame, blob, WOODS, MEADOWS, ANY_WATER, SCATTER, layerOf, layerName, townRoad, treeGroup, footOf } from "./art";

type G = CanvasRenderingContext2D;

function shadow(g: G, x: number, y: number, rx: number, ry: number) { g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); }
function disc(g: G, x: number, y: number, r: number, c: string) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }

function roundTree(g: G, x: number, y: number, size: number, canopy: string, trunk = "#5b3b22") {
  shadow(g, x + 4, y + 10, size, size * 0.45);
  g.fillStyle = trunk; g.fillRect(x - 2, y, 4, 10);
  disc(g, x, y - 4, size, canopy);
  g.fillStyle = "rgba(255,255,255,0.12)"; g.beginPath(); g.arc(x - size * 0.35, y - 4 - size * 0.35, size * 0.45, 0, 7); g.fill();
  g.fillStyle = "rgba(0,0,0,0.12)"; g.beginPath(); g.arc(x + size * 0.3, y - 4 + size * 0.35, size * 0.5, 0, 7); g.fill();
}
function pine(g: G, x: number, y: number, s: number, snow: boolean) {
  shadow(g, x + 4, y + 12, 10 * s, 5 * s);
  g.fillStyle = "#24463a"; g.beginPath(); g.moveTo(x, y - 22 * s); g.lineTo(x + 12 * s, y + 10); g.lineTo(x - 12 * s, y + 10); g.fill();
  g.fillStyle = "#2f5a49"; g.beginPath(); g.moveTo(x, y - 22 * s); g.lineTo(x - 12 * s, y + 10); g.lineTo(x - 3, y + 10); g.fill();
  if (snow) { g.fillStyle = "#f2f6f8"; g.beginPath(); g.moveTo(x, y - 22 * s); g.lineTo(x + 5, y - 9 * s); g.lineTo(x - 5, y - 9 * s); g.fill(); }
}
function birch(g: G, x: number, y: number, s: number) {
  shadow(g, x + 3, y + 10, 10 * s, 4);
  shadow(g, x + 5, y + 12, 13 * s, 5);
  g.fillStyle = "#eeeae0"; g.fillRect(x - 3, y - 8, 6, 20); g.fillStyle = "#2a2a2a"; g.fillRect(x - 3, y - 2, 3, 2); g.fillRect(x, y + 5, 3, 2);
  disc(g, x, y - 12, 14 * s, "#7fae4c"); disc(g, x - 5, y - 16, 7 * s, "#a9d36e"); disc(g, x + 5, y - 7, 6 * s, "rgba(0,0,0,0.1)");
}
function rock(g: G, x: number, y: number, s: number, c = "#6f6861") {
  shadow(g, x + 2, y + 8, 12 * s, 4 * s);
  g.fillStyle = c; g.beginPath(); g.moveTo(x - 10 * s, y + 8); g.lineTo(x - 6 * s, y - 6 * s); g.lineTo(x + 5 * s, y - 8 * s); g.lineTo(x + 11 * s, y + 8); g.fill();
  g.fillStyle = "rgba(255,255,255,0.2)"; g.fillRect(x - 5 * s, y - 5 * s, 6 * s, 3);
}
function mushroom(g: G, x: number, y: number, s: number, cap: string) {
  shadow(g, x + 2, y + 8 * s, 10 * s, 4 * s);
  g.fillStyle = "#e6dfcf"; g.fillRect(x - 3 * s, y - 4 * s, 6 * s, 12 * s);
  g.fillStyle = cap; g.beginPath(); g.ellipse(x, y - 5 * s, 12 * s, 7 * s, 0, Math.PI, 0); g.fill();
  g.fillStyle = "rgba(255,255,255,0.6)"; g.fillRect(x - 6 * s, y - 9 * s, 2 * s, 2 * s); g.fillRect(x + 3 * s, y - 8 * s, 2 * s, 2 * s);
}
function flowers(g: G, x: number, y: number, roll: number, n: number, palette: string[]) {
  for (let f = 0; f < n; f++) { g.fillStyle = palette[Math.floor(roll * 977 + f * 3) % palette.length]; g.fillRect(x - 9 + ((f * 7 + roll * 40) % 18), y - 7 + ((f * 11 + roll * 70) % 14), 3, 3); }
}
function hoodoo(g: G, x: number, y: number, s: number) {
  shadow(g, x + 6, y + 10, 14 * s, 5);
  g.fillStyle = "#a9553a"; g.fillRect(x - 6 * s, y - 26 * s, 12 * s, 36 * s);
  g.fillStyle = "#c97a52"; g.fillRect(x - 6 * s, y - 26 * s, 5 * s, 36 * s);
  g.fillStyle = "#8c4630"; g.fillRect(x - 9 * s, y - 30 * s, 18 * s, 6 * s);
}

const AUTUMN = ["#d9822b", "#c0502f", "#e0b13a", "#a8642a", "#b8732e"];
const MEADOW_FLOWERS = ["#f4f1de", "#f2cc8f", "#e07a5f", "#c5a3ff"];
const FIELD_FLOWERS = ["#f7d046", "#e85d75", "#f4f1de", "#9b7fe0", "#ff9f43", "#5fb0e8"];

/** Where a tile's plant or node is drawn inside the tile, in tiles (shared with click-picking). */
export function decorOffset(seedInt: number, tx: number, ty: number): [number, number] {
  return [(hash2(seedInt ^ 0x0ff5, tx, ty) - 0.5) * 0.4, (hash2(seedInt ^ 0x0ff6, tx, ty) - 0.5) * 0.4];
}

const TREE_COLOUR: Partial<Record<RegionId, string>> = {
  forest: "#2f6b2c", deep_forest: "#1c4a22", jungle: "#2a7a3a", swamp: "#3e5a33", meadow: "#3f7d3a", flower_field: "#4e8a34",
  heath: "#4e6b3a", savanna: "#6b7a2c", fungal_wood: "#2c3a4a",
};
const ROCK_COLOUR: Partial<Record<RegionId, string>> = { snow: "#9aa3a8", tundra: "#7d8580", ash: "#2c2626", badlands: "#9a4e34", desert: "#b08a5a", dry_wash: "#a08a6a" };
const PINES = new Set<RegionId>(["taiga", "tundra", "snow", "mountain"]);

function stump(g: G, x: number, y: number) {
  shadow(g, x + 2, y + 6, 9, 4); g.fillStyle = "#5b3b22"; g.fillRect(x - 6, y - 2, 12, 8);
  g.fillStyle = "#c9a06a"; g.beginPath(); g.ellipse(x, y - 2, 6, 3, 0, 0, 7); g.fill();
  g.strokeStyle = "#8b6b3f"; g.lineWidth = 1; g.beginPath(); g.ellipse(x, y - 2, 3, 1.5, 0, 0, 7); g.stroke();
}
function sapling(g: G, x: number, y: number, pineLike: boolean) {
  g.fillStyle = "#5b3b22"; g.fillRect(x - 1, y - 2, 2, 8);
  if (pineLike) { g.fillStyle = "#2f5a49"; g.beginPath(); g.moveTo(x, y - 10); g.lineTo(x + 5, y + 2); g.lineTo(x - 5, y + 2); g.fill(); }
  else { disc(g, x - 3, y - 4, 4, "#5f9e3a"); disc(g, x + 3, y - 5, 4, "#6fae46"); }
}

/** A gatherable tree or rock in its current stage. */
export function drawResource(g: G, n: ResourceNode, stage: NodeStage, x: number, y: number) {
  const v = n.size;
  if (n.kind === "rock") {
    const c = ROCK_COLOUR[n.region] ?? "#6f6861";
    if (stage === "bare") { g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.ellipse(x, y + 4, 11, 5, 0, 0, 7); g.fill(); rock(g, x, y + 3, 0.55, c); g.strokeStyle = "rgba(0,0,0,0.45)"; g.lineWidth = 1; g.beginPath(); g.moveTo(x - 4, y - 1); g.lineTo(x + 1, y + 4); g.lineTo(x + 5, y); g.stroke(); return; }
    rock(g, x, y, 0.8 + v * 0.7, c); return;
  }
  const pineLike = PINES.has(n.region);
  if (stage === "stump") return stump(g, x, y + 4);
  if (stage === "sapling") return sapling(g, x, y + 4, pineLike);
  const k = stage === "young" ? 0.55 : 1;
  if (pineLike) return pine(g, x, y, (0.9 + v * 0.5) * k, n.region !== "taiga" || v < 0.2);
  if (n.region === "birch_wood") return birch(g, x, y, (0.9 + v * 0.5) * k);
  if (n.region === "autumn_wood") return roundTree(g, x, y, (11 + v * 12) * k, AUTUMN[Math.floor(v * 1000) % AUTUMN.length]);
  const big = n.region === "deep_forest" || n.region === "jungle" ? 13 : n.region === "meadow" ? 12 + v * 8 : 11;
  roundTree(g, x, y, (big + v * 10) * k, TREE_COLOUR[n.region] ?? "#2f6b2c", n.region === "swamp" || n.region === "jungle" ? "#3a2c1e" : "#5b3b22");
}

/** Plants and small things that are only for looks (no gathering). `roll` is the tile's cosmetic dice. */
function decorate(g: G, r: RegionId, x: number, y: number, roll: number, d: number) {
  const grove = 0.12 + 1.7 * d * d;
  switch (r) {
    case "forest": if (roll > 0.97) mushroom(g, x, y, 0.5, "#c0392b"); else if (roll < 0.06) disc(g, x, y, 5, "#3b6e30"); break;
    case "deep_forest": if (roll > 0.96) mushroom(g, x, y, 0.5, "#c0392b"); else if (roll < 0.05) disc(g, x, y, 5, "#2a5a2a"); break;
    case "birch_wood": if (roll > 0.92) flowers(g, x, y, roll, 3, ["#f4f1de", "#f7d046"]); break;
    case "autumn_wood": if (roll > 0.88) { g.fillStyle = AUTUMN[Math.floor(roll * 100) % 5]; g.fillRect(x - 4, y, 4, 2); g.fillRect(x + 3, y + 4, 3, 2); } break;
    case "fungal_wood": if (roll < 0.2 * grove) mushroom(g, x, y, 1.2 + roll, roll < 0.1 ? "#7b5ea7" : "#3fa7a0"); else if (roll > 0.94) { disc(g, x, y, 2, "#9ff0ff"); disc(g, x + 7, y - 5, 1.5, "#d6a3ff"); } break;
    case "jungle": if (roll > 0.9) flowers(g, x, y, roll, 2, ["#ff5d8f", "#ffb703"]); else if (roll < 0.08) { g.strokeStyle = "#3e8a3e"; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 6, y + 6); g.quadraticCurveTo(x, y - 8, x + 6, y + 6); g.stroke(); } break;
    case "swamp": if (roll < 0.25) { g.strokeStyle = "#6f8a4a"; g.lineWidth = 2; g.beginPath(); for (let f = -1; f <= 1; f++) { g.moveTo(x + f * 4, y + 8); g.lineTo(x + f * 6, y - 8); } g.stroke(); } else if (roll > 0.93) { g.fillStyle = "rgba(40,70,50,0.6)"; g.beginPath(); g.ellipse(x, y, 12, 6, 0, 0, 7); g.fill(); } break;
    case "tundra": if (roll > 0.9) { g.fillStyle = "#c9d4c4"; g.fillRect(x - 5, y, 10, 3); } break;
    case "meadow": if (roll < 0.05) disc(g, x, y, 6 + roll * 60, "#4e8a34"); else if (roll < 0.12 + 0.1 * (1 - d)) flowers(g, x, y, roll, 3, MEADOW_FLOWERS); break;
    case "flower_field": if (roll < 0.55) flowers(g, x, y, roll, 6, FIELD_FLOWERS); break;
    case "heath": if (roll < 0.3) { disc(g, x, y, 5 + roll * 10, "#6e5a6a"); flowers(g, x, y, roll, 3, ["#c77dba", "#e0a3d6"]); } break;
    case "savanna": if (roll < 0.05) disc(g, x, y, 6, "#8a8a3c"); else if (roll > 0.85) { g.strokeStyle = "#b39c4a"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y + 5); g.lineTo(x - 3, y - 5); g.moveTo(x, y + 5); g.lineTo(x + 3, y - 5); g.stroke(); } break;
    case "desert": if (roll < 0.012) { g.fillStyle = "#4f7d3a"; g.fillRect(x - 3, y - 14, 6, 22); g.fillRect(x - 10, y - 6, 7, 4); g.fillRect(x - 10, y - 12, 4, 8); g.fillRect(x + 3, y - 2, 7, 4); g.fillRect(x + 6, y - 8, 4, 8); } else if (roll > 0.9) { g.strokeStyle = "rgba(160,120,60,0.35)"; g.lineWidth = 2; g.beginPath(); g.arc(x, y + 12, 14, 3.6, 5.8); g.stroke(); } break;
    case "badlands": if (roll < 0.03) hoodoo(g, x, y, 0.7 + roll * 8); break;
    case "dry_wash": if (roll < 0.3) { g.fillStyle = "#a99070"; g.fillRect(x - 6, y, 3, 3); g.fillRect(x + 4, y - 4, 2, 2); g.fillRect(x, y + 6, 3, 2); } break;
    case "beach": if (roll < 0.02) { g.fillStyle = "#f4f1de"; g.fillRect(x, y, 4, 3); } else if (roll < 0.03) { g.fillStyle = "#8b6b4a"; g.fillRect(x - 10, y, 20, 3); } break;
    case "stream": if (roll < 0.15) { g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 2; g.beginPath(); g.arc(x, y + 4, 6, 3.6, 5.8); g.stroke(); } break;
    case "sea": case "lake": if (roll < 0.03) { g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 2; g.beginPath(); g.arc(x, y + 6, 8, 3.6, 5.8); g.stroke(); } break;
    case "ash": if (roll > 0.97) disc(g, x, y, 2, "#ff7b3a"); break;
    case "lava": if (roll < 0.2) { g.fillStyle = "#ffd166"; g.fillRect(x - 3, y - 3, 6, 6); } break;
  }
}

/** Landmark drawn centred at (x, y) in canvas pixels. One tile = 32 px. */
export function drawLandmark(g: G, l: Landmark, x: number, y: number, v: number) {
  switch (l.kind) {
    case "standing_stones":
      for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2 + v; const sx = x + Math.cos(a) * 52, sy = y + Math.sin(a) * 36; shadow(g, sx + 5, sy + 10, 10, 4); g.fillStyle = "#8d8f9a"; g.fillRect(sx - 6, sy - 22, 12, 30); g.fillStyle = "#a9abb6"; g.fillRect(sx - 6, sy - 22, 5, 30); }
      g.fillStyle = "#7a7c86"; g.fillRect(x - 16, y - 6, 32, 12); break;
    case "ruined_tower":
      shadow(g, x + 10, y + 30, 56, 18); disc(g, x, y, 46, "#8a857c"); disc(g, x, y, 30, "#5e5a54"); disc(g, x, y, 26, "#7a6f5e");
      g.fillStyle = "#a39d92"; g.fillRect(x - 46, y - 10, 14, 40); g.fillRect(x + 30, y - 30, 16, 26);
      for (let k = 0; k < 9; k++) rock(g, x - 60 + ((k * 37 + v * 99) % 120), y + 40 + ((k * 13) % 24), 0.45, "#8a857c"); break;
    case "ancient_tree":
      shadow(g, x + 14, y + 30, 80, 30); g.fillStyle = "#4a2f1a"; g.fillRect(x - 12, y - 10, 24, 40);
      g.fillRect(x - 28, y + 22, 20, 6); g.fillRect(x + 8, y + 24, 22, 6);
      disc(g, x, y - 36, 70, l.region === "autumn_wood" ? "#c0602a" : l.region === "birch_wood" ? "#7fb04a" : "#1f5a24");
      disc(g, x - 24, y - 58, 34, "rgba(255,255,255,0.12)"); disc(g, x + 30, y - 10, 30, "rgba(0,0,0,0.12)"); break;
    case "camp":
      shadow(g, x + 4, y + 24, 44, 12); g.fillStyle = "#cbb99a"; g.beginPath(); g.moveTo(x - 40, y + 20); g.lineTo(x - 14, y - 22); g.lineTo(x + 12, y + 20); g.fill();
      g.fillStyle = "#3a2c1e"; g.beginPath(); g.moveTo(x - 20, y + 20); g.lineTo(x - 14, y + 2); g.lineTo(x - 8, y + 20); g.fill();
      disc(g, x + 36, y + 12, 14, "#6f6861"); disc(g, x + 36, y + 12, 9, "#3a3430"); g.fillStyle = "#6b4a2e"; g.fillRect(x + 20, y + 30, 34, 7); break;
    case "fairy_ring":
      disc(g, x, y, 54, "rgba(160,255,200,0.10)");
      for (let k = 0; k < 13; k++) { const a = k / 13 * Math.PI * 2; mushroom(g, x + Math.cos(a) * 46, y + Math.sin(a) * 32, 0.55, k % 3 ? "#d94f3d" : "#f4f1de"); } break;
    case "giant_mushroom":
      shadow(g, x + 10, y + 34, 60, 16); g.fillStyle = "#e6dfcf"; g.fillRect(x - 14, y - 20, 28, 56);
      g.fillStyle = "#7b5ea7"; g.beginPath(); g.ellipse(x, y - 22, 64, 38, 0, Math.PI, 0); g.fill();
      for (let k = 0; k < 7; k++) disc(g, x - 44 + k * 15, y - 34 + ((k * 13) % 14), 4, "#d6c3ff"); disc(g, x, y - 22, 80, "rgba(160,120,255,0.08)"); break;
    case "shrine":
      shadow(g, x + 6, y + 28, 46, 12); g.fillStyle = "#9a958a"; g.fillRect(x - 40, y - 10, 80, 40); g.fillStyle = "#b5b0a5"; g.fillRect(x - 32, y - 4, 64, 28);
      g.fillStyle = "#8d8f9a"; g.fillRect(x - 6, y - 40, 12, 44); disc(g, x, y - 46, 10, "#78dcff"); disc(g, x, y - 46, 22, "rgba(120,220,255,0.2)"); break;
    case "cave":
      shadow(g, x + 8, y + 30, 64, 16); g.fillStyle = "#6f6861"; g.beginPath(); g.ellipse(x, y + 10, 64, 46, 0, Math.PI, 0); g.fill();
      g.fillStyle = "#857d74"; g.beginPath(); g.ellipse(x - 14, y, 40, 32, 0, Math.PI, 0); g.fill();
      g.fillStyle = "#14110f"; g.beginPath(); g.ellipse(x, y + 10, 24, 26, 0, Math.PI, 0); g.fill(); break;
    case "cairn":
      for (let k = 0; k < 5; k++) { const w = 34 - k * 6; g.fillStyle = k % 2 ? "#8d8f9a" : "#767880"; g.beginPath(); g.ellipse(x, y + 12 - k * 11, w, 8, 0, 0, 7); g.fill(); } break;
    case "shipwreck":
      shadow(g, x + 10, y + 20, 74, 16); g.fillStyle = "#6b4a2e"; g.beginPath(); g.moveTo(x - 70, y); g.quadraticCurveTo(x - 10, y + 40, x + 66, y - 6); g.lineTo(x + 50, y - 20); g.quadraticCurveTo(x - 10, y + 10, x - 60, y - 16); g.fill();
      g.strokeStyle = "#4a3020"; g.lineWidth = 3; for (let k = -40; k <= 40; k += 16) { g.beginPath(); g.moveTo(x + k, y - 6); g.lineTo(x + k + 4, y + 14); g.stroke(); }
      g.fillStyle = "#5a3d24"; g.save(); g.translate(x + 10, y - 4); g.rotate(-0.9); g.fillRect(0, -3, 70, 6); g.restore(); break;
    case "oasis":
      g.fillStyle = "#8db255"; g.beginPath(); g.ellipse(x, y, 74, 48, 0, 0, 7); g.fill();
      g.fillStyle = "#3a8fb7"; g.beginPath(); g.ellipse(x, y + 4, 46, 26, 0, 0, 7); g.fill(); g.strokeStyle = "rgba(255,255,255,0.4)"; g.lineWidth = 2; g.beginPath(); g.arc(x - 8, y + 6, 10, 3.6, 5.8); g.stroke();
      for (const [dx, dy] of [[-52, -20], [50, -26], [40, 34]]) { g.fillStyle = "#7a5a32"; g.fillRect(x + dx - 2, y + dy - 18, 4, 26); for (let a = 0; a < 5; a++) { g.save(); g.translate(x + dx, y + dy - 18); g.rotate(a * 1.26); g.fillStyle = "#3e8a3e"; g.fillRect(0, -3, 20, 6); g.restore(); } } break;
    case "bones":
      g.strokeStyle = "#ece6d6"; g.lineWidth = 5; g.lineCap = "round";
      g.beginPath(); g.moveTo(x - 60, y); g.lineTo(x + 50, y + 6); g.stroke();
      for (let k = -40; k <= 30; k += 14) { g.beginPath(); g.arc(x + k, y + 2, 20, 3.5, 5.9); g.stroke(); }
      disc(g, x + 60, y + 4, 12, "#ece6d6"); g.lineCap = "butt"; break;
    case "arch":
      shadow(g, x + 8, y + 26, 64, 14); g.fillStyle = "#a9553a"; g.fillRect(x - 56, y - 40, 22, 66); g.fillRect(x + 34, y - 40, 22, 66);
      g.beginPath(); g.ellipse(x, y - 40, 56, 22, 0, Math.PI, 0); g.fill(); g.fillStyle = "#c97a52"; g.fillRect(x - 56, y - 40, 8, 66); break;
    case "frozen_statue":
      shadow(g, x + 6, y + 26, 24, 8); g.fillStyle = "#b9d9ea"; g.fillRect(x - 18, y + 10, 36, 16);
      g.fillStyle = "#cfe8f5"; g.fillRect(x - 9, y - 26, 18, 38); disc(g, x, y - 34, 10, "#cfe8f5"); g.fillRect(x + 9, y - 20, 16, 6);
      g.fillStyle = "rgba(255,255,255,0.6)"; g.fillRect(x - 7, y - 24, 4, 30); break;
    case "hut":
      shadow(g, x + 8, y + 32, 48, 12); g.fillStyle = "#6b4a2e"; g.fillRect(x - 34, y - 6, 68, 40);
      g.fillStyle = "#4e6b3a"; g.beginPath(); g.moveTo(x - 44, y); g.lineTo(x, y - 40); g.lineTo(x + 44, y); g.fill();
      g.fillStyle = "#2a1c10"; g.fillRect(x - 8, y + 12, 16, 22); g.fillStyle = "#f2cc8f"; g.fillRect(x + 16, y + 8, 10, 8); break;
    case "old_well":
      shadow(g, x + 4, y + 22, 30, 8); disc(g, x, y + 6, 24, "#8d8f9a"); disc(g, x, y + 6, 16, "#1d2a35");
      g.fillStyle = "#5b3b22"; g.fillRect(x - 24, y - 30, 5, 36); g.fillRect(x + 19, y - 30, 5, 36);
      g.fillStyle = "#9c4a3a"; g.beginPath(); g.moveTo(x - 32, y - 26); g.lineTo(x, y - 46); g.lineTo(x + 32, y - 26); g.fill(); break;
    case "buried_pillar":
      g.save(); g.translate(x, y); g.rotate(0.35); shadow(g, 10, 30, 30, 8); g.fillStyle = "#d8c49a"; g.fillRect(-12, -46, 24, 76);
      g.fillStyle = "#b8a47a"; for (let k = -40; k < 30; k += 12) g.fillRect(-12, k, 24, 2); g.fillStyle = "#e8d8b0"; g.fillRect(-16, -50, 32, 8); g.restore();
      g.fillStyle = "#e0c07a"; g.beginPath(); g.ellipse(x + 10, y + 26, 40, 12, 0, 0, 7); g.fill(); break;
  }
}

/** A sprite that stands up out of the ground (drawn by the scene, depth-sorted by its foot). World pixels. */
export interface Tall { frame: string; group: string; x: number; y: number; scale: number; foot: number; node?: string }
export interface ChunkArt { canvas: HTMLCanvasElement; regions: Uint8Array; landmarks: Landmark[]; nodes: ResourceNode[]; tall: Tall[]; water: number[] }

function softShadow(g: G, x: number, y: number, rx: number, ry: number, a: number) {
  g.save(); g.translate(x, y); g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx); gr.addColorStop(0, `rgba(20,30,50,${a})`); gr.addColorStop(1, "rgba(20,30,50,0)");
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, 7); g.fill(); g.restore();
}

/** Szadi version of a tree or rock. Trees in full/young stage come back as a Tall sprite; the rest is drawn into the ground. */
function drawResourceArt(g: G, n: ResourceNode, stage: NodeStage, x: number, y: number, wx: number, wy: number, tall: Tall[]): boolean {
  const v = n.size;
  if (n.kind === "rock") {
    const f = pickFrame("rock", v)!;
    softShadow(g, x + 4, y + 4, 18, 7, 0.3);
    blit(g, f, x, y + 6, stage === "bare" ? 0.5 : 0.62 + v * 0.3, 0, stage === "bare" ? 0.8 : 1);
    return true;
  }
  if (stage === "stump") { blit(g, pickFrame("stump", v)!, x, y + 8, 0.7); return true; }
  if (stage === "sapling") { blit(g, pickFrame("sprout", v)!, x, y + 6, 1.6); return true; }
  const [group, k] = treeGroup(n.region, v);
  const scale = k * (stage === "young" ? 0.55 : 0.92 + v * 0.16);
  softShadow(g, x + 6 * scale, y + 4 * scale, 30 * scale, 11 * scale, 0.28);
  tall.push({ frame: `${group}#0`, group, x: wx, y: wy, scale, foot: footOf(group), node: n.id });
  return true;
}

/** Cosmetic Szadi props for the art regions. */
function decorateArt(g: G, r: RegionId, x: number, y: number, roll: number): boolean {
  if (ANY_WATER.has(r)) return true;
  const k = (roll * 997) % 1;
  const sc = SCATTER[r];
  if (sc) { if (roll < sc[1]) blit(g, pickFrame(sc[0], k)!, x, y + 8, sc[2]); return true; }
  if (WOODS.has(r)) {
    if (roll < 0.1) blit(g, pickFrame("bush", k)!, x, y + 8, 0.8);
    else if (roll < 0.3) blit(g, pickFrame("sprout", k)!, x, y + 6);
  } else if (MEADOWS.has(r)) {
    const fl = r === "flower_field" ? 0.55 : 0.2;
    if (roll < fl) blit(g, pickFrame("flower", k)!, x, y + 6);
    else if (roll < fl + 0.025) blit(g, pickFrame("flower_bush", k)!, x, y + 8, 0.8);
    else if (roll < fl + 0.06) blit(g, pickFrame("bush", k)!, x, y + 8, 0.7);
  }
  return true;
}

/** Draws a chunk in one go (used where a quick redraw is needed). */
export function drawChunk(...a: Parameters<typeof drawChunkSteps>): ChunkArt {
  const it = drawChunkSteps(...a); let r = it.next(); while (!r.done) r = it.next(); return r.value;
}

/** Draws a chunk in small steps: the caller runs it a few milliseconds per frame, so walking never stalls. */
export function* drawChunkSteps(world: World, seedInt: number, cx: number, cy: number, CHUNK: number, TILE: number,
  regionList: RegionId[], regionRgb: Map<RegionId, number[]>, start: { x: number; y: number }, stageOf: (n: ResourceNode) => NodeStage): Generator<void, ChunkArt> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = CHUNK * TILE;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const H = new Float32Array((CHUNK + 2) * (CHUNK + 2));
  for (let j = 0; j < CHUNK + 2; j++) for (let i = 0; i < CHUNK + 2; i++) H[j * (CHUNK + 2) + i] = world.height(x0 + i - 1, y0 + j - 1);
  const reg = new Uint8Array(CHUNK * CHUNK);
  const lms = landmarksIn(world, x0 - 5, y0 - 5, x0 + CHUNK + 5, y0 + CHUNK + 5, start);
  const nearLandmark = (tx: number, ty: number) => lms.some((l) => Math.abs(l.x - tx) < 3.5 && Math.abs(l.y - ty) < 3);
  const decor: [number, number, RegionId, number, number][] = [];
  const tall: Tall[] = [];
  const P = CHUNK + 2, preg: RegionId[] = new Array(P * P);
  if (ART) for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) preg[j * P + i] = world.sample(x0 + i - 1, y0 + j - 1).region;
  const play = new Int8Array(P * P); if (ART) for (let k = 0; k < P * P; k++) play[k] = layerOf(preg[k]);
  const layerAt = (i: number, j: number) => play[(j + 1) * P + (i + 1)];
  const road = (i: number, j: number) => townRoad(x0 + i - start.x, y0 + j - start.y);
  const roll = (salt: number, tx: number, ty: number) => hash2(seedInt ^ salt, tx, ty);
  const nodes: ResourceNode[] = [];
  const nearTown = (tx: number, ty: number) => Math.abs(tx - start.x) < 12 && Math.abs(ty - start.y) < 12;
  for (let j = 0; j < CHUNK; j++) {
    for (let i = 0; i < CHUNK; i++) {
      const tx = x0 + i, ty = y0 + j;
      const r = world.sample(tx, ty).region;
      reg[j * CHUNK + i] = regionList.indexOf(r);
      const h = (a: number, b: number) => H[(j + 1 + b) * (CHUNK + 2) + (i + 1 + a)];
      const d = world.cover(tx, ty);
      const slope = 1 - ((h(1, 0) - h(-1, 0)) + (h(0, 1) - h(0, -1))) * 260;
      const jit = 0.95 + hash2(seedInt, tx, ty) * 0.08;
      if (ART) {
        // Szadi ground: own fill, or (at a border with a lower material) the lower one's fill under our ragged edge.
        const px = i * TILE, py = j * TILE, L = layerAt(i, j), name = layerName(L);
        const key = blob((a, b) => layerAt(i + a, j + b) >= L);
        const over = key === "1111" ? null : ART.groups[`${name}_over:${key}`];
        if (over) {
          let under = -1;
          for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const l2 = layerAt(i + a, j + b); if (l2 < L && l2 > under) under = l2; }
          tileAt(g, pickFrame(`${layerName(under < 0 ? L : under)}_fill`, roll(0xf100, tx, ty))!, px, py);
          tileAt(g, over[Math.floor(roll(0xf102, tx, ty) * over.length)], px, py);
        } else tileAt(g, pickFrame(`${name}_fill`, roll(0xf101, tx, ty))!, px, py);
        if (r === "deep_sea") { g.fillStyle = "rgba(14,40,80,0.35)"; g.fillRect(px, py, TILE, TILE); }
      } else {
        // Placeholder ground in 2×2 quarter cells, each sampled on its own, so region borders don't step tile by tile.
        const Q = TILE / 2;
        for (let q = 0; q < 4; q++) {
          const qx = q & 1, qy = q >> 1;
          const qr = world.sample(tx + 0.25 + qx * 0.5, ty + 0.25 + qy * 0.5).region;
          const [cr, cg, cb] = regionRgb.get(qr)!;
          const water = !isWalkable(qr) || qr === "stream";
          const shade = water ? (qr === "stream" ? 1 : 1 + h(0, 0) * 1.5) : slope;
          const patch = water ? 1 : 1.07 - 0.16 * d; // groves darker, clearings lighter
          const k = Math.max(0.55, Math.min(1.4, shade)) * jit * patch;
          g.fillStyle = `rgb(${cr * k | 0},${cg * k | 0},${cb * k | 0})`;
          g.fillRect(i * TILE + qx * Q, j * TILE + qy * Q, Q, Q);
        }
      }
      if (ART && road(i, j)) {
        const key = blob((a, b) => road(i + a, j + b));
        tileAt(g, key === "1111" ? pickFrame("dirt_fill", roll(0xf104, tx, ty))! : `dirt_over:${key}#0`, i * TILE, j * TILE);
      }
      if (nearLandmark(tx, ty)) continue;
      const n = nearTown(tx, ty) ? null : nodeAtTile(world, tx, ty, r, d);
      if (n) nodes.push(n); else decor.push([i, j, r, hash2(seedInt ^ 0xc05e, tx, ty), d]);
    }
    if ((j & 3) === 3) yield;
  }
  // Small cosmetics first, then trees and rocks row by row so lower ones overlap higher ones.
  yield;
  for (const [i, j, r, roll, d] of decor) {
    const [ox, oy] = decorOffset(seedInt, x0 + i, y0 + j);
    const x = (i + 0.5 + ox) * TILE, y = (j + 0.5 + oy) * TILE;
    if (ART && road(i, j)) continue;
    if (!(ART && decorateArt(g, r, x, y, roll))) decorate(g, r, x, y, roll, d);
  }
  yield;
  for (const n of nodes) {
    const [ox, oy] = decorOffset(seedInt, n.x, n.y);
    const x = (n.x - x0 + 0.5 + ox) * TILE, y = (n.y - y0 + 0.5 + oy) * TILE;
    if (!(ART && drawResourceArt(g, n, stageOf(n), x, y, x + x0 * TILE, y + y0 * TILE, tall))) drawResource(g, n, stageOf(n), x, y);
  }
  for (const l of lms) drawLandmark(g, l, (l.x - x0 + 0.5) * TILE, (l.y - y0 + 0.5) * TILE, hash2(seedInt, l.x, l.y));
  const water: number[] = [];
  if (ART) {
    yield;
    yield* bakeCanopy(g, world, seedInt, x0, y0, CHUNK, TILE);
    for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) if (ANY_WATER.has(regionList[reg[j * CHUNK + i]])) water.push(i, j);
  }
  return { canvas, regions: reg, landmarks: lms, nodes, tall, water };
}

// ---------- Baked light (Stage 2): cooler shade under the woods with dappled sunlight breaking through ----------
let dappleNoise: ((x: number, y: number) => number) | null = null;
function* bakeCanopy(g: G, world: World, seedInt: number, x0: number, y0: number, CHUNK: number, TILE: number) {
  const PAD = 4, N = CHUNK + PAD * 2;
  let m = new Float32Array(N * N), any = false;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (WOODS.has(world.sample(x0 + i - PAD, y0 + j - PAD).region)) { m[j * N + i] = 1; any = true; }
  if (!any) return;
  // Two box-blur passes (radius 2 tiles) so the shade fades in over a few tiles at the wood's edge.
  for (let pass = 0; pass < 2; pass++) {
    const t = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let a = 0, c = 0; for (let k = -2; k <= 2; k++) { const ii = i + k; if (ii >= 0 && ii < N) { a += m[j * N + ii]; c++; } } t[j * N + i] = a / c; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let a = 0, c = 0; for (let k = -2; k <= 2; k++) { const jj = j + k; if (jj >= 0 && jj < N) { a += t[jj * N + i]; c++; } } m[j * N + i] = a / c; }
  }
  // Shade: multiply by (1 - 0.18·canopy·[1, 0.9, 0.7]), drawn from a tile-sized map scaled up smoothly.
  const sc = document.createElement("canvas"); sc.width = sc.height = N;
  const sg = sc.getContext("2d")!; const sd = sg.createImageData(N, N);
  for (let k = 0; k < N * N; k++) { const c = m[k]; sd.data[k * 4] = 255 * (1 - 0.18 * c); sd.data[k * 4 + 1] = 255 * (1 - 0.162 * c); sd.data[k * 4 + 2] = 255 * (1 - 0.126 * c); sd.data[k * 4 + 3] = 255; }
  sg.putImageData(sd, 0, 0);
  yield;
  g.save(); g.imageSmoothingEnabled = true; g.globalCompositeOperation = "multiply";
  g.drawImage(sc, -(PAD - 0.5) * TILE, -(PAD - 0.5) * TILE, N * TILE, N * TILE);
  // Dappled light: soft spots of warm sun (screen-added), only where the canopy is.
  dappleNoise ??= makeSimplex(seedInt ^ 0xda991e);
  const F = 4, D = (CHUNK * TILE) / F, dc = document.createElement("canvas"); dc.width = dc.height = D;
  const dg = dc.getContext("2d")!; const dd = dg.createImageData(D, D);
  const canopyAt = (tx: number, ty: number) => { // bilinear in the tile map (tile centres)
    const fx = tx + PAD - 0.5, fy = ty + PAD - 0.5, ix = Math.max(0, Math.min(N - 2, Math.floor(fx))), iy = Math.max(0, Math.min(N - 2, Math.floor(fy)));
    const ux = fx - ix, uy = fy - iy;
    return (m[iy * N + ix] * (1 - ux) + m[iy * N + ix + 1] * ux) * (1 - uy) + (m[(iy + 1) * N + ix] * (1 - ux) + m[(iy + 1) * N + ix + 1] * ux) * uy;
  };
  for (let j = 0; j < D; j++) for (let i = 0; i < D; i++) {
    if (i === 0 && (j & 31) === 31) yield;
    const wx = x0 * TILE + i * F, wy = y0 * TILE + j * F;
    const c = canopyAt((i * F) / TILE, (j * F) / TILE); if (c < 0.05) continue;
    const n = (dappleNoise(wx / 52, wy / 52) * 0.5 + 0.5) * 0.7 + (dappleNoise(wx / 19 + 31, wy / 19) * 0.5 + 0.5) * 0.3;
    const v = Math.max(0, Math.min(1, (n - 0.58) * 6)) * c; if (v <= 0) continue;
    const o = (j * D + i) * 4; dd.data[o] = 41 * v; dd.data[o + 1] = 33 * v; dd.data[o + 2] = 13 * v; dd.data[o + 3] = 255;
  }
  dg.putImageData(dd, 0, 0);
  g.globalCompositeOperation = "lighter"; g.drawImage(dc, 0, 0, CHUNK * TILE, CHUNK * TILE);
  g.restore();
}
