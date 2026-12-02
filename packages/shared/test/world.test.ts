// Determinism and sanity checks for the continent generator. Run: npx tsx --test packages/shared/test/world.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWorld } from "../src/world/generator.js";
import { findStartTown, isWalkable } from "../src/world/layout.js";

const cfg = JSON.parse(readFileSync("content/base/worldgen.json", "utf8"));

test("same seed gives the same land", () => {
  const a = createWorld("waystone", 36000, cfg), b = createWorld("waystone", 36000, cfg);
  for (let i = 0; i < 2000; i++) {
    const x = (i * 7919) % 36000, y = (i * 104729) % 36000;
    assert.deepEqual(a.sample(x, y), b.sample(x, y));
  }
});

test("different seeds give different land", () => {
  const a = createWorld("waystone", 36000, cfg), b = createWorld("ember", 36000, cfg);
  let diff = 0;
  for (let i = 0; i < 500; i++) {
    const x = (i * 7919) % 36000, y = (i * 104729) % 36000;
    if (a.sample(x, y).region !== b.sample(x, y).region) diff++;
  }
  assert.ok(diff > 100, `only ${diff} of 500 tiles differ`);
});

test("world edge is always sea", () => {
  const w = createWorld("waystone", 36000, cfg);
  for (let i = 0; i < 36000; i += 500) {
    for (const [x, y] of [[i, 5], [i, 35995], [5, i], [35995, i]]) assert.ok(w.height(x, y) < cfg.seaLevel);
  }
});

test("starting town is on walkable meadow", () => {
  const w = createWorld("waystone", 36000, cfg);
  const s = findStartTown(w);
  const t = w.sample(s.x, s.y);
  assert.equal(t.region, "meadow");
  assert.ok(isWalkable(t.region));
});
