// Gathering: one swing at a tree or rock. Pure rules; the caller supplies the dice (rand),
// the clock (now, in seconds) and stores the returned changes. The server will call the same code.
import { hash2, seedToInt } from "../world/noise.js";
import type { ResourceNode } from "../world/nodes.js";
import type { ResourceClass, Richness } from "../world/richness.js";
import type { Content, Material, RegionTable } from "./content.js";
import { addItems, type Backpack } from "./inventory.js";
import { rollGain, skillValue, successChance, type Skills } from "./skills.js";

/** Saved change to one node. Absent = untouched and full. */
export interface NodeDelta { left: number; lastAt: number; depletedAt?: number }
export type NodeStage = "full" | "stump" | "sapling" | "young" | "bare";

export interface Gatherer { skills: Skills; pack: Backpack; misses: Record<string, number> }

export interface GatherResult {
  outcome: "success" | "fail" | "empty" | "too_heavy" | "nothing_here";
  item?: string; material?: Material; rare?: boolean;
  skillUp?: { skill: string; value: number };
  depleted?: boolean;
  hint?: string;
  delta?: NodeDelta | null; // new delta to store (null = delete it)
}

export const itemId = (m: Material) => `${m.class === "wood" ? "log" : "ore"}_${m.id}`;
export const classOf = (n: ResourceNode): ResourceClass => (n.kind === "tree" ? "wood" : "ore");

export function tableFor(c: Content, n: ResourceNode): RegionTable | undefined {
  return c.gathering.tables[n.kind][n.region];
}

/** How many swings a full node holds (fixed per node, from the seed). */
export function chargesOf(c: Content, seed: string, n: ResourceNode): number {
  const [lo, hi] = c.gathering.nodes[n.kind].charges;
  return lo + Math.floor(hash2(seedToInt(seed) ^ 0xc4a6, n.x, n.y) * (hi - lo + 1));
}

export const regrowSeconds = (c: Content, n: ResourceNode) => c.ruleset.regrow[n.kind];

/**
 * What the node looks like and holds right now. Regrowth is worked out from timestamps,
 * so nothing has to run while nobody is around. `expired` means the delta can be deleted.
 */
export function nodeNow(c: Content, seed: string, n: ResourceNode, d: NodeDelta | undefined, now: number): { stage: NodeStage; left: number; expired: boolean } {
  const full = chargesOf(c, seed, n);
  if (!d) return { stage: "full", left: full, expired: false };
  const T = regrowSeconds(c, n);
  if (d.depletedAt !== undefined) {
    const f = (now - d.depletedAt) / T;
    if (f >= 1) return { stage: "full", left: full, expired: true };
    if (n.kind === "rock") return { stage: "bare", left: 0, expired: false };
    return { stage: f < 1 / 3 ? "stump" : f < 2 / 3 ? "sapling" : "young", left: 0, expired: false };
  }
  if (now - d.lastAt >= T) return { stage: "full", left: full, expired: true }; // partly used: refills fully
  return { stage: "full", left: d.left, expired: false };
}

/** Multiplier from the hidden richness map for one material. */
function richMultiplier(r: Richness, id: string): number {
  if (r.amount <= 0) return 1;
  return r.favored === id ? 1 + 10 * r.amount : 1 + r.amount;
}

/** Pick what one successful harvest yields: a rare tier if the dice say so, else the base material. */
export function rollMaterial(c: Content, t: RegionTable, skill: number, rich: Richness, g: Gatherer, rand: () => number): { material: Material; rare: boolean } {
  const rules = c.ruleset;
  const rares = Object.entries(t.rare)
    .map(([id, p]) => ({ m: c.materials.get(id)!, p }))
    .filter(({ m }) => skill >= m.skill)
    .sort((a, b) => b.m.tier - a.m.tier); // try the rarest first
  for (const { m, p } of rares) {
    const skillFactor = 1 + 2 * Math.min(1, (skill - m.skill) / Math.max(1, 100 - m.skill));
    const luck = Math.min(rules.badLuck.maxMultiplier, 1 + rules.badLuck.stepPerMiss * (g.misses[m.id] ?? 0));
    const chance = Math.min(0.9, p * rules.rareDropMultiplier * skillFactor * richMultiplier(rich, m.id) * luck);
    if (rand() < chance) {
      g.misses[m.id] = 0;
      return { material: m, rare: true };
    }
    g.misses[m.id] = (g.misses[m.id] ?? 0) + 1;
  }
  return { material: c.materials.get(t.base)!, rare: false };
}

export interface GatherContext {
  content: Content; seed: string; now: number; rand: () => number;
  richness: (cls: ResourceClass, x: number, y: number, rareIds: string[]) => Richness;
}

/** One swing. Mutates the gatherer (skills, pack, bad-luck counters) and returns the node change to store. */
export function gatherOnce(ctx: GatherContext, n: ResourceNode, d: NodeDelta | undefined, g: Gatherer): GatherResult {
  const { content: c, now, rand } = ctx;
  const t = tableFor(c, n);
  if (!t) return { outcome: "nothing_here" };
  const state = nodeNow(c, ctx.seed, n, d, now);
  if (state.left <= 0) return { outcome: "empty" };

  const skillId = c.gathering.nodes[n.kind].skill;
  const skill = skillValue(g.skills, skillId);
  const base = c.materials.get(t.base)!;

  // Every attempt can teach something, success or not.
  const up = rollGain(g.skills, skillId, t.challenge, c.ruleset, rand);
  const skillUp = up === null ? undefined : { skill: skillId, value: up / 10 };

  if (rand() >= successChance(skill, base.skill)) return { outcome: "fail", skillUp };

  const rich = ctx.richness(classOf(n), n.x, n.y, Object.keys(t.rare));
  const { material, rare } = rollMaterial(c, t, skill, rich, g, rand);
  const item = itemId(material);
  const weightOf = (id: string) => c.materials.get(id.slice(id.indexOf("_") + 1))?.weight ?? 1;
  if (addItems(g.pack, item, 1, weightOf, c.ruleset.carryWeight) === 0) return { outcome: "too_heavy", skillUp };

  const left = state.left - 1;
  const delta: NodeDelta = left > 0 ? { left, lastAt: now } : { left: 0, lastAt: now, depletedAt: now };
  let hint: string | undefined;
  if (rich.amount > 0.2 && skill >= c.ruleset.richSpots.hintSkill && rand() < c.ruleset.richSpots.hintChance) {
    hint = n.kind === "tree" ? "The wood here feels unusually fine." : "You sense rich veins nearby.";
  }
  return { outcome: "success", item, material, rare, skillUp, depleted: left === 0, hint, delta };
}

/** Item weight lookup for packs holding logs and ore. */
export const itemWeight = (c: Content) => (id: string) => c.materials.get(id.slice(id.indexOf("_") + 1))?.weight ?? 1;
