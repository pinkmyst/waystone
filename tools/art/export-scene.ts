import { readFileSync, writeFileSync } from "node:fs";
import { createWorld } from "../../packages/shared/src/world/generator.ts";
import { findStartTown, landmarksIn } from "../../packages/shared/src/world/layout.ts";
import { nodesInRect } from "../../packages/shared/src/world/nodes.ts";
const w = createWorld("waystone", 24000, JSON.parse(readFileSync("content/base/worldgen.json", "utf8"))); const st = findStartTown(w);
const W = 60, H = 34;
const cls = (r: string) => (["forest", "deep_forest", "birch_wood", "autumn_wood", "jungle", "swamp", "taiga", "fungal_wood"].includes(r) ? "D" : ["stream", "lake", "sea", "deep_sea"].includes(r) ? "W" : "L");
let best: any = null;
for (let oy = -700; oy <= 700; oy += 10) for (let ox = -700; ox <= 700; ox += 10) {
  const x0 = st.x + ox, y0 = st.y + oy;
  let d = 0, wt = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const c = cls(w.sample(x0 + x, y0 + y).region); if (c === "D") d++; if (c === "W") wt++; }
  const n = (W / 2) * (H / 2), score = -Math.abs(d / n - 0.4) + (wt > 6 && wt < 60 ? 0.15 : 0);
  if (!best || score > best.score) best = { score, x0, y0, d: d / n, wt };
}
const { x0, y0 } = best;
const grid: string[] = [], regs: string[][] = [];
for (let y = 0; y <= H; y++) { let row = ""; const rr: string[] = []; for (let x = 0; x <= W; x++) { const r = w.sample(x0 + x, y0 + y).region; row += cls(r); rr.push(r); } grid.push(row); regs.push(rr); }
const nodes = nodesInRect(w, x0 - 2, y0 - 2, x0 + W + 2, y0 + H + 4, st).map((n) => ({ ...n, x: n.x - x0, y: n.y - y0, cover: w.cover(n.x, n.y) }));
writeFileSync("/tmp/scene.json", JSON.stringify({ x0, y0, W, H, town: { x: st.x - x0, y: st.y - y0 }, grid, regs, nodes, best }));
console.log(best, grid.join("\n"));
