// Stage 2 "modern light pass": what moves runs on the GPU as one camera filter (drifting cloud shadows,
// warm/teal grade, soft bloom, faint sun shafts, vignette); what stays put is baked once per chunk or
// per sprite (soft sun shadows, cooler canopy shade with dappled light, lighter shores). Same recipe
// as tools/art/paint-szadi-scene-v2.py, which made the approved still.
import Phaser from "phaser";

// ---------- Settings (saved in the browser) ----------
export interface Settings { pixels: "rounded" | "crisp"; light: boolean }
const SETTINGS_KEY = "waystone-settings";
export function loadSettings(): Settings {
  const s: Settings = { pixels: "rounded", light: true };
  try { Object.assign(s, JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}")); } catch { /* ignore */ }
  const q = new URLSearchParams(location.search);
  if (q.get("pixels") === "crisp" || q.get("pixels") === "rounded") s.pixels = q.get("pixels") as Settings["pixels"];
  if (q.get("light") === "0") s.light = false;
  return s;
}
export function saveSettings(s: Settings) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ } }

// ---------- GPU light filter ----------
const FRAG = `#pragma phaserTemplate(shaderName)
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uMainSampler;
uniform vec2 uRes;      // drawing size in device pixels
uniform vec2 uScroll;   // world pixel at the screen's top-left
uniform float uZoom;    // device pixels per world pixel
uniform float uTime;    // seconds
uniform float uDpr;
varying vec2 outTexCoord;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.03 + 7.1) * 0.3 + vnoise(p * 4.1 + 3.7) * 0.15; }
vec3 brightPart(vec2 uv) { vec3 c = texture2D(uMainSampler, uv).rgb; float b = clamp((max(c.r, max(c.g, c.b)) - 0.72) * 3.0, 0.0, 1.0); return c * b; }

void main() {
  vec4 src = texture2D(uMainSampler, outTexCoord);
  vec3 rgb = src.rgb;
  vec2 sp = vec2(outTexCoord.x, 1.0 - outTexCoord.y) * uRes;      // screen px, y down
  vec2 world = uScroll + sp / uZoom;                              // world px (32 per tile)

  // Drifting cloud shadows (world space, so they lie on the ground and slide with the wind).
  vec2 wind = vec2(14.0, 6.0) * uTime;
  float cloud = clamp((fbm((world - wind) / 900.0) - 0.52) * 3.0, 0.0, 1.0);
  rgb *= 1.0 - 0.15 * cloud * vec3(1.0, 0.95, 0.85);

  // Split tone: warm sun in the highlights, slightly teal shadows.
  float lum = (rgb.r + rgb.g + rgb.b) / 3.0;
  rgb += (lum - 0.45) * vec3(0.10, 0.04, -0.08);
  // Natural greens: calm the most saturated (neon) greens a little.
  float gmask = clamp((rgb.g - max(rgb.r, rgb.b) - 0.12) * 4.0, 0.0, 1.0);
  rgb = mix(rgb, rgb.ggb * vec3(0.82, 0.93, 0.7), 0.25 * gmask);

  // Soft bloom: a ring of samples of the bright parts, screen-blended.
  vec2 px = uDpr * 7.0 / uRes;
  vec3 bloom = vec3(0.0);
  for (int k = 0; k < 8; k++) {
    float a = float(k) * 0.785398;
    vec2 d = vec2(cos(a), sin(a));
    bloom += brightPart(outTexCoord + d * px) + brightPart(outTexCoord + d * px * 2.2) * 0.6;
  }
  bloom /= 12.8;
  rgb = 1.0 - (1.0 - rgb) * (1.0 - bloom * 0.35);

  // Faint sun shafts from the upper left, swaying very slowly.
  vec2 s = sp / uDpr;
  float shafts = pow(sin((s.x * 0.7 + s.y) / 55.0 + uTime * 0.05) * 0.5 + 0.5, 6.0) * clamp(1.0 - (s.x + s.y) / ((uRes.x + uRes.y) / uDpr) * 1.4, 0.0, 1.0);
  rgb += shafts * vec3(0.06, 0.05, 0.02);

  // Gentle vignette.
  vec2 q = outTexCoord * 2.0 - 1.0;
  rgb *= 1.0 - 0.22 * pow(clamp(length(q) - 0.6, 0.0, 1.0), 1.5);

  gl_FragColor = vec4(clamp(rgb, 0.0, 1.0), src.a);
}`;

