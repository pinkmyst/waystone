// Waystone walking test (first slice, step 2). Single-player, no server yet.
// Positions are in tiles (world units); the screen only draws them.
import Phaser from "phaser";
import worldgen from "../../../content/base/worldgen.json";
import regionsData from "../../../content/base/regions.json";
import { createWorld, type RegionId, type WorldGenConfig } from "../../shared/src/world/generator";
import { findStartTown, placeWaystones, isWalkable } from "../../shared/src/world/layout";
import { hash2, seedToInt } from "../../shared/src/world/noise";

const TILE = 32;          // pixels per tile
const CHUNK = 32;         // tiles per chunk
const WALK = 5;           // tiles per second
const FOG_CELL = 64;      // tiles per explored-map cell
const REVEAL = 56;        // tiles revealed around the player
const params = new URLSearchParams(location.search);
const SEED = params.get("seed") ?? "waystone";
const SIZE = Number(params.get("size") ?? 36000);
const hudCanvas = document.getElementById("hud") as HTMLCanvasElement;
const SAVE_KEY = `waystone-walk-v1-${SEED}-${SIZE}`;

const regions = regionsData.regions as { id: RegionId; name: string; walkable: boolean; map: string }[];
const regionInfo = new Map(regions.map((r) => [r.id, r]));
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const REGION_RGB = new Map(regions.map((r) => [r.id, rgb(r.map)]));
const REGION_LIST = regions.map((r) => r.id);

const world = createWorld(SEED, SIZE, worldgen as WorldGenConfig);
const seedInt = seedToInt(SEED);
const start = findStartTown(world);
const waystones = placeWaystones(world, start, Math.round(SIZE / 12));

interface Save { x: number; y: number; fog: string; attuned: number[]; walkedSec: number }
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
interface ChunkData { key: string; img: Phaser.GameObjects.Image; regions: Uint8Array; lastUsed: number }

