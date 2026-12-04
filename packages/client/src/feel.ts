// Game feel, client only (Stage 3): trees swaying in the wind, wood chips and sparks, toppling trees,
// drops bouncing to the player, footstep dust. Nothing here changes game rules.
import Phaser from "phaser";
import { ART, pageKey } from "./art";

const TILE = 32;
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; age: number; size: number; colour: number; kind: "chip" | "spark" | "dust" | "drop"; tint2?: number; spin: number }
export interface SwayTree { img: Phaser.GameObjects.Image; group: string; n: number; phase: number; node?: string }

const pingpong = (i: number, n: number) => { if (n < 2) return 0; const p = 2 * n - 2, k = ((i % p) + p) % p; return k < n ? k : p - k; };

export class Feel {
  bits: Bit[] = [];
  low: Phaser.GameObjects.Graphics;   // dust: on the ground, under every sprite
  high: Phaser.GameObjects.Graphics;  // chips, sparks, drops: above the sprites
  glow: Phaser.GameObjects.Graphics;  // sparks, additive
  lastSway = 0;
  constructor(private scene: Phaser.Scene, private AS: number) {
    this.low = scene.add.graphics().setDepth(0.6);
    this.high = scene.add.graphics().setDepth(1e6);
    this.glow = scene.add.graphics().setDepth(1e6 + 1).setBlendMode(Phaser.BlendModes.ADD);
  }

  // ---- Wind: each tree steps through its wind frames back and forth; gusts roll across the land. ----
  sway(groups: Iterable<SwayTree[]>, view: Phaser.Geom.Rectangle, tSec: number) {
    if (!ART || tSec - this.lastSway < 0.09) return; this.lastSway = tSec;
    for (const trees of groups) for (const t of trees) {
      if (!t.img.visible || t.n < 2) continue;
      const x = t.img.x, y = t.img.y;
      if (x < view.x - 200 || x > view.right + 200 || y < view.y - 50 || y > view.bottom + 300) continue;
      // Gust strength 0..1 travelling from the west; trees step faster and further in a gust.
      const gust = 0.5 + 0.5 * Math.sin(tSec * 0.35 - x * 0.0022 + Math.sin(y * 0.003) * 1.5);
      const k = Math.floor(tSec * (2.2 + 4 * gust) + t.phase * 7);
      const span = gust > 0.35 ? t.n : Math.max(2, t.n - 2); // calm air: only the gentle middle frames
      const name = `${t.group}#${pingpong(k, span)}`;
      if (t.img.frame.name !== name && ART.frames[name]) {
        const pk = pageKey(name); if (t.img.texture.key !== pk) t.img.setTexture(pk, name); else t.img.setFrame(name, false, false);
      }
    }
  }

  /** A short shake on the tree that was hit (rotation about its foot). */
  shake(img: Phaser.GameObjects.Image | undefined) {
    if (!img) return;
    this.scene.tweens.add({ targets: img, angle: { from: -2.2, to: 0 }, duration: 260, ease: "Elastic.Out" });
  }

