// Gathering rules: content check, node placement, skills, depletion and regrowth, rare drops, backpack.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWorld } from "../src/world/generator.js";
import { findStartTown } from "../src/world/layout.js";
import { nodesInRect, nodeAtTile, type ResourceNode } from "../src/world/nodes.js";
import { makeRichness } from "../src/world/richness.js";
import { mulberry32 } from "../src/world/noise.js";
import { loadContent, validateContent } from "../src/rules/content.js";
import { gatherOnce, nodeNow, chargesOf, rollMaterial, itemWeight, type Gatherer, type NodeDelta } from "../src/rules/gather.js";
import { gainChance, rollGain } from "../src/rules/skills.js";
import { addItems, packWeight } from "../src/rules/inventory.js";

const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const content = loadContent(json("content/base/materials.json"), json("content/base/gathering.json"), json("content/rulesets/classic.json"));
const world = createWorld("waystone", 24000, json("content/base/worldgen.json"));
const start = findStartTown(world);
const richness = makeRichness("waystone");
const newGatherer = (skill = 0): Gatherer => ({ skills: { lumberjacking: skill * 10, mining: skill * 10 }, pack: { stacks: [] }, misses: {} });

test("content passes the validator", () => {
  assert.deepEqual(validateContent(content), []);
});

test("validator catches broken content", () => {
  const bad = structuredClone(json("content/base/gathering.json"));
  bad.tables.tree.meadow.rare.unobtainium = 0.1;
  bad.tables.rock.mountain.base = "oak";
  const errs = validateContent(loadContent(json("content/base/materials.json"), bad, json("content/rulesets/classic.json")));
  assert.ok(errs.some((e) => e.includes("unobtainium")));
  assert.ok(errs.some((e) => e.includes("mountain: base oak is wood")));
});

test("nodes are the same every time, match their region, and keep clear of town", () => {
  const a = nodesInRect(world, start.x - 300, start.y - 300, start.x + 300, start.y + 300, start);
  const b = nodesInRect(world, start.x - 300, start.y - 300, start.x + 300, start.y + 300, start);
  assert.deepEqual(a, b);
  assert.ok(a.filter((n) => n.kind === "tree").length > 1000, "too few trees near town");
  for (const n of a.slice(0, 500)) assert.equal(world.sample(n.x, n.y).region, n.region);
  assert.ok(a.every((n) => !(Math.abs(n.x - start.x) < 12 && Math.abs(n.y - start.y) < 12)));
  // Every node sits in a region that has a gathering table.
  for (const n of a) assert.ok(content.gathering.tables[n.kind][n.region], `${n.kind} in ${n.region} has no table`);
});

test("skills rise by use, slower when high, and stop at the area's challenge", () => {
  assert.ok(gainChance(10, 55, content.ruleset) > gainChance(50, 55, content.ruleset));
  assert.equal(gainChance(55, 55, content.ruleset), 0);
  const s = { lumberjacking: 0 }; const rand = mulberry32(1);
  for (let i = 0; i < 20000; i++) rollGain(s, "lumberjacking", 40, content.ruleset, rand);
  assert.equal(s.lumberjacking, 400, "should climb to exactly the challenge (40.0) and stop");
});

function findNode(kind: "tree" | "rock", region: string): ResourceNode {
  for (let r = 50; r < 8000; r += 40) for (let a = 0; a < 6.28; a += 0.2) {
    const x = Math.round(start.x + Math.cos(a) * r), y = Math.round(start.y + Math.sin(a) * r);
    const n = nodeAtTile(world, x, y);
    if (n && n.kind === kind && n.region === region) return n;
  }
  throw new Error(`no ${kind} in ${region}`);
}

test("a tree gives logs until empty, then stump → sapling → young → full again", () => {
  const n = findNode("tree", "forest");
  const g = newGatherer(30); const rand = mulberry32(7);
  const ctx = { content, seed: "waystone", now: 1000, rand, richness };
  let d: NodeDelta | undefined; let logs = 0;
  for (let i = 0; i < 200; i++) {
    const r = gatherOnce(ctx, n, d, g);
    if (r.outcome === "empty") break;
    if (r.outcome === "success") { logs++; d = r.delta ?? undefined; }
  }
  assert.equal(logs, chargesOf(content, "waystone", n));
  assert.equal(nodeNow(content, "waystone", n, d, 1000).stage, "stump");
  const T = content.ruleset.regrow.tree;
  assert.equal(nodeNow(content, "waystone", n, d, 1000 + T * 0.5).stage, "sapling");
  assert.equal(nodeNow(content, "waystone", n, d, 1000 + T * 0.8).stage, "young");
  const back = nodeNow(content, "waystone", n, d, 1000 + T);
  assert.equal(back.stage, "full"); assert.ok(back.expired);
});

