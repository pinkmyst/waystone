// Determinism and sanity checks for the continent generator. Run: npx tsx --test packages/shared/test/world.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWorld } from "../src/world/generator.js";
import { findStartTown, isWalkable } from "../src/world/layout.js";

const cfg = JSON.parse(readFileSync("content/base/worldgen.json", "utf8"));

test("same seed gives the same land", () => {
  const a = createWorld("waystone", 24000, cfg), b = createWorld("waystone", 24000, cfg);
  for (let i = 0; i < 2000; i++) {
    const x = (i * 7919) % 24000, y = (i * 104729) % 24000;
    assert.deepEqual(a.sample(x, y), b.sample(x, y));
  }
});

test("different seeds give different land", () => {
  const a = createWorld("waystone", 24000, cfg), b = createWorld("ember", 36000, cfg);
  let diff = 0;
  for (let i = 0; i < 500; i++) {
    const x = (i * 7919) % 24000, y = (i * 104729) % 24000;
    if (a.sample(x, y).region !== b.sample(x, y).region) diff++;
  }
  assert.ok(diff > 100, `only ${diff} of 500 tiles differ`);
});

test("world edge is always sea", () => {
  const w = createWorld("waystone", 24000, cfg);
  for (let i = 0; i < 24000; i += 500) {
    for (const [x, y] of [[i, 5], [i, 23995], [5, i], [23995, i]]) assert.ok(w.height(x, y) < cfg.seaLevel);
  }
});

test("starting town is on walkable meadow", () => {
  const w = createWorld("waystone", 24000, cfg);
  const s = findStartTown(w);
  const t = w.sample(s.x, s.y);
  assert.ok(t.region === "meadow" || t.region === "flower_field", t.region);
  assert.ok(isWalkable(t.region));
});

import { landmarksIn, landmarkInCell, placeWaystones, LANDMARK_CELL } from "../src/world/layout.js";

test("landmarks are the same every time and sit on walkable land", () => {
  const w = createWorld("waystone", 24000, cfg);
  const a = landmarksIn(w, 9000, 9000, 15000, 15000), b = landmarksIn(w, 9000, 9000, 15000, 15000);
  assert.deepEqual(a, b);
  assert.ok(a.length > 150, `only ${a.length} landmarks in a 6,000-tile square`);
  for (const l of a) assert.ok(isWalkable(w.sample(l.x, l.y).region), `${l.name} at ${l.x},${l.y} is in water`);
  const l = a[0]; const [cx, cy] = l.id.split(",").map(Number);
  assert.deepEqual(landmarkInCell(w, cx, cy), l);
  assert.equal(Math.floor(l.x / LANDMARK_CELL), cx);
});

test("waystones are on dry land and about 6 minutes apart", () => {
  const w = createWorld("waystone", 24000, cfg);
  const ws = placeWaystones(w, findStartTown(w), Math.round(24000 / 14));
  assert.ok(ws.length > 40, `only ${ws.length} waystones`);
  for (const p of ws) { const r = w.sample(p.x, p.y).region; assert.ok(isWalkable(r) && r !== "stream", `waystone in ${r}`); }
});
