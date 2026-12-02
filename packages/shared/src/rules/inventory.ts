// Backpack: stacks of goods with a weight limit. Every change goes through these functions,
// so the server can later use exactly the same rules (and duplication bugs have one place to live).

export interface Stack { item: string; count: number }
export interface Backpack { stacks: Stack[] }

export type WeightOf = (item: string) => number;

export const packWeight = (p: Backpack, w: WeightOf) => p.stacks.reduce((a, s) => a + w(s.item) * s.count, 0);
export const countOf = (p: Backpack, item: string) => p.stacks.find((s) => s.item === item)?.count ?? 0;

/** Adds items if they fit under the carry limit. Returns how many were added (0 if too heavy). */
export function addItems(p: Backpack, item: string, count: number, w: WeightOf, carry: number): number {
  const room = Math.floor((carry - packWeight(p, w)) / w(item) + 1e-9);
  const n = Math.max(0, Math.min(count, room));
  if (n === 0) return 0;
  const s = p.stacks.find((x) => x.item === item);
  if (s) s.count += n; else p.stacks.push({ item, count: n });
  return n;
}

/** Removes up to `count` items. Returns how many were removed. */
export function removeItems(p: Backpack, item: string, count: number): number {
  const i = p.stacks.findIndex((x) => x.item === item);
  if (i < 0) return 0;
  const n = Math.min(count, p.stacks[i].count);
  p.stacks[i].count -= n;
  if (p.stacks[i].count === 0) p.stacks.splice(i, 1);
  return n;
}