test("rare tiers need the skill; masters in rich spots find them far more often", () => {
  const t = content.gathering.tables.tree.deep_forest!;
  const none = { amount: 0, favored: null };
  const roll = (skill: number, rich: { amount: number; favored: string | null }, n: number) => {
    const g = newGatherer(skill); const rand = mulberry32(42); const got: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const m = rollMaterial(content, t, skill, rich, g, rand).material.id; got[m] = (got[m] ?? 0) + 1; }
    return got;
  };
  const novice = roll(0, { amount: 1, favored: "starwood" }, 5000);
  assert.deepEqual(Object.keys(novice), ["oak"], "skill 0 only ever gets the base wood");
  const master = roll(100, none, 20000);
  const masterRich = roll(100, { amount: 1, favored: "starwood" }, 20000);
  assert.ok((masterRich.starwood ?? 0) > 5 * (master.starwood ?? 0) + 20, `rich ${masterRich.starwood} vs normal ${master.starwood}`);
  assert.ok((master.redwood ?? 0) > 0);
});

test("bad-luck protection raises the odds after misses and resets on a find", () => {
  const t = { base: "oak", challenge: 50, rare: { starwood: 0.001 } };
  const g = newGatherer(100); const always = () => 0.5;
  for (let i = 0; i < 10; i++) rollMaterial(content, t, 100, { amount: 0, favored: null }, g, always);
  assert.equal(g.misses.starwood, 10);
  rollMaterial(content, t, 100, { amount: 0, favored: null }, g, () => 0);
  assert.equal(g.misses.starwood, 0);
});

test("hidden rich spots are rare, fixed, and invisible to the world shape", () => {
  let rich = 0, total = 0;
  for (let i = 0; i < 4000; i++) {
    const x = 8000 + (i * 7919) % 8000, y = 8000 + (i * 104729) % 8000;
    total++; if (richness("wood", x, y, ["birch", "cedar", "starwood"]).amount > 0) rich++;
  }
  assert.ok(rich / total > 0.02 && rich / total < 0.15, `rich share ${(rich / total).toFixed(3)}`);
  assert.deepEqual(richness("ore", 12000, 12000, ["iron", "gold"]), makeRichness("waystone")("ore", 12000, 12000, ["iron", "gold"]));
});

test("the backpack refuses what it can't carry", () => {
  const w = itemWeight(content); const p = { stacks: [] };
  assert.equal(addItems(p, "log_oak", 200, w, 300), 150);
  assert.equal(packWeight(p, w), 300);
  assert.equal(addItems(p, "ore_copper", 1, w, 300), 0);
  const g = newGatherer(50); g.pack = p;
  const n = findNode("tree", "forest");
  let heavy = false;
  for (let i = 0; i < 50 && !heavy; i++) heavy = gatherOnce({ content, seed: "waystone", now: 0, rand: mulberry32(i), richness }, n, undefined, g).outcome === "too_heavy";
  assert.ok(heavy);
});

test("ore comes from rocks and the volcano gives obsidian to masters", () => {
  const t = content.gathering.tables.rock.ash!;
  const g = newGatherer(100); const rand = mulberry32(3); let obs = 0;
  for (let i = 0; i < 5000; i++) if (rollMaterial(content, t, 100, { amount: 0, favored: null }, g, rand).material.id === "obsidian") obs++;
  assert.ok(obs > 50, `obsidian ${obs}`);
  const rock = findNode("rock", "mountain");
  assert.equal(rock.kind, "rock");
});

test("forest trees are spaced for big sprites: none touching, about one per 3–4 tiles in groves", () => {
  const ns = nodesInRect(world, start.x - 300, start.y - 300, start.x + 300, start.y + 300, start).filter((n) => n.kind === "tree");
  const at = new Set(ns.map((n) => `${n.x},${n.y}`));
  for (const n of ns) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) assert.ok(!at.has(`${n.x + dx},${n.y + dy}`), `trees touch at ${n.x},${n.y}`);
  // Density over the wooded regions in a wider area (sampled every 7th column).
  const WOODS = new Set(["forest", "deep_forest", "birch_wood", "autumn_wood", "jungle", "taiga"]);
  let tiles = 0, trees = 0;
  for (let y = start.y - 1500; y <= start.y + 1500; y += 1) for (let x = start.x - 1500; x <= start.x + 1500; x += 7) {
    const r = world.sample(x, y).region; if (!WOODS.has(r)) continue;
    tiles++; if (nodeAtTile(world, x, y, r)?.kind === "tree") trees++;
  }
  const perTile = trees / Math.max(1, tiles);
  assert.ok(tiles > 2000, `test area needs woods (${tiles})`);
  assert.ok(perTile > 0.03 && perTile < 0.1, `wood density ${perTile.toFixed(3)} per tile`);
});
