// Client side of gathering: picking a tree or rock, walking up to it, swinging on a timer,
// and keeping the player's skills, backpack and node changes. The rules themselves live in shared/.
// When the server arrives, gatherOnce moves there and this file only sends "gather node X".
import type { ResourceNode } from "../../shared/src/world/nodes";
import type { ResourceClass, Richness } from "../../shared/src/world/richness";
import type { Content, Material } from "../../shared/src/rules/content";
import { gatherOnce, nodeNow, tableFor, type Gatherer, type NodeDelta, type NodeStage } from "../../shared/src/rules/gather";
import { skillValue } from "../../shared/src/rules/skills";

export interface Message { text: string; colour: string; at: number }
export interface Job { node: ResourceNode; nextSwing: number; started: number }

export const nowSec = () => Date.now() / 1000;

const TIER_COLOUR = ["#ffffff", "#ffffff", "#9fe0a0", "#7fc8ff", "#c79bff", "#ffb35c", "#ff6b9e"];

export class Gathering {
  g: Gatherer = { skills: { lumberjacking: 0, mining: 0 }, pack: { stacks: [] }, misses: {} };
  deltas = new Map<string, NodeDelta>();
  messages: Message[] = [];
  job: Job | null = null;
  swingAnim = 0; // 0..1 while a swing plays
  /** Game-feel hook: called after every swing (chips, drops, toppling). */
  onSwing: ((n: ResourceNode, outcome: string, material: Material | undefined, depleted: boolean) => void) | null = null;

  constructor(
    private c: Content, private seed: string,
    private richness: (cls: ResourceClass, x: number, y: number, rareIds: string[]) => Richness,
    private onNodeChanged: (n: ResourceNode) => void,
  ) {}

  say(text: string, colour = "#e8e4d8") {
    this.messages.push({ text, colour, at: performance.now() });
    if (this.messages.length > 40) this.messages.shift();
  }

  stage(n: ResourceNode): NodeStage { return nodeNow(this.c, this.seed, n, this.deltas.get(n.id), nowSec()).stage; }

  /** Name shown on a left click. Never reveals what a node might drop. */
  describe(n: ResourceNode): string {
    const st = this.stage(n);
    if (n.kind === "rock") return st === "bare" ? "Bare rock (worked out, will refill)" : "Rock";
    const base = this.c.materials.get(tableFor(this.c, n)?.base ?? "oak")?.name ?? "";
    if (st === "stump") return `${base} stump (regrowing)`;
    if (st === "sapling") return `${base} sapling (regrowing)`;
    if (st === "young") return `Young ${base.toLowerCase()} tree (regrowing)`;
    return `${base} tree`;
  }

  start(n: ResourceNode, sceneNow: number) {
    const st = this.stage(n);
    if (st !== "full") { this.say(n.kind === "tree" ? "There's nothing left to chop here yet." : "This rock is worked out for now."); return; }
    if (!tableFor(this.c, n)) { this.say("You can't gather anything here."); return; }
    this.job = { node: n, nextSwing: sceneNow + 400, started: sceneNow };
  }

  stop(reason?: string) { if (this.job && reason) this.say(reason, "#b9b3a6"); this.job = null; }

  /** Call every frame once the player stands next to the job's node. */
  tick(sceneNow: number) {
    const j = this.job;
    if (!j) { this.swingAnim = 0; return; }
    const swing = this.c.gathering.nodes[j.node.kind].swingSeconds * 1000;
    this.swingAnim = Math.max(0, 1 - (j.nextSwing - sceneNow) / swing);
    if (sceneNow < j.nextSwing) return;
    j.nextSwing = sceneNow + swing;

    const r = gatherOnce({ content: this.c, seed: this.seed, now: nowSec(), rand: Math.random, richness: this.richness }, j.node, this.deltas.get(j.node.id), this.g);
    this.onSwing?.(j.node, r.outcome, r.material, !!r.depleted);
    const skillName = this.c.gathering.skills[this.c.gathering.nodes[j.node.kind].skill].name;
    if (r.skillUp) this.say(`Your ${skillName} skill has increased to ${r.skillUp.value.toFixed(1)}.`, "#8fd3ff");
    switch (r.outcome) {
      case "fail": this.say(j.node.kind === "tree" ? "You hack at the tree but fail to get any usable wood." : "You loosen some rocks but fail to find any ore.", "#b9b3a6"); break;
      case "success": {
        const m = r.material!;
        const what = m.class === "wood" ? `${m.name.toLowerCase()} log` : `${m.name.toLowerCase()} ore`;
        const art = /^[aeiou]/i.test(what) ? "an" : "a";
        this.say(r.rare ? `You found ${m.name}! You put ${art} ${what} in your backpack.` : `You put ${art} ${what} in your backpack.`, r.rare ? TIER_COLOUR[m.tier] : "#e8e4d8");
        if (r.hint) this.say(r.hint, "#d6c3ff");
        if (r.delta) this.deltas.set(j.node.id, r.delta);
        if (r.depleted) {
          this.say(j.node.kind === "tree" ? "The tree falls. It will grow back in time." : "The rock is worked out. It will refill in time.", "#b9b3a6");
          this.onNodeChanged(j.node); this.job = null;
        }
        break;
      }
      case "too_heavy": this.say("Your backpack is too heavy. Drop something first (I).", "#ff9b8a"); this.job = null; break;
      case "empty": this.say("There's nothing left here.", "#b9b3a6"); this.job = null; break;
      case "nothing_here": this.say("You can't gather anything here."); this.job = null; break;
    }
  }

  /** Forget changes that have fully regrown and redraw nodes whose look changed. */
  regrowSweep(drawnStage: Map<string, NodeStage>, nodeById: (id: string) => ResourceNode | undefined) {
    const now = nowSec();
    for (const [id, d] of this.deltas) {
      const n = nodeById(id);
      if (!n) { // not loaded: only clean up if certainly regrown
        if (d.depletedAt !== undefined ? now - d.depletedAt > 6 * 3600 : now - d.lastAt > 6 * 3600) this.deltas.delete(id);
        continue;
      }
      const st = nodeNow(this.c, this.seed, n, d, now);
      if (st.expired) this.deltas.delete(id);
      if (drawnStage.get(id) !== st.stage) this.onNodeChanged(n);
    }
  }

  skill(id: string) { return skillValue(this.g.skills, id); }

  toSave() { return { g: this.g, deltas: [...this.deltas.entries()] }; }
  fromSave(s: { g?: Gatherer; deltas?: [string, NodeDelta][] } | undefined) {
    if (!s) return;
    if (s.g) this.g = { skills: { lumberjacking: 0, mining: 0, ...s.g.skills }, pack: s.g.pack ?? { stacks: [] }, misses: s.g.misses ?? {} };
    for (const [id, d] of s.deltas ?? []) this.deltas.set(id, d);
  }
}
