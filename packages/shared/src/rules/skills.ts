// Use-based skills: 0.0 to 100.0 in steps of 0.1, rising only by use.
import type { Ruleset } from "./content.js";

export type Skills = Record<string, number>; // skill id -> value (stored in tenths to avoid float drift)

export const skillValue = (s: Skills, id: string) => (s[id] ?? 0) / 10;
export const totalSkill = (s: Skills) => Object.values(s).reduce((a, b) => a + b, 0) / 10;

/** Chance to succeed when the task's difficulty is `difficulty` (the base material's skill). */
export function successChance(skill: number, difficulty: number): number {
  return Math.max(0.2, Math.min(0.95, 0.6 + (skill - difficulty) / 50));
}

/**
 * Chance of +0.1 after an attempt. Gains get rarer as the skill grows and stop once the skill
 * reaches the area's challenge, so higher skill means going further out.
 */
export function gainChance(skill: number, challenge: number, rules: Ruleset): number {
  if (skill >= 100 || skill >= challenge) return 0;
  const room = 1 - skill / 100;
  return Math.min(1, rules.skillGainBase * room * room * rules.skillGainSpeed);
}

/** Roll for a gain; returns the new value in tenths, or null if no gain. Respects the total skill cap. */
export function rollGain(s: Skills, id: string, challenge: number, rules: Ruleset, rand: () => number): number | null {
  const v = skillValue(s, id);
  if (totalSkill(s) >= rules.totalSkillCap) return null;
  if (rand() >= gainChance(v, challenge, rules)) return null;
  s[id] = (s[id] ?? 0) + 1;
  return s[id];
}