function drawChunk(cx: number, cy: number): { canvas: HTMLCanvasElement; regions: Uint8Array } {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = CHUNK * TILE;
  const g = canvas.getContext("2d")!;
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const H = new Float32Array((CHUNK + 2) * (CHUNK + 2));
  for (let j = 0; j < CHUNK + 2; j++) for (let i = 0; i < CHUNK + 2; i++) H[j * (CHUNK + 2) + i] = world.height(x0 + i - 1, y0 + j - 1);
  const reg = new Uint8Array(CHUNK * CHUNK);
  const decor: [number, number, RegionId, number][] = [];
  for (let j = 0; j < CHUNK; j++) {
    for (let i = 0; i < CHUNK; i++) {
      const tx = x0 + i, ty = y0 + j;
      const r = world.sample(tx, ty).region;
      reg[j * CHUNK + i] = REGION_LIST.indexOf(r);
      const h = (a: number, b: number) => H[(j + 1 + b) * (CHUNK + 2) + (i + 1 + a)];
      const [cr, cg, cb] = REGION_RGB.get(r)!;
      const water = !isWalkable(r) && r !== "peak";
      const shade = water ? 1 + h(0, 0) * 1.5 : 1 - ((h(1, 0) - h(-1, 0)) + (h(0, 1) - h(0, -1))) * 260;
      const jit = 0.94 + hash2(seedInt, tx, ty) * 0.1;
      const k = Math.max(0.55, Math.min(1.4, shade)) * jit;
      g.fillStyle = `rgb(${cr * k | 0},${cg * k | 0},${cb * k | 0})`;
      g.fillRect(i * TILE, j * TILE, TILE, TILE);
      const roll = hash2(seedInt ^ 0x5eed, tx, ty);
      if (roll < 0.6) decor.push([i, j, r, roll]);
    }
  }
  // Decorations drawn after ground so they overlap neighbouring tiles.
  for (const [i, j, r, roll] of decor) {
    const px = i * TILE + TILE / 2 + (hash2(seedInt, tx(i), j) - 0.5) * 12;
    const py = j * TILE + TILE / 2 + (hash2(seedInt, j, tx(i)) - 0.5) * 12;
    function tx(n: number) { return x0 + n + cy * 7; }
    if ((r === "forest" && roll < 0.3) || (r === "deep_forest" && roll < 0.55) || (r === "swamp" && roll < 0.08)) {
      g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.ellipse(px + 4, py + 10, 13, 6, 0, 0, 7); g.fill();
      g.fillStyle = "#5b3b22"; g.fillRect(px - 2, py, 4, 10);
      g.fillStyle = r === "deep_forest" ? "#1c4a22" : r === "swamp" ? "#3e5a33" : "#2f6b2c";
      g.beginPath(); g.arc(px, py - 4, 12 + roll * 6, 0, 7); g.fill();
      g.fillStyle = "rgba(255,255,255,0.10)"; g.beginPath(); g.arc(px - 4, py - 8, 6, 0, 7); g.fill();
    } else if ((r === "taiga" && roll < 0.4) || (r === "tundra" && roll < 0.04) || (r === "snow" && roll < 0.03)) {
      g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.ellipse(px + 4, py + 12, 10, 5, 0, 0, 7); g.fill();
      g.fillStyle = "#24463a";
      g.beginPath(); g.moveTo(px, py - 20); g.lineTo(px + 11, py + 10); g.lineTo(px - 11, py + 10); g.fill();
      if (r !== "taiga" || roll < 0.15) { g.fillStyle = "#f2f6f8"; g.beginPath(); g.moveTo(px, py - 20); g.lineTo(px + 5, py - 8); g.lineTo(px - 5, py - 8); g.fill(); }
    } else if ((r === "mountain" && roll < 0.12) || (r === "snow" && roll < 0.06) || (r === "ash" && roll < 0.1) || (r === "desert" && roll < 0.015)) {
      g.fillStyle = r === "ash" ? "#2c2626" : "#6f6861";
      g.beginPath(); g.moveTo(px - 10, py + 8); g.lineTo(px - 6, py - 6); g.lineTo(px + 5, py - 8); g.lineTo(px + 11, py + 8); g.fill();
      g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(px - 5, py - 5, 6, 3);
    } else if (r === "desert" && roll < 0.025) {
      g.fillStyle = "#4f7d3a"; g.fillRect(px - 3, py - 14, 6, 22); g.fillRect(px - 10, py - 6, 7, 4); g.fillRect(px - 10, py - 12, 4, 8); g.fillRect(px + 3, py - 2, 7, 4); g.fillRect(px + 6, py - 8, 4, 8);
    } else if ((r === "meadow" && roll < 0.05) || (r === "savanna" && roll < 0.05)) {
      g.fillStyle = r === "savanna" ? "#8a8a3c" : "#4e8a34"; g.beginPath(); g.arc(px, py, 7, 0, 7); g.fill();
    } else if (r === "meadow" && roll < 0.12) {
      const c = ["#f4f1de", "#f2cc8f", "#e07a5f", "#c5a3ff"][Math.floor(roll * 100) % 4];
      g.fillStyle = c; for (let f = 0; f < 3; f++) g.fillRect(px - 6 + f * 5, py - 3 + ((f * 7) % 5), 3, 3);
    } else if (r === "swamp" && roll < 0.25) {
      g.strokeStyle = "#6f8a4a"; g.lineWidth = 2; g.beginPath();
      for (let f = -1; f <= 1; f++) { g.moveTo(px + f * 4, py + 8); g.lineTo(px + f * 6, py - 8); } g.stroke();
    } else if ((r === "sea" || r === "lake") && roll < 0.03) {
      g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 2; g.beginPath(); g.arc(px, py + 6, 8, 3.6, 5.8); g.stroke();
    } else if (r === "lava" && roll < 0.2) {
      g.fillStyle = "#ffd166"; g.fillRect(px - 3, py - 3, 6, 6);
    }
  }
  return { canvas, regions: reg };
}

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

  create() {
    const save = loadSave();
    if (save) { this.px = save.x; this.py = save.y; fromB64(save.fog, fog); save.attuned.forEach((i) => this.attuned.add(i)); this.walkedSec = save.walkedSec; }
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

    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    this.cameras.main.setBackgroundColor("#1d3557");
    this.keys = this.input.keyboard!.addKeys("W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT,M,T,R") as any;
    this.input.keyboard!.on("keydown-M", () => { this.mapZoom = (this.mapZoom + 1) % 4; this.mapOpen = this.mapZoom > 0; });
    this.input.keyboard!.on("keydown-ESC", () => { this.mapZoom = 0; this.mapOpen = false; });
    this.input.keyboard!.on("keydown-T", () => { this.testSpeed = !this.testSpeed; this.showToast(this.testSpeed ? "Test speed ON (x8)" : "Test speed off"); });
    this.input.addPointer(2);
    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      const b = this.buttons.find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
      if (b) { b.act(); return; }
      if (this.mapOpen) { this.mapZoom = 0; this.mapOpen = false; return; }
      if (p.wasTouch) { if (!this.stick) this.stick = { id: p.id, ox: p.x, oy: p.y, x: p.x, y: p.y }; return; }
      // Mouse, Ultima Online style: right button walks, left button interacts.
      if (p.rightButtonDown()) { this.mouseWalk = true; return; }
      if (p.leftButtonDown()) this.lookAt(p);
    });
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => { if (this.stick && p.id === this.stick.id) { this.stick.x = p.x; this.stick.y = p.y; } });
    const release = (p: Phaser.Input.Pointer) => { if (this.stick && p.id === this.stick.id) this.stick = null; if (!p.rightButtonDown()) this.mouseWalk = false; };
    this.input.mouse?.disableContextMenu();
    this.game.canvas.addEventListener("mouseleave", () => { this.mouseWalk = false; });
    this.input.on("pointerup", release); this.input.on("pointerupoutside", release);
    if (this.touch) this.cameras.main.setZoom(0.75);
    this.input.on("wheel", (_p: any, _o: any, _dx: number, dy: number) => {
      const z = Phaser.Math.Clamp(this.cameras.main.zoom * (dy > 0 ? 0.9 : 1.1), 0.35, 2); this.cameras.main.setZoom(z);
    });

    this.showToast(save ? "Welcome back" : "Waystone — explore the continent");
    this.revealAround();
  }

  buildTown() {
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
    this.add.text(sx, sy - 11 * TILE, "Starting Town", { fontFamily: "Georgia, serif", fontSize: "28px", color: "#fff6d5", stroke: "#000", strokeThickness: 4 }).setOrigin(0.5).setDepth(501);
  }

  buildWaystone(x: number, y: number, i: number) {
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.3).fillEllipse(0, 20, 34, 12);
    g.fillStyle(0x8d8f9a).fillRect(-10, -30, 20, 48);
    g.fillStyle(0xa9abb6).fillTriangle(-10, -30, 10, -30, 0, -42);
    const rune = this.add.graphics().setName("rune");
    const c = this.add.container((x + 0.5) * TILE, (y + 0.5) * TILE, [g, rune]).setDepth(900);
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
    if (wi >= 0) text = this.attuned.has(wi) ? "Waystone (attuned)" : "Dormant waystone: walk up to attune it";
    else if (Math.hypot(start.x - tx, start.y - ty) < 10) text = "Starting Town";
    else if (Math.hypot(this.px - tx, this.py - ty) < 0.8) text = "You";
    else { const r = this.regionAt(tx, ty); text = regionInfo.get(r)!.name + (isWalkable(r) ? "" : " (can't walk here)"); }
    this.look = { x: tx, y: ty, text, until: this.time.now + 2200 };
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

  updateChunks() {
    const cam = this.cameras.main; const view = cam.worldView;
    const pad = TILE * CHUNK;
    const x0 = Math.floor((view.x - pad) / (TILE * CHUNK)), x1 = Math.floor((view.right + pad) / (TILE * CHUNK));
    const y0 = Math.floor((view.y - pad) / (TILE * CHUNK)), y1 = Math.floor((view.bottom + pad) / (TILE * CHUNK));
    let built = 0;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const key = `${cx},${cy}`; const have = this.chunks.get(key);
      if (have) { have.lastUsed = this.time.now; continue; }
      if (built >= 2) continue; // spread work over frames
      const { canvas, regions } = drawChunk(cx, cy);
      const tkey = `chunk:${key}`;
      this.textures.addCanvas(tkey, canvas);
      const img = this.add.image(cx * CHUNK * TILE, cy * CHUNK * TILE, tkey).setOrigin(0).setDepth(0);
      this.chunks.set(key, { key: tkey, img, regions, lastUsed: this.time.now });
      built++;
    }
    const cap = this.touch ? 36 : 80;
    if (this.chunks.size > cap) {
      const old = [...this.chunks.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed).slice(0, this.chunks.size - cap);
      for (const [k, c] of old) { c.img.destroy(); this.textures.remove(c.key); this.chunks.delete(k); }
    }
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
    if (!this.mapOpen && (mx || my)) {
      const len = Math.hypot(mx, my); mx /= len; my /= len;
      this.facing = Math.atan2(my, mx);
      const sp = WALK * throttle * (k.SHIFT.isDown ? 1.8 : 1) * (this.testSpeed ? 8 : 1) * dt;
      const nx = this.px + mx * sp, ny = this.py + my * sp;
      const ok = (x: number, y: number) => x > 1 && y > 1 && x < SIZE - 1 && y < SIZE - 1 && isWalkable(this.regionAt(x, y));
      if (ok(nx, ny)) { this.px = nx; this.py = ny; }
      else if (ok(nx, this.py)) this.px = nx;
      else if (ok(this.px, ny)) this.py = ny;
      this.walkedSec += dt;
      this.revealAround();
    }
    this.player.setPosition(this.px * TILE, this.py * TILE);
    (this.player.getByName("nose") as Phaser.GameObjects.Triangle).setRotation(this.facing).setPosition(Math.cos(this.facing) * 12, Math.sin(this.facing) * 12);
    this.updateChunks();

    // Region names: announce after standing in a new region for 1.5 s.
    const here = this.regionAt(this.px, this.py);
    if (here !== this.lastRegion) { this.lastRegion = here; this.regionSince = this.time.now; }
    else if (here !== this.announced && this.time.now - this.regionSince > 1500) { this.announced = here; this.showToast(regionInfo.get(here)!.name); }

    // Waystones: attune by walking up to one.
    waystones.forEach((w, i) => {
      if (!this.attuned.has(i) && Math.hypot(w.x + 0.5 - this.px, w.y + 0.5 - this.py) < 2.5) {
        this.attuned.add(i); this.paintRune(this.wsObjs[i], true);
        this.showToast(`Waystone attuned  (${this.attuned.size}/${waystones.length})`);
      }
    });

    if (this.time.now - this.lastSave > 5000) this.save();
    this.drawHud();
  }

  save() {
    this.lastSave = this.time.now;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ x: this.px, y: this.py, fog: toB64(fog), attuned: [...this.attuned], walkedSec: this.walkedSec } satisfies Save)); } catch { /* storage full or blocked */ }
  }

  // HUD is a plain 2D canvas laid over the game (compass, minimap, full map, text).
  drawHud() {
    const cv = hudCanvas, W = cv.width = window.innerWidth, H = cv.height = window.innerHeight;
    const g = cv.getContext("2d")!; g.imageSmoothingEnabled = false; g.lineJoin = "round";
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
    g.textBaseline = "alphabetic";

    // Look label (left click)
    if (this.look && this.time.now < this.look.until && !this.mapOpen) {
      const cam = this.cameras.main;
      const sx = (this.look.x * TILE - cam.worldView.x) * cam.zoom, sy = (this.look.y * TILE - cam.worldView.y) * cam.zoom;
      g.font = "bold 16px Segoe UI, sans-serif"; g.textAlign = "center"; g.lineWidth = 4; g.strokeStyle = "#000"; g.fillStyle = "#fff6d5";
      g.strokeText(this.look.text, sx, sy - 18); g.fillText(this.look.text, sx, sy - 18);
    }

    // Toast
    if (this.time.now < this.toastUntil) {
      g.globalAlpha = Math.min(1, (this.toastUntil - this.time.now) / 600);
      g.font = "36px Georgia, serif"; g.textAlign = "center"; g.lineWidth = 6; g.strokeStyle = "#000"; g.fillStyle = "#fff6d5";
      g.strokeText(this.toastText, W / 2, H * 0.22); g.fillText(this.toastText, W / 2, H * 0.22); g.globalAlpha = 1;
    }

    // Status text
    const ring = 1 + Math.floor(tdist / 3000), t = Math.floor(this.walkedSec);
    const lines = [
      `${regionInfo.get(this.lastRegion ?? "meadow")!.name}   ·   danger ring ${ring}`,
      `Town: ${(tdist / WALK / 60).toFixed(1)} min walk   ·   Waystones ${this.attuned.size}/${waystones.length}`,
      `Walked ${Math.floor(t / 60)}m ${t % 60}s   ·   x ${this.px.toFixed(0)}  y ${this.py.toFixed(0)}${this.testSpeed ? "   ·   TEST SPEED x8" : ""}`,
      this.touch ? "" : `Right mouse or WASD walk · Left click look · Shift run · M map · T fast · wheel zoom`,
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
        ["+", () => cam.setZoom(Math.min(2, cam.zoom * 1.25))],
        ["−", () => cam.setZoom(Math.max(0.35, cam.zoom / 1.25))],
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

new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  backgroundColor: "#1d3557",
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  scene: [WalkScene],
});
