// Waystone client test (first slice + M2 gathering). Single-player, no server yet.
// Positions are in tiles (world units); the screen only draws them.
import Phaser from "phaser";
import worldgen from "../../../content/base/worldgen.json";
import regionsData from "../../../content/base/regions.json";
import { createWorld, type RegionId, type WorldGenConfig } from "../../shared/src/world/generator";
import { findStartTown, placeWaystones, isWalkable, landmarksIn, landmarkInCell, type Landmark } from "../../shared/src/world/layout";
import { drawChunkSteps, decorOffset, type ChunkArt } from "./draw-land";
import { ART, loadArt, pageKey, TOWN_HOUSES } from "./art";
import { Feel, dustColour, type SwayTree } from "./feel";
import materialsData from "../../../content/base/materials.json";
import gatheringData from "../../../content/base/gathering.json";
import classicRules from "../../../content/rulesets/classic.json";
import { loadContent, validateContent, type GatheringData, type Material, type Ruleset } from "../../shared/src/rules/content";
import { makeRichness } from "../../shared/src/world/richness";
import type { ResourceNode } from "../../shared/src/world/nodes";
import type { NodeStage } from "../../shared/src/rules/gather";
import { Gathering, type Message } from "./gathering";
import { Panels } from "./panels";
import { hash2, seedToInt } from "../../shared/src/world/noise";
import { LightFilter, castShadow, epx2, epx2Async, loadSettings, saveSettings } from "./light";

// Full screen resolution: the game canvas and the HUD are drawn in device pixels; the camera zooms by DPR.
const DPR = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
const SETTINGS = loadSettings();

const TILE = 32;          // pixels per tile
const CHUNK = 32;         // tiles per chunk
const WALK = 5;           // tiles per second
const FOG_CELL = 64;      // tiles per explored-map cell
const REVEAL = 56;        // tiles revealed around the player
const params = new URLSearchParams(location.search);
const SEED = params.get("seed") ?? "waystone";
const SIZE = Number(params.get("size") ?? 24000);
const hudCanvas = document.getElementById("hud") as HTMLCanvasElement;
const SAVE_KEY = `waystone-walk-v2-${SEED}-${SIZE}`;

const regions = regionsData.regions as { id: RegionId; name: string; walkable: boolean; map: string; speed?: number }[];
const regionInfo = new Map(regions.map((r) => [r.id, r]));
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const REGION_RGB = new Map(regions.map((r) => [r.id, rgb(r.map)]));
const REGION_LIST = regions.map((r) => r.id);

const world = createWorld(SEED, SIZE, worldgen as WorldGenConfig);
const seedInt = seedToInt(SEED);
const start = findStartTown(world);
const waystones = placeWaystones(world, start, Math.round(SIZE / 14)); // about 6 minutes apart
const SENSE = 700; // tiles: the compass feels a dormant waystone this close (about 2 minutes)

// Gathering content and rules (Classic). ?regrow=SECONDS shortens regrowth for testing.
const ruleset: Ruleset = structuredClone(classicRules as Ruleset);
if (params.get("regrow")) { const r = Number(params.get("regrow")); ruleset.regrow.tree = r; ruleset.regrow.rock = r; }
const content = loadContent(materialsData as unknown as { materials: Material[] }, gatheringData as unknown as GatheringData, ruleset);
const contentProblems = validateContent(content);
if (contentProblems.length) console.warn("Content problems:", contentProblems);
const richness = makeRichness(SEED);