  /** Wood chips flying off a tree, or sparks and grit off a rock. World pixels at the node's foot. */
  hit(kind: "tree" | "rock", x: number, y: number, success: boolean) {
    const n = kind === "tree" ? 7 : 6;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 30 + Math.random() * 60;
      if (kind === "tree") this.bits.push({ x: x + (Math.random() - 0.5) * 10, y, z: 14 + Math.random() * 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: 60 + Math.random() * 70, life: 0.9 + Math.random() * 0.5, age: 0, size: 2 + Math.random() * 2, colour: Math.random() < 0.6 ? 0xc9a06a : 0x8b6b3f, kind: "chip", spin: Math.random() * 6 });
      else this.bits.push({ x, y, z: 8 + Math.random() * 8, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: 40 + Math.random() * 60, life: 0.6 + Math.random() * 0.3, age: 0, size: 1.5 + Math.random() * 1.5, colour: 0x8d8478, kind: "chip", spin: 0 });
    }
    if (kind === "rock") for (let i = 0; i < (success ? 9 : 5); i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, sp = 70 + Math.random() * 110;
      this.bits.push({ x, y, z: 12, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.4, vz: 50 + Math.random() * 80, life: 0.25 + Math.random() * 0.25, age: 0, size: 1.2, colour: Math.random() < 0.5 ? 0xfff1a8 : 0xffb347, kind: "spark", spin: 0 });
    }
  }

  /** The item hops out of the node in a couple of bounces, then flies into the player. */
  drop(x: number, y: number, wood: boolean, c1: number, c2: number) {
    const a = Math.random() * Math.PI * 2;
    this.bits.push({ x, y: y + 4, z: 18, vx: Math.cos(a) * 34, vy: Math.sin(a) * 18 + 10, vz: 120, life: 1.6, age: 0, size: wood ? 1 : 0, colour: c1, tint2: c2, kind: "drop", spin: (Math.random() - 0.5) * 4 });
  }

  /** A soft puff where a foot lands. `c` = ground colour. */
  dust(x: number, y: number, c: number, amount = 1) {
    for (let i = 0; i < 2 * amount; i++) this.bits.push({ x: x + (Math.random() - 0.5) * 8, y: y + 10 + Math.random() * 3, z: 0, vx: (Math.random() - 0.5) * 16, vy: -2 - Math.random() * 4, vz: 0, life: 0.55 + Math.random() * 0.25, age: 0, size: 3 + Math.random() * 2, colour: c, kind: "dust", spin: 0 });
  }

  /** A tree falls over away from the player: a copy of its sprite rotates about the foot, lands with a bump and fades. */
  topple(img: Phaser.GameObjects.Image | undefined, shadow: Phaser.GameObjects.Image | undefined, fromX: number) {
    if (!img) return;
    const copy = this.scene.add.image(img.x, img.y, img.texture.key, img.frame.name).setOrigin(img.originX, img.originY).setScale(img.scaleX).setDepth(img.depth);
    img.setVisible(false); shadow?.setVisible(false);
    const dir = img.x >= fromX ? 1 : -1, foot = { x: img.x, y: img.y };
    this.scene.tweens.add({
      targets: copy, angle: dir * 84, duration: 900, ease: "Quad.In",
      onComplete: () => {
        for (let i = 0; i < 6; i++) this.dust(foot.x + dir * (20 + i * 14), foot.y - 6, 0xd9c9a3, 2);
        this.scene.cameras.main.shake(120, 0.0025);
        this.scene.tweens.add({ targets: copy, angle: dir * 90, duration: 120, yoyo: true, ease: "Sine.Out" });
        this.scene.tweens.add({ targets: copy, alpha: 0, delay: 500, duration: 500, onComplete: () => copy.destroy() });
      },
    });
  }

  update(dt: number, player: { x: number; y: number }) {
    const lo = this.low, hi = this.high, gl = this.glow; lo.clear(); hi.clear(); gl.clear();
    const keep: Bit[] = [];
    for (const b of this.bits) {
      b.age += dt; if (b.age >= b.life) continue;
      const f = b.age / b.life;
      if (b.kind === "dust") {
        b.x += b.vx * dt; b.y += b.vy * dt; b.vx *= 0.94;
        lo.fillStyle(b.colour, 0.38 * (1 - f) * Math.min(1, b.age * 12)).fillCircle(b.x, b.y, b.size * (1 + f * 1.6));
        keep.push(b); continue;
      }
      if (b.kind === "drop" && b.age > 0.85) {
        // Into the backpack: fly to the player and shrink.
        const k = Math.min(1, (b.age - 0.85) / 0.4), px = player.x, py = player.y - 6;
        b.x += (px - b.x) * k * 0.5; b.y += (py - b.y) * k * 0.5; b.z *= 0.8;
        if (k >= 1 || Math.hypot(px - b.x, py - b.y) < 4) continue;
        this.drawDrop(hi, b, 1 - k * 0.6); keep.push(b); continue;
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.vz -= 420 * dt; b.z += b.vz * dt;
      if (b.z < 0) { b.z = 0; b.vz = -b.vz * (b.kind === "drop" ? 0.45 : 0.3); b.vx *= 0.6; b.vy *= 0.6; if (b.kind === "chip") b.spin *= 0.3; }
      if (b.kind === "spark") { gl.fillStyle(b.colour, 1 - f).fillRect(b.x - b.size, b.y - b.z - b.size, b.size * 2, b.size * 2); keep.push(b); continue; }
      if (b.kind === "drop") { this.drawDrop(hi, b, 1); keep.push(b); continue; }
      const a = 1 - Math.max(0, f - 0.6) / 0.4;
      lo.fillStyle(0x000000, 0.18 * a).fillEllipse(b.x, b.y + 1, b.size * 2, b.size);
      const w = b.size * (0.6 + 0.4 * Math.abs(Math.cos(b.age * b.spin * 3)));
      hi.fillStyle(b.colour, a).fillRect(b.x - w / 2, b.y - b.z - b.size / 2, w, b.size);
      keep.push(b);
    }
    this.bits = keep;
  }

  private drawDrop(g: Phaser.GameObjects.Graphics, b: Bit, s: number) {
    this.low.fillStyle(0x000000, 0.25 * s).fillEllipse(b.x, b.y + 2, 12 * s, 4 * s);
    const y = b.y - b.z; s *= 1.25;
    if (b.size === 1) { // log: a small barrel lying sideways, ends showing the light wood
      g.fillStyle(0x2a1a0e, 0.9).fillRoundedRect(b.x - 8 * s, y - 4 * s, 16 * s, 8 * s, 3 * s);
      g.fillStyle(b.colour, 1).fillRoundedRect(b.x - 7 * s, y - 3 * s, 14 * s, 6 * s, 2 * s);
      g.fillStyle(b.tint2 ?? 0xc9a06a, 1).fillEllipse(b.x + 6 * s, y, 3 * s, 6 * s);
    } else { // ore: a lumpy nugget
      g.fillStyle(0x22201c, 0.9).fillCircle(b.x - 2 * s, y, 5 * s).fillCircle(b.x + 2.5 * s, y - 1 * s, 4.4 * s);
      g.fillStyle(b.colour, 1).fillCircle(b.x - 2 * s, y, 4 * s).fillCircle(b.x + 2.5 * s, y - 1 * s, 3.4 * s);
      g.fillStyle(b.tint2 ?? 0xffffff, 0.9).fillRect(b.x - 2 * s, y - 3 * s, 2 * s, 2 * s);
    }
  }
}

/** Dust colour for footsteps on each kind of ground (null = none, e.g. shallow water). */
export function dustColour(region: string): number | null {
  switch (region) {
    case "stream": case "lake": case "sea": case "deep_sea": return null;
    case "snow": case "taiga": case "peak": case "tundra": return 0xf4f8ff;
    case "desert": case "beach": case "dry_wash": case "savanna": return 0xe3c98f;
    case "badlands": return 0xd08a5e;
    case "ash": case "lava": return 0x8a8580;
    case "swamp": return 0x6f7a52;
    default: return 0xcfc29a;
  }
}