let registered = false;
/** Light filter controller: add it to a camera with `cam.filters.external.add(new LightFilter(cam))`. */
export class LightFilter extends (Phaser.Filters.Controller as any) {
  time = 0; dpr = 1;
  constructor(camera: Phaser.Cameras.Scene2D.Camera) {
    if (!registered) {
      const mgr = (camera.scene.renderer as any).renderNodes;
      const Base = (Phaser.Renderer.WebGL.RenderNodes as any).BaseFilterShader;
      class WaystoneLightNode extends Base {
        constructor(manager: any) { super("WaystoneLight", manager, null, FRAG); }
        setupUniforms(c: any, dc: any) {
          const pm = (this as any).programManager, cam = c.camera as Phaser.Cameras.Scene2D.Camera;
          pm.setUniform("uRes", [dc.width, dc.height]);
          pm.setUniform("uScroll", [cam.worldView.x, cam.worldView.y]);
          pm.setUniform("uZoom", cam.zoom);
          pm.setUniform("uTime", c.time % 3600);
          pm.setUniform("uDpr", c.dpr);
        }
      }
      mgr.addNodeConstructor("WaystoneLight", WaystoneLightNode);
      registered = true;
    }
    super(camera, "WaystoneLight");
  }
}

// ---------- EPX / Scale2x: rounded pixel edges ----------
/** Doubles an image with the EPX rule (corners copy a neighbour where two agree), so stair steps become rounded. */
export function epx2(src: HTMLCanvasElement | HTMLImageElement): HTMLCanvasElement {
  const w = src.width, h = src.height;
  const c0 = document.createElement("canvas"); c0.width = w; c0.height = h;
  const g0 = c0.getContext("2d", { willReadFrequently: true })!; g0.drawImage(src, 0, 0);
  const a = new Uint32Array(g0.getImageData(0, 0, w, h).data.buffer);
  const out = document.createElement("canvas"); out.width = w * 2; out.height = h * 2;
  const go = out.getContext("2d")!; const od = go.createImageData(w * 2, h * 2); const b = new Uint32Array(od.data.buffer);
  const W2 = w * 2;
  for (let y = 0; y < h; y++) {
    const row = y * w, up = (y > 0 ? y - 1 : y) * w, dn = (y < h - 1 ? y + 1 : y) * w, o = y * 2 * W2;
    for (let x = 0; x < w; x++) {
      const P = a[row + x], A = a[up + x], D = a[dn + x], C = a[row + (x > 0 ? x - 1 : x)], B = a[row + (x < w - 1 ? x + 1 : x)];
      let p1 = P, p2 = P, p3 = P, p4 = P;
      if (A !== D && C !== B) {          // not on a straight line through P
        if (C === A) p1 = A;
        if (A === B) p2 = B;
        if (D === C) p3 = C;
        if (B === D) p4 = D;
      }
      const i = o + x * 2; b[i] = p1; b[i + 1] = p2; b[i + W2] = p3; b[i + W2 + 1] = p4;
    }
  }
  go.putImageData(od, 0, 0);
  return out;
}

// ---------- Sun shadows for standing sprites ----------
/** Soft cast shadow of a sprite frame: its silhouette squashed and sheared away from a low sun in the upper left
 *  (same numbers as the painter). Returned canvas is drawn with its bottom-left at (sprite left + ox, sprite bottom + oy). */