interface Save { x: number; y: number; fog: string; attuned: number[]; walkedSec: number; found?: string[]; gather?: ReturnType<Gathering["toSave"]> }
function loadSave(): Save | null {
  try { const s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}

const FOG_N = Math.ceil(SIZE / FOG_CELL);
const fog = new Uint8Array(Math.ceil((FOG_N * FOG_N) / 8));
const fogGet = (cx: number, cy: number) => (fog[(cy * FOG_N + cx) >> 3] >> ((cy * FOG_N + cx) & 7)) & 1;
const fogSet = (cx: number, cy: number) => { fog[(cy * FOG_N + cx) >> 3] |= 1 << ((cy * FOG_N + cx) & 7); paintMapCell(cx, cy); };
const toB64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const fromB64 = (b: string, into: Uint8Array) => { const s = atob(b); for (let i = 0; i < s.length && i < into.length; i++) into[i] = s.charCodeAt(i); };

// ---------- Chunk drawing ----------
interface ChunkData { key: string; img: Phaser.GameObjects.Image; sprites: Phaser.GameObjects.Image[]; regions: Uint8Array; lastUsed: number; nodes: ResourceNode[]; water: number[];
  trees: SwayTree[]; byNode: Map<string, { img: Phaser.GameObjects.Image; shadow: Phaser.GameObjects.Image }> }


// ---------- Explored map: drawn cell by cell as land is revealed ----------
const MPC = 4;                 // map pixels per fog cell (16 tiles per pixel)
const OV = FOG_N * MPC;
const TPP = FOG_CELL / MPC;    // tiles per map pixel
const mapCanvas = document.createElement("canvas"); mapCanvas.width = mapCanvas.height = OV;
const mapCtx = mapCanvas.getContext("2d")!;
mapCtx.fillStyle = "#26211c"; mapCtx.fillRect(0, 0, OV, OV);
const cellImg = mapCtx.createImageData(MPC, MPC);
function paintMapCell(cx: number, cy: number) {
  for (let j = 0; j < MPC; j++) for (let i = 0; i < MPC; i++) {
    const x = (cx * MPC + i + 0.5) * TPP, y = (cy * MPC + j + 0.5) * TPP;
    const t = world.sample(x, y);
    const [cr, cg, cb] = REGION_RGB.get(t.region)!;
    const k = t.height >= 0 ? Math.max(0.6, Math.min(1.35, 1 - (world.height(x + TPP, y + TPP) - t.height) * 12)) : 1;
    const o = (j * MPC + i) * 4;
    cellImg.data[o] = cr * k; cellImg.data[o + 1] = cg * k; cellImg.data[o + 2] = cb * k; cellImg.data[o + 3] = 255;
  }
  mapCtx.putImageData(cellImg, cx * MPC, cy * MPC);
}

class WalkScene extends Phaser.Scene {
  chunks = new Map<string, ChunkData>();
  px = start.x + 0.5; py = start.y + 3.5; facing = 0;
  attuned = new Set<number>();
  walkedSec = 0;
  mapZoom = 0; // 0 closed, 1..3 zoom levels
  touch = navigator.maxTouchPoints > 0;
  stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  mouseWalk = false;
  found = new Map<string, Landmark>();   // discovered landmarks
  sensed = new Set<number>();            // waystones already announced as sensed
  nearWs = -1; nearWsDist = Infinity;
  lastScan = 0;
  look: { x: number; y: number; text: string; until: number } | null = null;
  buttons: { label: string; x: number; y: number; w: number; h: number; act: () => void }[] = [];
  player!: Phaser.GameObjects.Container;
  keys!: Record<string, Phaser.Input.Keyboard.Key>;
  toastText = "";
  toastUntil = 0;
  lastRegion: RegionId | null = null; regionSince = 0; announced: RegionId | null = null;
  mapOpen = false; testSpeed = false;
  wsObjs: Phaser.GameObjects.Container[] = [];
  lastSave = 0;
  gs!: Gathering; panels!: Panels;
  drawnStage = new Map<string, NodeStage>();
  drawnTall = new Set<string>();
  lastClick = { t: 0, x: 0, y: 0 };
  tapStart: { t: number; x: number; y: number } | null = null;
  lastSweep = 0; lastPanel = 0;
  approach = { lastDist: Infinity, since: 0 };
  AS = 1;                 // art texture scale: 2 when the rounded (EPX) textures are in use
  light: LightFilter | null = null;
  sparkles!: Phaser.GameObjects.Graphics;
  shadowKeys = new Map<string, { key: string; ox: number; oy: number }>();
  quick = new Map<string, Phaser.GameObjects.Image>();
  feel!: Feel;
  stepAcc = 0; stepSide = 1;

  create() {
    if (ART) {
      // Rounded pixels (default): the atlas doubled with EPX and drawn smoothly at half scale. Crisp: as-is, nearest.
      this.AS = SETTINGS.pixels === "rounded" ? 2 : 1;
      const texs = ART.imgs.map((img, p) => this.AS === 2 ? this.textures.addCanvas(`art${p}`, epx2(img))! : this.textures.addImage(`art${p}`, img)!);
      for (const [name, [x, y, w, h, p]] of Object.entries(ART.frames)) texs[p ?? 0].add(name, 0, x * this.AS, y * this.AS, w * this.AS, h * this.AS);
      for (const tex of texs) tex.setFilter(this.AS === 2 ? Phaser.Textures.FilterMode.LINEAR : Phaser.Textures.FilterMode.NEAREST);
    }
    const save = loadSave();
    this.gs = new Gathering(content, SEED, richness, (n) => this.redrawChunkOf(n));
    this.gs.onSwing = (n, outcome, m, depleted) => this.swingFeel(n, outcome, m, depleted);
    this.gs.fromSave(save?.gather);
    this.panels = new Panels(content, this.gs);
    (window as any).waystone = this; // handle for scripted tests
    if (save) { this.px = save.x; this.py = save.y; fromB64(save.fog, fog); save.attuned.forEach((i) => this.attuned.add(i)); this.walkedSec = save.walkedSec;
      for (const id of save.found ?? []) { const [cx, cy] = id.split(",").map(Number); const l = landmarkInCell(world, cx, cy, start); if (l) this.found.set(id, l); } }
    this.attuned.add(0); // the starting town's waystone
    for (let cy = 0; cy < FOG_N; cy++) for (let cx = 0; cx < FOG_N; cx++) if (fogGet(cx, cy)) paintMapCell(cx, cy);

    this.buildTown();
    waystones.forEach((w, i) => this.wsObjs.push(this.buildWaystone(w.x, w.y, i)));

    const body = this.add.graphics();
    body.fillStyle(0x000000, 0.3).fillEllipse(0, 12, 22, 8);
    body.fillStyle(0x3d5a80).fillRoundedRect(-9, -6, 18, 18, 5);
    body.fillStyle(0xf2cc8f).fillCircle(0, -12, 8);
    body.fillStyle(0x6b3e26).fillRect(-8, -20, 16, 5);
    const nose = this.add.triangle(0, 0, 0, -6, 12, 0, 0, 6, 0xffd166).setName("nose");
    this.player = this.add.container(this.px * TILE, this.py * TILE, [body, nose]).setDepth(1000);

    this.sparkles = this.add.graphics().setDepth(1).setBlendMode(Phaser.BlendModes.ADD);
    this.feel = new Feel(this, this.AS);
    this.cameras.main.setZoom(DPR);
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    if (this.game.renderer.type === Phaser.WEBGL) {
      try { this.light = new LightFilter(this.cameras.main); this.light.dpr = DPR; (this.cameras.main as any).filters.external.add(this.light); this.light.setActive(SETTINGS.light); }
      catch (e) { console.warn("Light pass unavailable", e); this.light = null; }
    }
    this.input.keyboard!.on("keydown-L", () => { SETTINGS.light = !SETTINGS.light; saveSettings(SETTINGS); this.light?.setActive(SETTINGS.light); this.showToast(SETTINGS.light ? "Light: on" : "Light: off"); });
    this.input.keyboard!.on("keydown-G", () => this.togglePixels());
    this.cameras.main.setBackgroundColor("#1d3557");
    this.keys = this.input.keyboard!.addKeys("W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT,M,T,R") as any;
    this.input.keyboard!.on("keydown-M", () => { this.mapZoom = (this.mapZoom + 1) % 4; this.mapOpen = this.mapZoom > 0; });
    this.input.keyboard!.on("keydown-ESC", () => { this.mapZoom = 0; this.mapOpen = false; });
    this.input.keyboard!.on("keydown-I", () => this.panels.toggle("pack"));
    this.input.keyboard!.on("keydown-B", () => this.panels.toggle("pack"));
    this.input.keyboard!.on("keydown-K", () => this.panels.toggle("skills"));
    this.input.keyboard!.on("keydown-T", () => { this.testSpeed = !this.testSpeed; this.showToast(this.testSpeed ? "Test speed ON (x8)" : "Test speed off"); });
    this.input.addPointer(2);
    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      const qx = p.x / DPR, qy = p.y / DPR; // HUD works in CSS pixels
      const b = this.buttons.find((b) => qx >= b.x && qx <= b.x + b.w && qy >= b.y && qy <= b.y + b.h);
      if (b) { b.act(); return; }
      if (this.mapOpen) { this.mapZoom = 0; this.mapOpen = false; return; }
      if (p.wasTouch) { this.tapStart = { t: this.time.now, x: qx, y: qy }; if (!this.stick) this.stick = { id: p.id, ox: qx, oy: qy, x: qx, y: qy }; return; }
      // Mouse, Ultima Online style: right button walks, left button interacts (click = look, double-click = use).
      if (p.rightButtonDown()) { this.mouseWalk = true; return; }
      if (p.leftButtonDown()) {
        const dbl = this.time.now - this.lastClick.t < 380 && Math.hypot(qx - this.lastClick.x, qy - this.lastClick.y) < 8;
        this.lastClick = { t: dbl ? 0 : this.time.now, x: qx, y: qy };
        if (dbl) this.useAt(p.x, p.y); else this.lookAt(p);
      }
    });
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => { if (this.stick && p.id === this.stick.id) { this.stick.x = p.x / DPR; this.stick.y = p.y / DPR; } });
    const release = (p: Phaser.Input.Pointer) => {
      if (this.stick && p.id === this.stick.id) {
        // A quick tap (no drag) on a touch screen uses whatever is under the finger.
        if (this.tapStart && this.time.now - this.tapStart.t < 250 && Math.hypot(p.x / DPR - this.tapStart.x, p.y / DPR - this.tapStart.y) < 10) this.useAt(p.x, p.y);
        this.stick = null; this.tapStart = null;
      }
      if (!p.rightButtonDown()) this.mouseWalk = false;
    };
    this.input.mouse?.disableContextMenu();
    this.game.canvas.addEventListener("mouseleave", () => { this.mouseWalk = false; });
    this.input.on("pointerup", release); this.input.on("pointerupoutside", release);
    if (this.touch) this.cameras.main.setZoom(0.75 * DPR);
    this.input.on("wheel", (_p: any, _o: any, _dx: number, dy: number) => {
      const z = Phaser.Math.Clamp(this.cameras.main.zoom * (dy > 0 ? 0.9 : 1.1), 0.5 * DPR, 3 * DPR); this.cameras.main.setZoom(z);
    });

    this.showToast(save ? "Welcome back" : "Waystone — explore the continent");
    this.revealAround();
  }

  buildTown() {
    if (ART) {
      const sx = (start.x + 0.5) * TILE, sy = (start.y + 0.5) * TILE;
      for (const [k, dx, dy] of TOWN_HOUSES) {
        const f = `house#${k}`; if (!ART.frames[f]) continue;
        const h = ART.frames[f][3], y = sy + dy * TILE;
        this.addShadow(f, sx + dx * TILE, y, 1, 10, 0.9);
        this.add.image(sx + dx * TILE, y, pageKey(f), f).setOrigin(0.5, (h - 10) / h).setScale(1 / this.AS).setDepth(y);
      }
      this.add.text(sx, sy - 11 * TILE, "Starting Town", { fontFamily: "Georgia, serif", fontSize: "28px", color: "#fff6d5", stroke: "#000", strokeThickness: 4, resolution: DPR * 2 } as any).setOrigin(0.5).setDepth(1e9);
      return;
    }
    const g = this.add.graphics().setDepth(500);
    const sx = start.x * TILE, sy = start.y * TILE;
    g.fillStyle(0xb8a07a).fillRect(sx - 9 * TILE, sy - 2 * TILE, 18 * TILE, 4 * TILE); // street
    g.fillRect(sx - 2 * TILE, sy - 9 * TILE, 4 * TILE, 18 * TILE);
    const houses = [[-7, -7], [3, -7], [-7, 3], [3, 3], [-7, -2.5 - 4.5], [6, -1]];
    for (const [hx, hy] of houses.slice(0, 4)) {
      const x = sx + hx * TILE, y = sy + hy * TILE;
      g.fillStyle(0x000000, 0.25).fillRect(x + 6, y + 8, 4 * TILE, 4 * TILE);
      g.fillStyle(0xd9c8a9).fillRect(x, y, 4 * TILE, 4 * TILE);
      g.fillStyle(0x9c4a3a).fillTriangle(x - 6, y + TILE * 1.4, x + 2 * TILE, y - TILE * 1.2, x + 4 * TILE + 6, y + TILE * 1.4);
      g.fillStyle(0x5b3b22).fillRect(x + 1.5 * TILE, y + 3 * TILE, TILE, TILE);
    }
    g.fillStyle(0x7aa6c2).fillCircle(sx, sy, TILE * 1.2); g.lineStyle(4, 0xcfc6b5).strokeCircle(sx, sy, TILE * 1.2); // well
    this.add.text(sx, sy - 11 * TILE, "Starting Town", { fontFamily: "Georgia, serif", fontSize: "28px", color: "#fff6d5", stroke: "#000", strokeThickness: 4, resolution: DPR * 2 } as any).setOrigin(0.5).setDepth(1e9);
  }

  /** Soft sun shadow for a standing sprite (frame drawn with its foot at x, y). Lies on the ground under every sprite. */
  addShadow(frame: string, x: number, y: number, scale: number, foot: number, k = 1): Phaser.GameObjects.Image {
    let sh = this.shadowKeys.get(frame);
    if (!sh) {
      const [fx, fy, w, h, p] = ART!.frames[frame]; const c = castShadow(ART!.imgs[p ?? 0], fx, fy, w, h, k);
      const key = `shadow:${frame}`; this.textures.addCanvas(key, c.canvas)!.setFilter(Phaser.Textures.FilterMode.LINEAR);
      sh = { key, ox: c.ox, oy: c.oy }; this.shadowKeys.set(frame, sh);
    }
    const [, , w, h] = ART!.frames[frame];
    const left = x - (w / 2) * scale, bottom = y + foot * scale;
    void h;
    return this.add.image(left + sh.ox * scale, bottom + sh.oy * scale, sh.key).setOrigin(0, 1).setScale(scale).setDepth(0.5);
  }

  /** Rounded <-> crisp pixels. Textures are made at start-up, so save and reload. */
  togglePixels() {
    SETTINGS.pixels = SETTINGS.pixels === "rounded" ? "crisp" : "rounded"; saveSettings(SETTINGS); this.save();
    this.showToast(`Pixels: ${SETTINGS.pixels}`);
    const u = new URL(location.href); u.searchParams.delete("pixels"); setTimeout(() => location.replace(u.toString()), 300);
  }

  buildWaystone(x: number, y: number, i: number) {
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.3).fillEllipse(0, 20, 34, 12);
    g.fillStyle(0x8d8f9a).fillRect(-10, -30, 20, 48);
    g.fillStyle(0xa9abb6).fillTriangle(-10, -30, 10, -30, 0, -42);
    const rune = this.add.graphics().setName("rune");
    const c = this.add.container((x + 0.5) * TILE, (y + 0.5) * TILE, [g, rune]).setDepth((y + 0.5) * TILE + 20);
    this.paintRune(c, this.attuned.has(i));
    return c;
  }
  paintRune(c: Phaser.GameObjects.Container, on: boolean) {
    const r = c.getByName("rune") as Phaser.GameObjects.Graphics; r.clear();
    if (on) { r.fillStyle(0x78dcff, 0.25).fillCircle(0, -10, 26); }
    r.fillStyle(on ? 0x9ff0ff : 0x4a4c55).fillRect(-3, -22, 6, 6).fillRect(-3, -12, 6, 6).fillRect(-3, -2, 6, 6);
  }

  // Left click: name what is under the cursor (UO single-click). "Use" (double-click) comes with M2.
  lookAt(p: Phaser.Input.Pointer) {
    const wp = this.cameras.main.getWorldPoint(p.x, p.y);
    const tx = wp.x / TILE, ty = wp.y / TILE;
    let text: string;
    const wi = waystones.findIndex((w) => Math.hypot(w.x + 0.5 - tx, w.y + 0.2 - ty) < 1.6);
    const lm = landmarksIn(world, tx - 3, ty - 3, tx + 3, ty + 3, start)[0];
    const node = wi < 0 ? this.nodeAtScreen(tx, ty) : null;
    if (node) text = this.gs.describe(node);
    else if (wi < 0 && lm) text = lm.name;
    else if (wi >= 0) text = this.attuned.has(wi) ? "Waystone (attuned)" : "Dormant waystone: walk up to attune it";
    else if (Math.hypot(start.x - tx, start.y - ty) < 10) text = "Starting Town";
    else if (Math.hypot(this.px - tx, this.py - ty) < 0.8) text = "You";
    else { const r = this.regionAt(tx, ty); text = regionInfo.get(r)!.name + (isWalkable(r) ? "" : " (can't walk here)"); }
    this.look = { x: tx, y: ty, text, until: this.time.now + 2200 };
  }

  /** The tree or rock drawn nearest a point (tiles), if close enough to count as clicked. */
  nodeAtScreen(tx: number, ty: number): ResourceNode | null {
    let best: ResourceNode | null = null, bd = 0.85;
    for (let cy = Math.floor((ty - 2) / CHUNK); cy <= Math.floor((ty + 2) / CHUNK); cy++)
      for (let cx = Math.floor((tx - 2) / CHUNK); cx <= Math.floor((tx + 2) / CHUNK); cx++) {
        for (const n of this.chunks.get(`${cx},${cy}`)?.nodes ?? []) {
          if (Math.abs(n.x - tx) > 2 || Math.abs(n.y - ty) > 2) continue;
          const [ox, oy] = decorOffset(seedInt, n.x, n.y);
          const full = n.kind === "tree" && this.gs.stage(n) === "full";
          const lift = full ? 0.3 : 0; // tree tops sit above the trunk
          let d = Math.hypot(n.x + 0.5 + ox - tx, n.y + 0.5 + oy - lift - ty);
          // Big Szadi trees: the canopy (about 2.6 tiles above the foot) counts too.
          if (ART && full && this.drawnTall.has(n.id)) d = Math.min(d, Math.hypot(n.x + 0.5 + ox - tx, n.y + 0.5 + oy - 2.6 - ty) * 0.5);
          if (d < bd) { bd = d; best = n; }
        }
      }
    return best;
  }

  /** Double-click (or tap): gather from a tree or rock, walking up to it first if needed. */
  useAt(sx: number, sy: number) {
    const wp = this.cameras.main.getWorldPoint(sx, sy);
    const n = this.nodeAtScreen(wp.x / TILE, wp.y / TILE);
    if (!n) return;
    this.gs.start(n, this.time.now);
    this.approach = { lastDist: Infinity, since: this.time.now };
  }

  /** A tree or rock changed: draw its chunk again in the background; the old one stays up until the new one is ready. */
  redrawChunkOf(n: ResourceNode) {
    const cx = Math.floor(n.x / CHUNK), cy = Math.floor(n.y / CHUNK), key = `${cx},${cy}`;
    if (this.chunks.has(key)) this.redraws.add(key);
  }

  // ---- Chunk loading: drawn a few milliseconds per frame, rounded on a worker thread, then installed. ----
  job: { key: string; cx: number; cy: number; gen: Generator<void, ChunkArt> } | null = null;
  pending = new Set<string>();   // drawn, waiting for the rounded (EPX) copy
  redraws = new Set<string>();   // chunks to draw again (a node changed)
  startJob(cx: number, cy: number) {
    const key = `${cx},${cy}`;
    this.job = { key, cx, cy, gen: drawChunkSteps(world, seedInt, cx, cy, CHUNK, TILE, REGION_LIST, REGION_RGB, start, (n) => { const st = this.gs.stage(n); this.drawnStage.set(n.id, st); return st; }) };
  }
  runJob(budgetMs: number) {
    const t0 = performance.now();
    while (this.job && performance.now() - t0 < budgetMs) {
      const r = this.job.gen.next(); if (!r.done) continue;
      const { key, cx, cy } = this.job; this.job = null;
      const art = r.value;
      if (this.AS === 2) { this.pending.add(key); epx2Async(art.canvas).then((src) => { this.pending.delete(key); this.installChunk(cx, cy, art, src); }); }
      else this.installChunk(cx, cy, art, art.canvas);
    }
  }
  installChunk(cx: number, cy: number, art: ChunkArt, src: HTMLCanvasElement) {
    const key = `${cx},${cy}`;
    const old = this.chunks.get(key);
    if (old) { old.img.destroy(); old.sprites.forEach((o) => { this.tweens.killTweensOf(o); o.destroy(); }); this.textures.remove(old.key); this.chunks.delete(key); }
    const tkey = `chunk:${key}:${this.chunkSeq++}`;
    this.textures.addCanvas(tkey, src);
    const img = this.add.image(cx * CHUNK * TILE, cy * CHUNK * TILE, tkey).setOrigin(0).setDepth(0).setScale(1 / this.AS);
    this.textures.get(tkey).setFilter(this.AS === 2 ? Phaser.Textures.FilterMode.LINEAR : Phaser.Textures.FilterMode.NEAREST);
    // Trees stand up out of the ground: own sprites, sorted by their foot so you can walk behind them.
    const trees: SwayTree[] = [], byNode: ChunkData["byNode"] = new Map();
    const sprites = art.tall.flatMap((t) => {
      const [, , , h] = ART!.frames[t.frame];
      const shadow = this.addShadow(t.frame, t.x, t.y, t.scale, t.foot);
      const img = this.add.image(t.x, t.y, pageKey(t.frame), t.frame).setOrigin(0.5, (h - t.foot) / h).setScale(t.scale / this.AS).setDepth(t.y);
      trees.push({ img, group: t.group, n: ART!.groups[t.group]?.length ?? 1, phase: hash2(seedInt ^ 0x5a1, Math.round(t.x), Math.round(t.y)), node: t.node });
      if (t.node) byNode.set(t.node, { img, shadow });
      return [shadow, img];
    });
    for (const t of art.tall) this.drawnTall.add(`${Math.floor(t.x / TILE)},${Math.floor(t.y / TILE)}`);
    this.chunks.set(key, { key: tkey, img, sprites, regions: art.regions, lastUsed: this.time.now, nodes: art.nodes, water: art.water, trees, byNode });
    this.dropQuick(key);
  }
  chunkSeq = 0;
  /** Draws a chunk right away (start-up and scripted tests). */
  buildChunk(cx: number, cy: number) {
    this.startJob(cx, cy); const it = this.job!.gen; let r = it.next(); while (!r.done) r = it.next(); this.job = null;
    this.installChunk(cx, cy, r.value, r.value.canvas); if (this.AS === 2) this.redraws.add(`${cx},${cy}`); // rounded copy follows
  }

  showToast(s: string) { this.toastText = s; this.toastUntil = this.time.now + 2800; }

  regionAt(x: number, y: number): RegionId {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK);
    const ch = this.chunks.get(`${cx},${cy}`);
    if (ch) return REGION_LIST[ch.regions[(Math.floor(y) - cy * CHUNK) * CHUNK + (Math.floor(x) - cx * CHUNK)]];
    return world.sample(Math.floor(x), Math.floor(y)).region;
  }

  revealAround() {
    const c0x = Math.floor((this.px - REVEAL) / FOG_CELL), c1x = Math.floor((this.px + REVEAL) / FOG_CELL);
    const c0y = Math.floor((this.py - REVEAL) / FOG_CELL), c1y = Math.floor((this.py + REVEAL) / FOG_CELL);
    for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
      if (cx < 0 || cy < 0 || cx >= FOG_N || cy >= FOG_N || fogGet(cx, cy)) continue;
      const dx = (cx + 0.5) * FOG_CELL - this.px, dy = (cy + 0.5) * FOG_CELL - this.py;
      if (Math.hypot(dx, dy) < REVEAL + FOG_CELL * 0.7) fogSet(cx, cy);
    }
  }

  /** Cheap stand-in for a chunk that isn't drawn yet: one pixel per tile in its region colour, so the
   *  background never shows through while the real art is being drawn. */
  quickChunk(cx: number, cy: number) {
    const key = `${cx},${cy}`; if (this.quick.has(key)) return;
    const c = document.createElement("canvas"); c.width = c.height = CHUNK;
    const g = c.getContext("2d")!; const d = g.createImageData(CHUNK, CHUNK);
    for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) {
      const [r, gg, b] = REGION_RGB.get(world.sample(cx * CHUNK + i, cy * CHUNK + j).region)!, o = (j * CHUNK + i) * 4;
      d.data[o] = r * 0.8; d.data[o + 1] = gg * 0.8; d.data[o + 2] = b * 0.8; d.data[o + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    const tkey = `quick:${key}`; this.textures.addCanvas(tkey, c)!.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.quick.set(key, this.add.image(cx * CHUNK * TILE, cy * CHUNK * TILE, tkey).setOrigin(0).setScale(TILE).setDepth(-1));
  }
  dropQuick(key: string) { const q = this.quick.get(key); if (q) { q.destroy(); this.textures.remove(`quick:${key}`); this.quick.delete(key); } }

  updateChunks() {
    const cam = this.cameras.main; const view = cam.worldView, CP = TILE * CHUNK;
    const pad = CP;
    const x0 = Math.floor((view.x - pad) / CP), x1 = Math.floor((view.right + pad) / CP);
    const y0 = Math.floor((view.y - pad) / CP), y1 = Math.floor((view.bottom + pad) / CP);
    const vx0 = Math.floor(view.x / CP), vx1 = Math.floor(view.right / CP), vy0 = Math.floor(view.y / CP), vy1 = Math.floor(view.bottom / CP);
    const pcx = this.px / CHUNK - 0.5, pcy = this.py / CHUNK - 0.5;
    const missing: [number, number, number][] = [];
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const have = this.chunks.get(`${cx},${cy}`);
      if (have) { have.lastUsed = this.time.now; continue; }
      const inView = cx >= vx0 && cx <= vx1 && cy >= vy0 && cy <= vy1;
      if (inView) this.quickChunk(cx, cy);
      missing.push([cx, cy, Math.hypot(cx - pcx, cy - pcy) - (inView ? 100 : 0)]); // what you can see first, nearest first
    }
    missing.sort((a, b) => a[2] - b[2]);
    // Background drawing: a little each frame, more when something you can see is still missing.
    if (!this.job) {
      const next = missing.find(([cx, cy]) => !this.pending.has(`${cx},${cy}`));
      if (next) this.startJob(next[0], next[1]);
      else { const r = [...this.redraws].find((k) => !this.pending.has(k)); if (r) { this.redraws.delete(r); const [cx, cy] = r.split(",").map(Number); if (this.chunks.has(r)) this.startJob(cx, cy); } }
    }
    this.runJob(missing.length && missing[0][2] < -50 ? 10 : 5);
    // Keep at least everything around the view, or zoomed out it would rebuild the same chunks forever.
    const need = (x1 - x0 + 1) * (y1 - y0 + 1);
    const cap = Math.max(need + 6, this.AS === 2 ? (this.touch ? 16 : 36) : this.touch ? 36 : 80); // rounded chunks are 4x the memory
    if (this.chunks.size > cap) {
      const old = [...this.chunks.entries()].filter(([k]) => !this.redraws.has(k)).sort((a, b) => a[1].lastUsed - b[1].lastUsed).slice(0, this.chunks.size - cap);
      for (const [k, c] of old) { c.img.destroy(); c.sprites.forEach((o) => { this.tweens.killTweensOf(o); o.destroy(); }); this.textures.remove(c.key); this.chunks.delete(k); }
    }
    for (const k of [...this.quick.keys()]) { const [cx, cy] = k.split(",").map(Number); if (cx < x0 || cx > x1 || cy < y0 || cy > y1) this.dropQuick(k); }
  }

  update(_t: number, dtMs: number) {
    const dt = Math.min(0.1, dtMs / 1000);
    const k = this.keys;
    let mx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    let my = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    let throttle = 1;
    if (this.stick) {
      const dx = this.stick.x - this.stick.ox, dy = this.stick.y - this.stick.oy, d = Math.hypot(dx, dy);
      if (d > 8) { mx = dx; my = dy; throttle = Math.min(1, d / 50); }
    }
    if (this.mouseWalk) {
      const ptr = this.input.activePointer, wp = this.cameras.main.getWorldPoint(ptr.x, ptr.y);
      const dx = wp.x / TILE - this.px, dy = wp.y / TILE - this.py, d = Math.hypot(dx, dy);
      if (d > 0.6) { mx = dx; my = dy; throttle = d > 5 ? 1.8 : 1; } // far cursor = run, near = walk
    }
    // Gathering: any walking input cancels; otherwise walk up to the node, then swing.
    const job = this.gs.job;
    if (job) {
      if (mx || my) this.gs.stop("You stop working.");
      else {
        const tx = job.node.x + 0.5, ty = job.node.y + 0.5, d = Math.hypot(tx - this.px, ty - this.py);
        if (d > 1.6) {
          mx = tx - this.px; my = ty - this.py;
          if (d < this.approach.lastDist - 0.05) this.approach = { lastDist: d, since: this.time.now };
          else if (this.time.now - this.approach.since > 1500) this.gs.stop("You can't reach that.");
        } else {
          this.facing = Math.atan2(ty - this.py, tx - this.px);
          this.gs.tick(this.time.now);
        }
      }
    } else this.gs.swingAnim = 0;
    if (!this.mapOpen && (mx || my)) {
      const len = Math.hypot(mx, my); mx /= len; my /= len;
      this.facing = Math.atan2(my, mx);
      const sp = WALK * throttle * (regionInfo.get(this.regionAt(this.px, this.py))!.speed ?? 1) * (k.SHIFT.isDown ? 1.8 : 1) * (this.testSpeed ? 8 : 1) * dt;
      const nx = this.px + mx * sp, ny = this.py + my * sp;
      const ok = (x: number, y: number) => x > 1 && y > 1 && x < SIZE - 1 && y < SIZE - 1 && isWalkable(this.regionAt(x, y));
      if (ok(nx, ny) || ok(nx, this.py) || ok(this.px, ny)) this.footsteps(sp / dt, dt);
      if (ok(nx, ny)) { this.px = nx; this.py = ny; }
      else if (ok(nx, this.py)) this.px = nx;
      else if (ok(this.px, ny)) this.py = ny;
      this.walkedSec += dt;
      this.revealAround();
    }
    this.player.setPosition(this.px * TILE, this.py * TILE).setDepth(this.py * TILE + 12);
    (this.player.getByName("nose") as Phaser.GameObjects.Triangle).setRotation(this.facing).setPosition(Math.cos(this.facing) * 12, Math.sin(this.facing) * 12);
    this.updateChunks();
    if (this.light) this.light.time = this.time.now / 1000;
    this.drawSparkles();
    this.feel.update(dt, { x: this.px * TILE, y: this.py * TILE });
    if (ART) this.feel.sway([...this.chunks.values()].map((c) => c.trees), this.cameras.main.worldView, this.time.now / 1000);

    // Region names: announce after standing in a new region for 1.5 s.
    const here = this.regionAt(this.px, this.py);
    if (here !== this.lastRegion) { this.lastRegion = here; this.regionSince = this.time.now; }
    else if (here !== this.announced && this.time.now - this.regionSince > 1500) { this.announced = here; this.showToast(regionInfo.get(here)!.name); }

    // Landmarks: discovered when you come within 7 tiles.
    if (this.time.now - this.lastScan > 250) {
      this.lastScan = this.time.now;
      for (const l of landmarksIn(world, this.px - 7, this.py - 7, this.px + 7, this.py + 7, start)) {
        if (this.found.has(l.id)) continue;
        this.found.set(l.id, l);
        this.showToast(`Discovered: ${l.name}`);
      }
      // Sense the nearest dormant waystone.
      this.nearWs = -1; this.nearWsDist = Infinity;
      waystones.forEach((w, i) => { if (this.attuned.has(i)) return; const d = Math.hypot(w.x - this.px, w.y - this.py); if (d < this.nearWsDist) { this.nearWsDist = d; this.nearWs = i; } });
      if (this.nearWsDist < SENSE && !this.sensed.has(this.nearWs)) { this.sensed.add(this.nearWs); this.showToast("You sense a waystone nearby"); }
    }

    // Waystones: attune by walking up to one.
    waystones.forEach((w, i) => {
      if (!this.attuned.has(i) && Math.hypot(w.x + 0.5 - this.px, w.y + 0.5 - this.py) < 2.5) {
        this.attuned.add(i); this.paintRune(this.wsObjs[i], true);
        this.showToast(`Waystone attuned  (${this.attuned.size}/${waystones.length})`);
      }
    });

    // Regrowth: redraw nodes whose stage changed, forget fully regrown ones.
    if (this.time.now - this.lastSweep > 3000) {
      this.lastSweep = this.time.now;
      const byId = new Map<string, ResourceNode>(); for (const c of this.chunks.values()) for (const n of c.nodes) byId.set(n.id, n);
      this.gs.regrowSweep(this.drawnStage, (id) => byId.get(id));
    }
    if (this.time.now - this.lastPanel > 400) { this.lastPanel = this.time.now; this.panels.render(); }

    if (this.time.now - this.lastSave > 5000) this.save();
    this.drawHud();
  }

  /** Footstep dust: a puff each step, more when running; none in water. */
  footsteps(speed: number, dt: number) {
    if (!ART) return;
    this.stepAcc += speed * dt;
    if (this.stepAcc < 0.75) return; this.stepAcc = 0; this.stepSide = -this.stepSide;
    const c = dustColour(this.regionAt(this.px, this.py)); if (c === null) return;
    const side = this.stepSide * 4, ax = Math.cos(this.facing + Math.PI / 2) * side, ay = Math.sin(this.facing + Math.PI / 2) * side;
    this.feel.dust(this.px * TILE + ax, this.py * TILE + ay, c, speed > WALK * 1.4 ? 2 : 1);
  }

  /** Chips, sparks and drops on every swing; the tree topples when it's used up. */
  swingFeel(n: ResourceNode, outcome: string, m: Material | undefined, depleted: boolean) {
    if (!ART) return;
    const [ox, oy] = decorOffset(seedInt, n.x, n.y);
    const x = (n.x + 0.5 + ox) * TILE, y = (n.y + 0.5 + oy) * TILE;
    const spr = this.chunks.get(`${Math.floor(n.x / CHUNK)},${Math.floor(n.y / CHUNK)}`)?.byNode.get(n.id);
    if (outcome === "success" || outcome === "fail") {
      this.feel.hit(n.kind, n.kind === "tree" ? x + (this.px * TILE < x ? -6 : 6) : x, y, outcome === "success");
      if (n.kind === "tree" && !depleted) this.feel.shake(spr?.img);
    }
    if (outcome === "success" && m) {
      const hex = (h: string) => parseInt(h.slice(1), 16);
      this.feel.drop(x, y, m.class === "wood", hex(m.tint[1]), hex(m.tint[2]));
    }
    if (depleted && n.kind === "tree") this.feel.topple(spr?.img, spr?.shadow, this.px * TILE);
    if (depleted && n.kind === "rock") for (let i = 0; i < 4; i++) this.feel.dust(x + (Math.random() - 0.5) * 20, y - 8, 0xb8ad9c, 2);
  }

  /** Water sparkles: a few glints per water tile twinkle in and out (additive, world space). */
  drawSparkles() {
    const g = this.sparkles; g.clear(); if (!ART) return;
    const view = this.cameras.main.worldView, t = this.time.now / 1000;
    for (const [key, c] of this.chunks) {
      if (!c.water.length) continue;
      const [cx, cy] = key.split(",").map(Number), bx = cx * CHUNK * TILE, by = cy * CHUNK * TILE;
      if (bx > view.right || by > view.bottom || bx + CHUNK * TILE < view.x || by + CHUNK * TILE < view.y) continue;
      for (let k = 0; k < c.water.length; k += 2) {
        const tx = cx * CHUNK + c.water[k], ty = cy * CHUNK + c.water[k + 1];
        for (let s = 0; s < 1; s++) {
          if (hash2(seedInt ^ 0x5bad, tx, ty) > 0.33) continue; // about one glint per three water tiles
          const r = hash2(seedInt ^ (0x5ba7 + s), tx, ty), period = 3 + r * 3;
          const ph = ((t + r * 37) % period) / period, a = Math.max(0, Math.sin(ph * Math.PI * 2)) ** 10;
          if (a < 0.03) continue;
          const x = (tx + 0.15 + hash2(seedInt ^ (0x5ba9 + s), tx, ty) * 0.7) * TILE, y = (ty + 0.15 + hash2(seedInt ^ (0x5bab + s), tx, ty) * 0.7) * TILE;
          if (x < view.x || x > view.right || y < view.y || y > view.bottom) continue;
          g.fillStyle(0xd8eef5, 0.75 * a).fillRect(x - 2.5, y - 0.5, 5, 1);
          if (a > 0.5) g.fillStyle(0xffffff, (a - 0.5) * 1.4).fillRect(x - 0.5, y - 1.5, 1, 3);
        }
      }
    }
  }

  save() {
    this.lastSave = this.time.now;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ x: this.px, y: this.py, fog: toB64(fog), attuned: [...this.attuned], walkedSec: this.walkedSec, found: [...this.found.keys()], gather: this.gs.toSave() } satisfies Save)); } catch { /* storage full or blocked */ }
  }

  // HUD is a plain 2D canvas laid over the game (compass, minimap, full map, text).
  drawHud() {
    const W = window.innerWidth, H = window.innerHeight, cv = hudCanvas;
    if (cv.width !== Math.round(W * DPR) || cv.height !== Math.round(H * DPR)) { cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); cv.style.width = W + "px"; cv.style.height = H + "px"; }
    const g = cv.getContext("2d")!; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(DPR, 0, 0, DPR, 0, 0); g.imageSmoothingEnabled = false; g.lineJoin = "round";
    const tdx = start.x - this.px, tdy = start.y - this.py, tdist = Math.hypot(tdx, tdy);

    if (this.mapOpen) {
      g.fillStyle = "rgba(0,0,0,0.8)"; g.fillRect(0, 0, W, H);
      const span = [0, 4000, 12000, SIZE][this.mapZoom];       // tiles shown across
      const S = Math.min(W - 20, H - 150), ox = (W - S) / 2, oy = (H - S) / 2 + 20, f = S / span;
      const cx0 = this.mapZoom === 3 ? 0 : Phaser.Math.Clamp(this.px - span / 2, 0, SIZE - span);
      const cy0 = this.mapZoom === 3 ? 0 : Phaser.Math.Clamp(this.py - span / 2, 0, SIZE - span);
      g.imageSmoothingEnabled = this.mapZoom === 3;
      g.drawImage(mapCanvas, cx0 / TPP, cy0 / TPP, span / TPP, span / TPP, ox, oy, S, S);
      g.strokeStyle = "#cfb77a"; g.lineWidth = 3; g.strokeRect(ox, oy, S, S);
      const P = (x: number, y: number) => [ox + (x - cx0) * f, oy + (y - cy0) * f];
      waystones.forEach((w, i) => { if (fogGet(Math.floor(w.x / FOG_CELL), Math.floor(w.y / FOG_CELL))) { const [x, y] = P(w.x, w.y); g.fillStyle = this.attuned.has(i) ? "#78dcff" : "#8a8d98"; g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillRect(-5, -5, 10, 10); g.strokeStyle = "#000"; g.lineWidth = 1.5; g.strokeRect(-5, -5, 10, 10); g.restore(); } });
      g.fillStyle = "#f2cc8f"; g.strokeStyle = "#000"; g.lineWidth = 1;
      for (const l of this.found.values()) { const [lx, ly] = P(l.x, l.y); if (lx > ox && lx < ox + S && ly > oy && ly < oy + S) { g.beginPath(); g.arc(lx, ly, this.mapZoom === 3 ? 2 : 3.5, 0, 7); g.fill(); g.stroke(); if (this.mapZoom === 1) { g.font = "12px Segoe UI, sans-serif"; g.textAlign = "left"; g.fillStyle = "#fff6d5"; g.fillText(l.name, lx + 6, ly + 4); g.fillStyle = "#f2cc8f"; } } }
      const [tx, ty] = P(start.x, start.y); g.fillStyle = "#ffd166"; g.beginPath(); g.arc(tx, ty, 7, 0, 7); g.fill(); g.strokeStyle = "#000"; g.lineWidth = 2; g.stroke();
      const [mx, my] = P(this.px, this.py);
      g.fillStyle = "#fff"; g.beginPath(); g.arc(mx, my, 5, 0, 7); g.fill();
      g.strokeStyle = "#d94f3d"; g.lineWidth = 2.5; g.beginPath(); g.arc(mx, my, 11, 0, 7); g.stroke();
      // scale bar: 1 minute of walking
      const bar = 300 * f; g.fillStyle = "#fff"; g.fillRect(ox + 14, oy + S - 22, Math.max(2, bar), 6);
      g.font = "13px Segoe UI, sans-serif"; g.textAlign = "left"; g.fillText(this.mapZoom === 3 ? `${(3000 * f) < 30 ? "" : ""}` : "1 min walk", ox + 14, oy + S - 30);
      g.font = "bold 22px Georgia, serif"; g.fillStyle = "#fff6d5"; g.textAlign = "center";
      g.fillText(["", "Map: nearby", "Map: the region", "Map: the whole continent"][this.mapZoom] + (this.touch ? "" : "   (M zoom out · Esc close)"), W / 2, oy - 14);
    } else {
      // Minimap
      const S = Math.round(Math.min(220, W * 0.3)), span = 1600, ox = W - S - 14, oy = H - S - 14;
      g.fillStyle = "#26211c"; g.fillRect(ox, oy, S, S);
      g.drawImage(mapCanvas, (this.px - span / 2) / TPP, (this.py - span / 2) / TPP, span / TPP, span / TPP, ox, oy, S, S);
      const f = S / span;
      waystones.forEach((w, i) => { const dx = (w.x - this.px) * f, dy = (w.y - this.py) * f; if (Math.abs(dx) < S / 2 && Math.abs(dy) < S / 2 && fogGet(Math.floor(w.x / FOG_CELL), Math.floor(w.y / FOG_CELL))) { g.fillStyle = this.attuned.has(i) ? "#78dcff" : "#8a8d98"; g.fillRect(ox + S / 2 + dx - 3, oy + S / 2 + dy - 3, 6, 6); } });
      g.fillStyle = "#fff"; g.beginPath(); g.arc(ox + S / 2, oy + S / 2, 4, 0, 7); g.fill();
      g.strokeStyle = "#cfb77a"; g.lineWidth = 3; g.strokeRect(ox, oy, S, S);
    }

    // Compass (north is up); gold arrow points to the starting town.
    const R = this.touch ? 44 : 56, ccx = W - R - 16, ccy = this.touch ? 80 + R : 80;
    g.fillStyle = "rgba(16,20,28,0.8)"; g.beginPath(); g.arc(ccx, ccy, R, 0, 7); g.fill();
    g.strokeStyle = "#cfb77a"; g.lineWidth = 3; g.stroke();
    g.font = "bold 15px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
    [["N", 0, -1, "#ff7b6b"], ["E", 1, 0, "#ddd"], ["S", 0, 1, "#ddd"], ["W", -1, 0, "#ddd"]].forEach(([l, x, y, c]) => { g.fillStyle = c as string; g.fillText(l as string, ccx + (x as number) * (R - 13), ccy + (y as number) * (R - 13)); });
    if (tdist > 3) {
      const a = Math.atan2(tdy, tdx);
      g.strokeStyle = "#ffd166"; g.lineWidth = 4; g.beginPath(); g.moveTo(ccx, ccy); g.lineTo(ccx + Math.cos(a) * (R - 26), ccy + Math.sin(a) * (R - 26)); g.stroke();
      g.fillStyle = "#ffd166"; g.beginPath(); g.arc(ccx + Math.cos(a) * (R - 26), ccy + Math.sin(a) * (R - 26), 5, 0, 7); g.fill();
    }
    if (this.nearWs >= 0 && this.nearWsDist < SENSE) {
      const w = waystones[this.nearWs], a = Math.atan2(w.y - this.py, w.x - this.px), rr = R - 8;
      const bx = ccx + Math.cos(a) * rr, by = ccy + Math.sin(a) * rr;
      const pulse = 0.6 + 0.4 * Math.sin(this.time.now / 250);
      g.save(); g.translate(bx, by); g.rotate(Math.PI / 4); g.globalAlpha = pulse; g.fillStyle = "#78dcff"; g.fillRect(-6, -6, 12, 12); g.strokeStyle = "#0a1e3c"; g.lineWidth = 2; g.strokeRect(-6, -6, 12, 12); g.restore(); g.globalAlpha = 1;
    }
    g.textBaseline = "alphabetic";

    // Look label (left click)
    if (this.look && this.time.now < this.look.until && !this.mapOpen) {
      const cam = this.cameras.main;
      const sx = (this.look.x * TILE - cam.worldView.x) * cam.zoom / DPR, sy = (this.look.y * TILE - cam.worldView.y) * cam.zoom / DPR;
      g.font = "bold 16px Segoe UI, sans-serif"; g.textAlign = "center"; g.lineWidth = 4; g.strokeStyle = "#000"; g.fillStyle = "#fff6d5";
      g.strokeText(this.look.text, sx, sy - 18); g.fillText(this.look.text, sx, sy - 18);
    }

    // Swing: a small tool arc beside the player while gathering.
    if (this.gs.job && this.gs.swingAnim > 0 && !this.mapOpen) {
      const cam = this.cameras.main, z = cam.zoom / DPR, sx = (this.px * TILE - cam.worldView.x) * z, sy = (this.py * TILE - cam.worldView.y) * z;
      const a = this.facing - 1.2 + this.gs.swingAnim * 2.0, r = 22 * z;
      g.strokeStyle = "#5b3b22"; g.lineWidth = 4 * z; g.beginPath(); g.moveTo(sx, sy - 4); g.lineTo(sx + Math.cos(a) * r, sy - 4 + Math.sin(a) * r); g.stroke();
      g.fillStyle = this.gs.job.node.kind === "tree" ? "#c9ccd2" : "#9aa0a8"; g.beginPath(); g.arc(sx + Math.cos(a) * r, sy - 4 + Math.sin(a) * r, 5 * z, 0, 7); g.fill();
    }

    // Message log (Ultima Online style), bottom left above the status lines.
    if (!this.mapOpen) {
      const now = performance.now(), recent = this.gs.messages.filter((m: Message) => now - m.at < 12000).slice(-7);
      g.font = (this.touch ? "12px" : "14px") + " Segoe UI, sans-serif"; g.textAlign = "left"; g.lineWidth = 4; g.strokeStyle = "#000";
      const base = H - (this.touch ? 90 : 120);
      recent.forEach((m: Message, i: number) => {
        g.globalAlpha = Math.min(1, (12000 - (now - m.at)) / 1500); g.fillStyle = m.colour;
        const y = base - (recent.length - 1 - i) * (this.touch ? 16 : 19);
        g.strokeText(m.text, 12, y); g.fillText(m.text, 12, y);
      });
      g.globalAlpha = 1;
    }

    // Toast
    if (this.time.now < this.toastUntil) {
      g.globalAlpha = Math.min(1, (this.toastUntil - this.time.now) / 600);
      g.font = "36px Georgia, serif"; g.textAlign = "center"; g.lineWidth = 6; g.strokeStyle = "#000"; g.fillStyle = "#fff6d5";
      g.strokeText(this.toastText, W / 2, H * 0.13); g.fillText(this.toastText, W / 2, H * 0.13); g.globalAlpha = 1;
    }

    // Status text
    const ring = 1 + Math.floor(tdist / 2000), t = Math.floor(this.walkedSec);
    const lines = [
      `${regionInfo.get(this.lastRegion ?? "meadow")!.name}   ·   danger ring ${ring}`,
      `Town: ${(tdist / WALK / 60).toFixed(1)} min walk   ·   Waystones ${this.attuned.size}/${waystones.length}   ·   Discoveries ${this.found.size}${this.nearWsDist < SENSE ? `   ·   Waystone sensed ~${(this.nearWsDist / WALK / 60).toFixed(1)} min` : ""}`,
      `Walked ${Math.floor(t / 60)}m ${t % 60}s   ·   x ${this.px.toFixed(0)}  y ${this.py.toFixed(0)}${this.testSpeed ? "   ·   TEST SPEED x8" : ""}`,
      this.touch ? "" : `Right mouse or WASD walk · Click look · Double-click tree/rock gather · I backpack · K skills · M map · T fast · G pixels: ${SETTINGS.pixels} · L light ${SETTINGS.light ? "on" : "off"}`,
    ].filter(Boolean);
    g.font = "15px Segoe UI, sans-serif"; g.textAlign = "left"; g.lineWidth = 4; g.strokeStyle = "#000"; g.fillStyle = "#fff";
    if (this.touch) g.font = "12px Segoe UI, sans-serif";
    const lh = this.touch ? 17 : 22;
    lines.forEach((l, i) => { const y = H - 14 - (lines.length - 1 - i) * lh; g.strokeText(l, 12, y); g.fillText(l, 12, y); });

    // Touch: drag stick and buttons
    this.buttons = [];
    if (this.touch) {
      const cam = this.cameras.main;
      const defs: [string, () => void][] = [
        [this.mapOpen ? "Zoom out" : "Map", () => { this.mapZoom = (this.mapZoom + 1) % 4; this.mapOpen = this.mapZoom > 0; }],
        [this.testSpeed ? "Fast ON" : "Fast", () => { this.testSpeed = !this.testSpeed; this.showToast(this.testSpeed ? "Test speed ON (x8)" : "Test speed off"); }],
        ["Pack", () => this.panels.toggle("pack")],
        ["Skills", () => this.panels.toggle("skills")],
        ["+", () => cam.setZoom(Math.min(3 * DPR, cam.zoom * 1.25))],
        ["−", () => cam.setZoom(Math.max(0.5 * DPR, cam.zoom / 1.25))],
        [SETTINGS.pixels === "rounded" ? "Round" : "Crisp", () => this.togglePixels()],
      ];
      let bx = 12;
      g.font = "bold 16px Segoe UI, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      for (const [label, act] of defs) {
        const w = label.length > 2 ? 84 : 46, h = 46, y = 14;
        g.fillStyle = "rgba(16,20,28,0.8)"; g.fillRect(bx, y, w, h); g.strokeStyle = "#cfb77a"; g.lineWidth = 2; g.strokeRect(bx, y, w, h);
        g.fillStyle = "#fff6d5"; g.fillText(label, bx + w / 2, y + h / 2);
        this.buttons.push({ label, x: bx, y, w, h, act }); bx += w + 8;
      }
      g.textBaseline = "alphabetic";
      if (this.stick) {
        g.strokeStyle = "rgba(255,255,255,0.5)"; g.lineWidth = 3; g.beginPath(); g.arc(this.stick.ox, this.stick.oy, 50, 0, 7); g.stroke();
        const dx = this.stick.x - this.stick.ox, dy = this.stick.y - this.stick.oy, d = Math.hypot(dx, dy), m = Math.min(d, 50) / (d || 1);
        g.fillStyle = "rgba(255,255,255,0.6)"; g.beginPath(); g.arc(this.stick.ox + dx * m, this.stick.oy + dy * m, 20, 0, 7); g.fill();
      }
    }
  }
}

loadArt().then(() => {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game",
    backgroundColor: "#1d3557",
    // Device-pixel canvas shown at CSS size, so effects, text and UI are at full screen resolution.
    scale: { mode: Phaser.Scale.NONE, width: Math.round(window.innerWidth * DPR), height: Math.round(window.innerHeight * DPR), zoom: 1 / DPR },
    scene: [WalkScene],
  });
  window.addEventListener("resize", () => { game.scale.resize(Math.round(window.innerWidth * DPR), Math.round(window.innerHeight * DPR)); game.scale.setZoom(1 / DPR); });
});
