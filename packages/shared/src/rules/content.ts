// Types for the gathering content packs and ruleset, plus a check that the data hangs together.
import type { NodeKind } from "../world/nodes.js";
import type { RegionId } from "../world/generator.js";

export interface Material { id: string; name: string; class: "wood" | "ore"; tier: number; skill: number; weight: number; tint: [string, string, string] }
export interface RegionTable { base: string; challenge: number; rare: Record<string, number> }
export interface GatheringData {
  skills: Record<string, { name: string; verb: string; item: string }>;
  nodes: Record<NodeKind, { skill: string; charges: [number, number]; swingSeconds: number }>;
  tables: Record<NodeKind, Partial<Record<RegionId, RegionTable>>>;
}
export interface Ruleset {
  id: string;
  skillGainSpeed: number; skillGainBase: number; totalSkillCap: number;
  rareDropMultiplier: number; carryWeight: number;
  regrow: { tree: number; rock: number; rareTierExtraPerTier: number };
  badLuck: { stepPerMiss: number; maxMultiplier: number };
  richSpots: { hintSkill: number; hintChance: number };
}
export interface Content { materials: Map<string, Material>; gathering: GatheringData; ruleset: Ruleset }

export function loadContent(materials: { materials: Material[] }, gathering: GatheringData, ruleset: Ruleset): Content {
  return { materials: new Map(materials.materials.map((m) => [m.id, m])), gathering, ruleset };
}

/** Content validator: every reference resolves, chances are sane, classes match. Returns a list of problems (empty = OK). */
export function validateContent(c: Content): string[] {
  const errs: string[] = [];
  for (const [kind, regions] of Object.entries(c.gathering.tables) as [NodeKind, Record<string, RegionTable>][]) {
    const node = c.gathering.nodes[kind];
    if (!node) { errs.push(`no node definition for ${kind}`); continue; }
    if (!c.gathering.skills[node.skill]) errs.push(`${kind}: unknown skill ${node.skill}`);
    const cls = kind === "tree" ? "wood" : "ore";
    for (const [region, t] of Object.entries(regions)) {
      const base = c.materials.get(t.base);
      if (!base) errs.push(`${kind}/${region}: unknown base ${t.base}`);
      else if (base.class !== cls) errs.push(`${kind}/${region}: base ${t.base} is ${base.class}, expected ${cls}`);
      if (!(t.challenge > 0 && t.challenge <= 100)) errs.push(`${kind}/${region}: challenge ${t.challenge} out of range`);
      for (const [id, p] of Object.entries(t.rare)) {
        const m = c.materials.get(id);
        if (!m) errs.push(`${kind}/${region}: unknown rare ${id}`);
        else if (m.class !== cls) errs.push(`${kind}/${region}: rare ${id} is ${m.class}`);
        else if (base && m.tier <= base.tier) errs.push(`${kind}/${region}: rare ${id} is not rarer than base`);
        if (!(p > 0 && p < 0.5)) errs.push(`${kind}/${region}: rare ${id} chance ${p} out of range`);
      }
    }
  }
  for (const m of c.materials.values()) {
    if (!(m.skill >= 0 && m.skill <= 100)) errs.push(`material ${m.id}: skill out of range`);
    if (!(m.weight > 0)) errs.push(`material ${m.id}: weight must be positive`);
    if (m.tint.length !== 3 || m.tint.some((t) => !/^#[0-9a-f]{6}$/i.test(t))) errs.push(`material ${m.id}: tint must be 3 colours`);
  }
  // Every material can actually be obtained somewhere.
  const reachable = new Set<string>();
  for (const regions of Object.values(c.gathering.tables)) for (const t of Object.values(regions) as RegionTable[]) { reachable.add(t.base); Object.keys(t.rare).forEach((k) => reachable.add(k)); }
  for (const m of c.materials.values()) if (!reachable.has(m.id)) errs.push(`material ${m.id} is never dropped anywhere`);
  return errs;
}