export function castShadow(img: CanvasImageSource, sx: number, sy: number, w: number, h: number, k = 1): { canvas: HTMLCanvasElement; ox: number; oy: number } {
  const sq = Math.max(1, Math.round(h * 0.45)), shear = 0.9, pad = 10;
  const cw = Math.ceil(w + sq * shear) + pad * 2, ch = sq + pad * 2;
  // Silhouette first (alpha only), then a cheap blur by drawing it small and back up with smoothing.
  const sil = document.createElement("canvas"); sil.width = cw; sil.height = ch;
  const g = sil.getContext("2d")!;
  g.setTransform(1, 0, shear, 1, pad, pad);  // x += shear * y (rows lower down lean further right)
  g.drawImage(img, sx, sy, w, h, 0, 0, w, sq);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "source-in"; g.fillStyle = "rgb(20,31,71)"; g.fillRect(0, 0, cw, ch);
  const f = 4, small = document.createElement("canvas"); small.width = Math.ceil(cw / f); small.height = Math.ceil(ch / f);
  const gs = small.getContext("2d")!; gs.imageSmoothingQuality = "high"; gs.drawImage(sil, 0, 0, small.width, small.height);
  const out = document.createElement("canvas"); out.width = cw; out.height = ch;
  const go = out.getContext("2d")!; go.imageSmoothingEnabled = true; go.imageSmoothingQuality = "high";
  go.globalAlpha = 0.34 * k; go.drawImage(small, 0, 0, cw, ch);
  return { canvas: out, ox: 6 - pad, oy: 4 + pad };
}

// ---------- EPX on a background thread ----------
// The same rule as epx2, on raw pixels, so rounding a chunk never blocks a frame. Falls back to epx2 if workers are unavailable.
const EPX_WORKER = `onmessage = (e) => {
  const { id, w, h, buf } = e.data; const a = new Uint32Array(buf), W2 = w * 2, b = new Uint32Array(W2 * h * 2);
  for (let y = 0; y < h; y++) {
    const row = y * w, up = (y > 0 ? y - 1 : y) * w, dn = (y < h - 1 ? y + 1 : y) * w, o = y * 2 * W2;
    for (let x = 0; x < w; x++) {
      const P = a[row + x], A = a[up + x], D = a[dn + x], C = a[row + (x > 0 ? x - 1 : x)], B = a[row + (x < w - 1 ? x + 1 : x)];
      let p1 = P, p2 = P, p3 = P, p4 = P;
      if (A !== D && C !== B) { if (C === A) p1 = A; if (A === B) p2 = B; if (D === C) p3 = C; if (B === D) p4 = D; }
      const i = o + x * 2; b[i] = p1; b[i + 1] = p2; b[i + W2] = p3; b[i + W2 + 1] = p4;
    }
  }
  postMessage({ id, buf: b.buffer }, [b.buffer]);
};`;
let worker: Worker | null | undefined;
const waiting = new Map<number, (c: HTMLCanvasElement) => void>();
let nextId = 1;
/** Rounded (EPX 2x) copy of a canvas, made off the main thread when possible. */
export function epx2Async(src: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  if (worker === undefined) {
    try {
      worker = new Worker(URL.createObjectURL(new Blob([EPX_WORKER], { type: "text/javascript" })));
      worker.onmessage = (e) => {
        const { id, buf } = e.data as { id: number; buf: ArrayBuffer }; const done = waiting.get(id); waiting.delete(id); if (!done) return;
        const w = sizes.get(id)!; sizes.delete(id);
        // Plain canvas, not ImageBitmap: some browser/GPU combinations upload ImageBitmaps upside down.
        // The pixels go in a strip per animation frame so copying 2048x2048 never stalls a frame.
        const c = document.createElement("canvas"); c.width = w[0]; c.height = w[1];
        const g = c.getContext("2d")!, img = new ImageData(new Uint8ClampedArray(buf), w[0], w[1]), STRIP = 256;
        let y = 0;
        const step = () => { g.putImageData(img, 0, 0, 0, y, w[0], Math.min(STRIP, w[1] - y)); y += STRIP; if (y < w[1]) requestAnimationFrame(step); else done(c); };
        step();
      };
      worker.onerror = () => { worker = null; for (const [id, done] of waiting) { waiting.delete(id); const s = sources.get(id); sources.delete(id); if (s) done(epx2(s)); } };
    } catch { worker = null; }
  }
  if (!worker) return Promise.resolve(epx2(src));
  const id = nextId++, w = src.width, h = src.height;
  const buf = src.getContext("2d")!.getImageData(0, 0, w, h).data.buffer;
  sizes.set(id, [w * 2, h * 2]); sources.set(id, src);
  return new Promise((res) => { waiting.set(id, (c) => { sources.delete(id); res(c); }); worker!.postMessage({ id, w, h, buf }, [buf]); });
}
const sizes = new Map<number, [number, number]>();
const sources = new Map<number, HTMLCanvasElement>();
